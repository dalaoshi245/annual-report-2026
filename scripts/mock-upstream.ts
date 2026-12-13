/**
 * 本地桩上游：模拟智谱 chat/completions 接口，不花任何额度地把服务端全链路跑一遍
 * （重试、response_format 降级、JSON 清洗、补稿、锐评安全兜底、各种错误码）。
 *
 *   npx tsx scripts/mock-upstream.ts                          # 127.0.0.1:8790，flavor=ok
 *   npx tsx scripts/mock-upstream.ts --port 8790 --flavor fence
 *
 * 再让服务端指向它（开发或生产构建都可以）：
 *   ZHIPU_API_KEY=stub-key ZHIPU_BASE_URL=http://127.0.0.1:8790/v1/chat/completions PORT=8791 npm start
 *
 * flavor：
 *   ok         正常返回 JSON（顺带夹带几种模型常犯的小错，验证宽松读取）
 *   blank      第一次誊录返回一个能解析、但什么数据都没有的短回复（验证零数据重读）
 *   fence      JSON 外面裹一层 Markdown 代码块
 *   nofmt      拒绝 response_format（400），服务端应退回纯文本后重发
 *   flaky      开头两次调用一次 500、一次直接断开，之后正常（验证底层重试）
 *   deadbatch  只要请求里含第 N 张截图（--fail-index，默认 2）就返回 500（验证整批失败后的降级）
 *   truncated  撰稿阶段第一次把 JSON 截断（finish_reason=length），验证加大 max_tokens 重取
 *   short      主稿只给 5 张，验证补稿
 *   unsafe     锐评与洞察里混入越界句子，验证安全兜底
 *   auth       一律 401      ratelimit 一律 429      garbage 一律返回不是 JSON 的文字
 *   empty      能描述截图但读不出任何数据（验证 EMPTY）
 *   slow       每次调用前等 --delay 毫秒（默认 300）
 *
 * 控制接口：GET /__calls（服务端发来的每个请求）、POST /__reset、POST /__flavor {"flavor":"fence"}
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { CATEGORY_LABEL, PALETTE_IDS } from '../shared/constants';
import type { Category } from '../shared/types';

type Dict = Record<string, any>;
interface Fact {
  id: string;
  imageId: string;
  platform: string;
  category: Category;
  label: string;
  value: string;
  unit: string;
  tags: string[];
}
interface Series {
  id: string;
  imageId: string;
  kind: string;
  name: string;
  unit: string;
  points: { k: string; v: number }[];
}
interface Insight {
  id: string;
  kind: string;
  title: string;
  factIds: string[];
  platforms: string[];
  hl: string;
  rs: string;
}
interface Ctx {
  note: string;
  facts: Fact[];
  series: Series[];
  insights: Insight[];
}

const FLAVORS = ['ok', 'blank', 'fence', 'nofmt', 'flaky', 'deadbatch', 'truncated', 'short', 'unsafe', 'auth', 'ratelimit', 'garbage', 'empty', 'slow'] as const;
type Flavor = (typeof FLAVORS)[number];

const argv = process.argv.slice(2);
const arg = (name: string, dflt: string): string => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
};

const state = {
  flavor: arg('flavor', process.env.MOCK_FLAVOR ?? 'ok') as Flavor,
  failIndex: Number(arg('fail-index', '2')),
  delayMs: Number(arg('delay', '300')),
  failLeft: 2,
  blankLeft: 1,
  truncatedOnce: false,
};
const port = Number(arg('port', process.env.MOCK_PORT ?? '8790'));
if (!FLAVORS.includes(state.flavor)) {
  console.error(`未知的 flavor：${state.flavor}，可选 ${FLAVORS.join(' | ')}`);
  process.exit(1);
}

/* ------------------------------------------------------------ 样本数据 */
const MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);
const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
const monthly = (vals: number[]) => ({ kind: 'months', name: '月度次数', unit: '次', points: MONTHS.map((k, i) => ({ k, v: vals[i] })) });
const hourly = (vals: number[]) => ({ kind: 'hours', name: '各小时分布', unit: '小时', points: HOURS.map((k, i) => ({ k, v: vals[i] })) });
const peakHours = (peak: number) => HOURS.map((_, h) => Math.max(0, 48 - Math.abs(h - peak) * 4));

const PLATFORMS: { platform: string; category: Category; facts: [string, string, string, string?][]; series: Omit<Series, 'id' | 'imageId'>[] }[] = [
  {
    platform: 'GitHub',
    category: 'geek',
    facts: [['年度提交数', '2140', '次', 'total'], ['凌晨一点的提交夜晚', '68', '个', 'top'], ['最长连续提交', '47', '天', 'streak']],
    series: [
      monthly([120, 98, 316, 150, 132, 110, 128, 140, 160, 142, 130, 114]),
      { kind: 'heatmap', name: '贡献格', unit: '级', points: Array.from({ length: 52 }, (_, w) => ({ k: `W${w + 1}`, v: w % 5 === 0 ? 0 : (w % 4) + 1 })) },
    ],
  },
  {
    platform: '网易云音乐',
    category: 'music',
    facts: [['年度听歌数', '1056', '首', 'top'], ['听过的音乐人', '457', '位'], ['年度单曲播放次数', '174', '次', 'top']],
    series: [
      {
        kind: 'ranking',
        name: '年度艺人',
        unit: '次播放',
        points: [['万能青年旅店', 12034], ['Green Day', 11872], ['窦靖童', 6310], ['Radiohead', 5944], ['坂本龙一', 3208]].map(([k, v]) => ({ k: String(k), v: Number(v) })),
      },
      monthly([210, 180, 320, 240, 220, 190, 205, 230, 260, 245, 215, 180]),
    ],
  },
  {
    platform: '航旅纵横',
    category: 'travel',
    facts: [['年度航班', '18', '段', 'total'], ['飞行里程', '28640', '公里']],
    series: [{ kind: 'route', name: '航线', unit: '次', points: [{ k: 'PEK', v: 9 }, { k: 'SHA', v: 6 }, { k: 'SZX', v: 3 }] }],
  },
  {
    platform: '美团外卖',
    category: 'finance',
    facts: [['年度咖啡订单', '217', '杯', 'top'], ['深夜外卖', '61', '单']],
    series: [hourly(peakHours(23))],
  },
  { platform: 'Keep', category: 'health', facts: [['年度训练次数', '9', '次']], series: [monthly([2, 0, 1, 0, 3, 0, 0, 1, 0, 2, 0, 0])] },
  {
    platform: '哔哩哔哩',
    category: 'creation',
    facts: [['年度观看时长', '486', '小时', 'total'], ['投稿视频', '12', '条']],
    series: [hourly(peakHours(1))],
  },
];
const pick = (index: number) => PLATFORMS[(index - 1) % PLATFORMS.length];

/* ------------------------------------------------------------ 各阶段回复 */
function extractReply(indices: number[]): Dict {
  if (state.flavor === 'empty') {
    return {
      images: indices.map((index) => ({ index, platform: '微信', category: 'other', period: '', summary: '一张聊天记录截图，不是年度报告' })),
      facts: [],
      series: [],
    };
  }
  const images = indices.map((index) => {
    const p = pick(index);
    return { index, platform: p.platform, category: p.category, period: '2026 年度报告', summary: `${p.platform} 年度报告总览页：${p.facts.map((f) => f[0]).join('、')}。` };
  });
  const facts: Dict[] = indices.flatMap((index) =>
    pick(index).facts.map(([label, value, unit, tag]) => ({ imageIndex: index, label, value, unit, tags: tag ? [tag] : [] })),
  );
  const series: Dict[] = indices.flatMap((index) => pick(index).series.map((s) => ({ imageIndex: index, ...s })));
  // 模型常犯的小错：指向不存在的截图、序列类型不合法、数字写成字符串
  facts.push({ imageIndex: 99, label: '来自不存在的截图', value: '1', unit: '个' });
  series.push({ imageIndex: indices[0], kind: 'pie', name: '类型不合法', unit: '', points: [{ k: 'a', v: '1' }] });
  if (facts[0]) facts[0].value = String(facts[0].value);
  return { images, facts, series };
}

function crossReply(ctx: Ctx): Dict {
  const [a, b] = ctx.facts;
  const insights: Dict[] = [];
  if (a && b) {
    insights.push({
      id: 'x1',
      kind: 'contrast',
      title: `${a.platform} × ${b.platform}`,
      factIds: [a.id, b.id],
      platforms: [a.platform, b.platform],
      hl: `${a.label}与${b.label}，在同一年里各自成立。`,
      rs: `${a.value} ${a.unit}对上${b.value} ${b.unit}，${a.platform}和${b.platform}各记了一半的你。`,
    });
    // 引用了不存在的数据：服务端应当丢弃这条洞察
    insights.push({ id: 'x2', kind: 'echo', title: '引用了不存在的数据', factIds: ['f999', 'f998'], platforms: [], hl: '无中生有。', rs: '无中生有。' });
  }
  if (state.flavor === 'unsafe' && a && b) {
    insights.push({ id: 'x3', kind: 'contrast', title: '越界洞察', factIds: [a.id, b.id], platforms: [], hl: '不成立。', rs: '你有抑郁症吧。' });
  }
  return { theme: { highlight: '白日构建，深夜循环。', roast: '咖啡驱动的夜间编译器。' }, insights };
}

const STAT_LAYOUTS = ['giant-number', 'repeat-type', 'swiss-diandian', 'klein-minimal'];

function slicePoster(x: Fact, i: number, next?: Fact): Dict {
  const topics = x.category === 'finance' ? ['finance'] : x.category === 'health' ? ['health'] : [];
  const kicker = `${CATEGORY_LABEL[x.category]} · ${x.platform}`;
  return {
    role: 'slice',
    chapter: 2,
    category: x.category,
    layout: STAT_LAYOUTS[i % STAT_LAYOUTS.length],
    palette: PALETTE_IDS[(i * 3 + 1) % PALETTE_IDS.length],
    source: x.platform,
    topics,
    factIds: [x.id, ...(next ? [next.id] : [])],
    stat: { factId: x.id, value: x.value, unit: x.unit, label: x.label },
    ...(next ? { items: [{ factId: next.id, label: next.label, value: next.value, unit: next.unit }] } : {}),
    echo: 'KEEP GOING',
    hl: { kicker, title: `${x.value} ${x.unit}，是${x.platform}替你记下的${x.label}。`, sub: '这一页只讲一个数字。', tags: ['年度报告', x.platform], notes: [] },
    rs: { kicker, title: `${x.label} ${x.value} ${x.unit}，数字不会说谎，${x.platform}替你记着呢。`, sub: `没有修饰：${x.label}就是${x.value}${x.unit}。`, tags: ['有据可查', '人间清醒'], notes: [] },
  };
}

/** 主稿：封面 + 切片 + 序列 + 彩蛋 + 年度之最 + 分享卡 */
function buildPosters(ctx: Ctx): Dict[] {
  const f = ctx.facts;
  const out: Dict[] = [];
  const platforms = [...new Set(f.map((x) => x.platform))];
  if (!f.length) return out;

  out.push({
    role: 'cover',
    chapter: 1,
    category: 'other',
    layout: 'magazine-cover',
    palette: 'paper',
    source: platforms.slice(0, 3).join(' & '),
    factIds: f.slice(0, 5).map((x) => x.id),
    items: f.slice(0, 3).map((x) => ({ label: x.platform, value: x.value, unit: x.unit, factId: x.id })),
    hl: {
      kicker: '个人年度总结 · 跨平台特刊',
      title: '白日构建，深夜循环。',
      sub: `${platforms.slice(0, 3).join('、')}，替你记下了这一年。`,
      tags: platforms.slice(0, 6),
    },
    rs: {
      kicker: '人间清醒版 · 跨平台审计',
      title: '咖啡驱动的夜间编译器。',
      sub: `每个数字都有出处，每一句都不留情面。`,
      tags: ['有据可查', '不留情面', '不编数据'],
    },
  });

  f.slice(0, 9).forEach((x, i) => out.push(slicePoster(x, i, i === 0 ? undefined : f[i])));

  const used = new Set(out.flatMap((p) => [p.layout]));
  for (const s of ctx.series) {
    if (out.length >= 12) break;
    const own = f.filter((x) => x.imageId === s.imageId).map((x) => x.id);
    const base = { chapter: 2, source: pick(Number(s.imageId.replace(/\D/g, '')) || 1).platform, seriesIds: [s.id], factIds: own };
    let layout = '';
    if (s.kind === 'months' || s.kind === 'hours') layout = 'timeline-blocks';
    else if (s.kind === 'route') layout = 'cover-route';
    else layout = 'geek-matrix';
    if (used.has(layout)) continue;
    used.add(layout);
    const statFact = f.find((x) => x.imageId === s.imageId);
    if (!statFact) continue;
    out.push({
      ...base,
      role: 'slice',
      category: 'geek',
      layout,
      palette: layout === 'geek-matrix' ? 'terminal' : 'book',
      stat: { factId: statFact.id, value: statFact.value, unit: statFact.unit, label: statFact.label },
      items: f.filter((x) => x.imageId === s.imageId).slice(0, 4).map((x) => ({ factId: x.id, label: x.label, value: x.value, unit: x.unit })),
      hl: { kicker: `时间分布 · ${s.name}`, title: `${s.name}，按时间摊开来看。`, sub: '高峰都在哪，一眼就能看到。', tags: ['时间轴'], notes: [] },
      rs: { kicker: `时间分布 · ${s.name}`, title: `${s.name}摊开一看，高峰全在奇怪的时间点。`, sub: '时间点一个都赖不掉。', tags: ['时间会说话'], notes: [] },
    });
  }

  const known = new Set(f.map((x) => x.id));
  const egg = ctx.insights.find((x) => x.factIds.filter((id) => known.has(id)).length >= 2);
  if (egg) {
    const ids = egg.factIds.filter((id) => known.has(id)).slice(0, 2);
    out.push({
      role: 'easter',
      chapter: 3,
      category: 'other',
      layout: 'split-contrast',
      palette: 'black',
      source: egg.platforms.join(' & ') || '跨平台',
      factIds: ids,
      echo: '同一个凌晨',
      items: ids.map((id) => {
        const x = f.find((v) => v.id === id)!;
        return { factId: x.id, label: x.platform, value: x.value, unit: x.unit };
      }),
      hl: { kicker: `跨平台彩蛋 · ${egg.title}`, title: egg.hl, sub: egg.title, tags: ['跨平台'], notes: [`跨平台洞察 ${egg.id}`] },
      rs: { kicker: `跨平台审计 · ${egg.title}`, title: egg.rs, sub: '两个平台，各记了一半。', tags: ['暗线'], notes: [`跨平台洞察 ${egg.id}`] },
    });
  }

  const tops = f.filter((x) => x.tags.some((t) => t === 'top' || t === 'peak' || t === 'streak'));
  if (tops.length) {
    out.push({
      role: 'peak',
      chapter: 4,
      category: tops[0].category,
      layout: 'swiss-diandian',
      palette: 'cream',
      source: [...new Set(tops.map((x) => x.platform))].join(' & '),
      factIds: tops.slice(0, 4).map((x) => x.id),
      stat: { factId: tops[0].id, value: tops[0].value, unit: tops[0].unit, label: tops[0].label },
      items: tops.slice(0, 4).map((x) => ({ factId: x.id, label: x.platform, value: x.value, unit: x.unit })),
      echo: '年度之最',
      hl: { kicker: '年度之最', title: `${tops[0].label}：${tops[0].value} ${tops[0].unit}。`, sub: '峰值出现在凌晨0到3点。', tags: ['年度之最'], notes: [] },
      rs: { kicker: '年度之最', title: `${tops[0].label} ${tops[0].value} ${tops[0].unit}，${tops[0].platform}记得比你自己清楚。`, sub: '最亮的那一项，也最没法辩解。', tags: ['没法辩解'], notes: [] },
    });
  }

  out.push({
    role: 'share',
    chapter: 5,
    category: 'other',
    layout: 'identity-manifesto',
    palette: 'white',
    source: '个人年度总结',
    factIds: f.slice(0, 5).map((x) => x.id),
    hl: { kicker: '年度身份特刊', title: '白日构建，深夜循环。', sub: `${platforms.slice(0, 3).join('、')}……替你记下的这一年。`, tags: platforms.slice(0, 4), notes: [] },
    rs: { kicker: '年度身份特刊', title: '咖啡驱动的夜间编译器。', sub: '有据可查，不留情面。', tags: ['有据可查', '不留情面'], notes: [] },
  });
  return out;
}

/** 补稿：只用「尚未被使用」的数据，每个数据一张，不够也不硬凑 */
function topupReply(ctx: Ctx, need: number): Dict {
  const out = ctx.facts.slice(0, need).map((x, i) => ({ ...slicePoster(x, i + 2), role: i === need - 1 ? 'peak' : 'slice', chapter: i === need - 1 ? 4 : 2 }));
  return { posters: out };
}

function writeReply(ctx: Ctx): Dict {
  let posters = buildPosters(ctx);
  if (state.flavor === 'short') posters = [...posters.slice(0, 4), posters[posters.length - 1]];
  if (state.flavor === 'unsafe') {
    const [a, b, c] = posters.filter((p) => p.role === 'slice');
    if (a) a.rs.title = `${a.stat.value} ${a.stat.unit}，你真是个废物。`;
    if (b) b.rs.sub = '这不是热爱，是抑郁症的前兆。';
    if (c) c.rs.tags = ['垃圾', '有据可查'];
  }
  return { posters };
}

/* ------------------------------------------------------------ 请求解析 */
function readBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.setEncoding('utf8');
    req.on('data', (c: string) => (data += c));
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const userText = (messages: Dict[]): string => {
  const last = messages[messages.length - 1] ?? {};
  return typeof last.content === 'string' ? last.content : (last.content ?? []).filter((p: Dict) => p.type === 'text').map((p: Dict) => p.text).join('\n');
};

/** 从用户消息里取出 facts / series / insights 三段紧凑 JSON（缺哪段就对应空数组） */
function readCtx(messages: Dict[]): Ctx {
  const lines = userText(messages).split('\n');
  const arrays = lines
    .filter((l) => l.startsWith('[{"id"'))
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((v): v is Dict[] => Array.isArray(v));
  const facts = (arrays[0] ?? []).map((x, i) => ({
    id: String(x.id ?? `f${i + 1}`),
    imageId: String(x.imageId ?? ''),
    platform: String(x.platform ?? ''),
    category: (x.category ?? 'other') as Category,
    label: String(x.label ?? ''),
    value: String(x.value ?? ''),
    unit: String(x.unit ?? ''),
    tags: Array.isArray(x.tags) ? x.tags.map(String) : [],
  }));
  const series: Series[] = (arrays[1] ?? []).map((s, i) => ({
    id: String(s.id ?? `s${i + 1}`),
    imageId: String(s.imageId ?? ''),
    kind: String(s.kind ?? ''),
    name: String(s.name ?? ''),
    unit: String(s.unit ?? ''),
    points: Array.isArray(s.points) ? s.points.map((p: unknown[]) => ({ k: String(p[0]), v: Number(p[1]) })) : [],
  }));
  const insights: Insight[] = (arrays[2] ?? []).map((x, i) => ({
    id: String(x.id ?? `x${i + 1}`),
    kind: String(x.kind ?? 'contrast'),
    title: String(x.title ?? ''),
    factIds: Array.isArray(x.factIds) ? x.factIds.map(String) : [],
    platforms: Array.isArray(x.platforms) ? x.platforms.map(String) : [],
    hl: String(x.hl ?? ''),
    rs: String(x.rs ?? ''),
  }));
  const note = /"(.*)"/.exec(lines[0] ?? '')?.[1] ?? '';
  return { note, facts, series, insights };
}

/* ------------------------------------------------------------ HTTP */
const calls: Dict[] = [];
let seq = 0;

const json = (res: http.ServerResponse, status: number, body: unknown): void => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};

const completion = (content: string, images: number, finish = 'stop') => {
  const n = ++seq;
  const prompt = 800 + images * 1100 + Math.round(content.length / 6);
  const out = Math.round(content.length / 2);
  return {
    id: `stub-${n}`,
    request_id: `stub-${n}`,
    created: Math.floor(Date.now() / 1000),
    model: 'glm-5.4',
    choices: [{ index: 0, finish_reason: finish, message: { role: 'assistant', content, reasoning_content: '（桩服务）先看图，再对数据。' } }],
    usage: { prompt_tokens: prompt, completion_tokens: out, total_tokens: prompt + out },
  };
};

async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const path = new URL(req.url ?? '/', 'http://stub').pathname;
  if (path === '/__calls') return json(res, 200, { flavor: state.flavor, calls });
  if (path === '/__reset') {
    calls.length = 0;
    state.failLeft = 2;
    state.blankLeft = 1;
    state.truncatedOnce = false;
    seq = 0;
    return json(res, 200, { ok: true });
  }
  if (path === '/__flavor') {
    const body: Dict = JSON.parse((await readBody(req)) || '{}');
    if (FLAVORS.includes(body.flavor)) state.flavor = body.flavor;
    if (Number.isFinite(Number(body.failIndex))) state.failIndex = Number(body.failIndex);
    if (Number.isFinite(Number(body.delay))) state.delayMs = Number(body.delay);
    state.failLeft = 2;
    state.blankLeft = 1;
    state.truncatedOnce = false;
    return json(res, 200, { ok: true, ...state });
  }
  if (path === '/') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(`智谱接口桩（flavor=${state.flavor}）\nGET /__calls 查看收到的请求 · POST /__reset 清空 · POST /__flavor {"flavor":"fence"} 切换\n`);
  }
  if (!path.endsWith('/chat/completions')) return json(res, 404, { error: { code: '404', message: '接口不存在' } });

  const raw = await readBody(req);
  const auth = req.headers.authorization ?? '';
  const record: Dict = { n: calls.length + 1, stage: '?', status: 0 };
  calls.push(record);
  if (calls.length > 400) calls.shift();
  const fail = (status: number, message: string) => {
    record.status = status;
    json(res, status, { error: { code: String(status), message } });
  };

  let body: Dict = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return fail(400, '请求体不是合法的 JSON');
  }
  const messages: Dict[] = Array.isArray(body.messages) ? body.messages : [];
  const system = String(messages.find((m) => m.role === 'system')?.content ?? '');
  const stage = /\[STAGE:(\w+)\]/.exec(system)?.[1] ?? 'unknown';
  const lastContent = messages[messages.length - 1]?.content;
  const parts: Dict[] = Array.isArray(lastContent) ? lastContent : [];
  const images = parts.filter((p) => p && p.type === 'image_url');
  Object.assign(record, {
    stage,
    model: body.model,
    hasFormat: !!body.response_format,
    thinking: body.thinking?.type,
    effort: body.reasoning_effort,
    temperature: body.temperature,
    maxTokens: body.max_tokens,
    images: images.length,
    imageBytes: images.reduce((n, p) => n + Math.round(String(p.image_url?.url ?? '').length * 0.75), 0),
    imageMimes: [...new Set(images.map((p) => /^data:(image\/[\w.+-]+);base64,/.exec(String(p.image_url?.url ?? ''))?.[1] ?? '不是 Data URL'))],
    indices: /编号依次为 ([\d、]+)/.exec(userText(messages))?.[1]?.split('、').map(Number) ?? [],
  });

  if (state.flavor === 'slow' && state.delayMs > 0) await new Promise((r) => setTimeout(r, state.delayMs));

  // 鉴权与模型检查和官方接口保持一致：先看 Key，再看模型
  if (state.flavor === 'auth' || !/^Bearer \S+$/.test(auth)) return fail(401, '授权验证失败，API Key 不正确');
  if (body.model !== 'glm-5.4') return fail(404, '模型不存在，请检查模型代码');

  if (state.flavor === 'ratelimit') return fail(429, '请求过于频繁，请稍后再试');
  if (state.flavor === 'flaky' && state.failLeft > 0) {
    state.failLeft--;
    record.status = state.failLeft % 2 === 0 ? 0 : 500;
    if (record.status === 0) {
      req.socket.destroy();
      return;
    }
    return fail(500, '上游内部错误');
  }
  if (state.flavor === 'deadbatch' && (record.indices as number[]).includes(state.failIndex)) return fail(500, '这一批图片处理失败');

  if (state.flavor === 'nofmt' && body.response_format) return fail(400, '参数非法：当前模型不支持 response_format，请移除后重试');
  if (state.flavor === 'garbage') {
    record.status = 200;
    return json(res, 200, completion('好的，我来帮你分析这些截图。从画面上看，这是一份年度报告……', images.length));
  }

  let content: string;
  const ctx = readCtx(messages);
  if (stage === 'extract' && state.flavor === 'blank' && state.blankLeft > 0) {
    state.blankLeft--;
    record.status = 200;
    return json(res, 200, completion('{"images":[],"facts":[],"series":[],"note":"图片内容无法识别"}', images.length));
  }
  if (stage === 'extract') content = JSON.stringify(extractReply(record.indices));
  else if (stage === 'cross') content = JSON.stringify(crossReply(ctx));
  else if (stage === 'write') content = JSON.stringify(writeReply(ctx));
  else if (stage === 'topup') content = JSON.stringify(topupReply(ctx, Number(/posters 里正好 (\d+) 张/.exec(system)?.[1] ?? 3)));
  else content = JSON.stringify({ error: `桩服务不认识这个阶段：${stage}` });

  const finish = state.flavor === 'truncated' && stage === 'write' && !state.truncatedOnce ? 'length' : 'stop';
  if (finish === 'length') {
    state.truncatedOnce = true;
    content = content.slice(0, Math.floor(content.length * 0.6));
  }
  if (state.flavor === 'fence' || (state.flavor === 'nofmt' && !body.response_format)) content = `分析结果如下：\n\`\`\`json\n${content}\n\`\`\`\n以上。`;
  record.status = 200;
  json(res, 200, completion(content, images.length, finish));
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e: unknown) => {
    console.error('[stub] 处理请求出错：', e instanceof Error ? e.message : e);
    if (!res.headersSent) json(res, 500, { error: { code: '500', message: 'stub error' } });
  });
});

server.listen(port, '127.0.0.1', () => {
  const { port: p } = server.address() as AddressInfo;
  console.log('');
  console.log('  智谱接口桩（只监听本机）');
  console.log(`  地址     http://127.0.0.1:${p}/v1/chat/completions`);
  console.log(`  flavor   ${state.flavor}${state.flavor === 'deadbatch' ? `（第 ${state.failIndex} 张必失败）` : ''}`);
  console.log('  控制接口 GET /__calls · POST /__reset · POST /__flavor');
  console.log('');
});
