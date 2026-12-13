/**
 * 三个阶段的提示词：誊录截图 → 交叉比对 → 主编撰稿。
 *
 * 每个阶段的 system 开头都带 [STAGE:x] 标记：排查日志时一眼能认出阶段，
 * 本地桩服务（scripts/mock-upstream.ts）也靠它返回对应阶段的模拟结果。
 *
 * 「不捏造数据、不人身攻击、不推断心理疾病」在三个地方各设一道闸：
 *   1. 这里的提示词（源头约束）；2. pipeline 的数据绑定与事实 ID 校验；3. sanitize 的锐评安全兜底。
 */
import type { Fact, Insight, Series } from '../../shared/types';
import { CATEGORY_IDS, MAX_POSTERS, MIN_POSTERS, PALETTE_IDS, REPORT_YEAR } from '../../shared/constants';
import type { ChatMessage } from './zhipu';

export const STAGE = { extract: 'extract', cross: 'cross', write: 'write', topup: 'topup' } as const;

const JSON_ONLY = '只输出一个 JSON 对象：不要解释，不要注释，不要 Markdown 代码块，不要输出 JSON 以外的任何文字。';

/** 把序列压成紧凑形式，省 token */
const points = (s: Series) => s.points.map((p) => [p.k, p.v]);

const factsBlock = (facts: Fact[]) =>
  JSON.stringify(
    facts.map((f) => ({ id: f.id, imageId: f.imageId, platform: f.platform, category: f.category, label: f.label, value: f.value, unit: f.unit, tags: f.tags })),
  );

const seriesBlock = (series: Series[]) =>
  JSON.stringify(series.map((s) => ({ id: s.id, imageId: s.imageId, kind: s.kind, name: s.name, unit: s.unit, points: points(s) })));

/* ------------------------------------------------------------------ 1. 誊录 */
export function extractMessages(indices: number[], urls: string[]): ChatMessage[] {
  const system = [
    `[STAGE:${STAGE.extract}]`,
    '你是一名极其严谨的数据誊录员。用户上传了若干张各平台的「年度总结 / 年度报告」截图，你的任务是把这些截图逐字转写成结构化数据。',
    '',
    '铁律：',
    '1. 只转写截图里清晰可见的数字、名称、时间与条目。看不清、被遮挡、被截断或拿不准的一律不写；严禁推测、补全、估算或编造任何数值。',
    '2. 数字原样保留精度：截图写「1,056 首」就记 value="1056"、unit="首"；写「41%」就记 value="41"、unit="%"；金额保留截图上的数值，货币单位写进 unit。',
    '3. 每条数据都必须标明来自第几张截图（imageIndex，从 1 开始，对应下方图片的顺序）。',
    '4. 绝不转写任何隐私信息：手机号、身份证号、银行卡号、订单号、邮箱、详细住址、真实姓名、联系人昵称、聊天对象。遇到这类内容直接跳过。',
    '5. 截图不是年度报告、或读不出有效数据时，images 里仍然要描述这张截图是什么，但不要编造 facts。',
    '',
    '输出结构：',
    '{',
    '  "images": [{ "index": 1, "platform": "平台名，如 GitHub、网易云音乐、支付宝", "category": "music", "period": "统计周期，如 2026 全年；看不出来填空字符串", "summary": "一句话说明这张截图是什么年度报告、包含哪些数据" }],',
    '  "facts": [{ "imageIndex": 1, "label": "年度听歌数", "value": "1056", "unit": "首", "tags": ["top"] }],',
    '  "series": [{ "imageIndex": 1, "kind": "months", "name": "月度提交次数", "unit": "次", "points": [{ "k": "1月", "v": 120 }] }]',
    '}',
    '',
    `category 只能取：${CATEGORY_IDS.join(' | ')}（music 音乐/播客、travel 旅行/出行、finance 消费/账单、health 运动/健康、geek 代码/开发工具、creation 创作/视频投稿、game 游戏、reading 读书/影评、screen 屏幕使用时间、photo 相册/照片、life 生活服务、other 其它）。`,
    'facts：每张截图挑最重要的 3 到 8 条「带数字」的年度数据；榜单里的条目可以各记一条，作品名写进 label（如 label「TOP1 视频播放」，value「86400」，unit「次」）。tags 可选，只用这几个：top（年度之最）、peak（峰值）、streak（连续记录）、total（总计）、favourite（年度最爱）。',
    'series：截图里带有时间分布或排行时才输出，v 必须是数字。kind 的含义：',
    '- months：按月分布，k 形如 "1月"…"12月"，通常 12 个点；',
    '- hours：按小时分布，k 为 "0"…"23" 共 24 个点，v 是该小时的量；',
    '- ranking：榜单或排行，按名次从高到低 3 到 10 个点，k 为名称，v 为数值，note 可选一句话；',
    '- heatmap：GitHub 贡献格，按周给出 52 个点，k 形如 "W1"…"W52"，v 为 0 到 4 的强度等级；',
    '- route：航线，k 为机场三字码或城市名，v 为次数，note 为城市名。',
    JSON_ONLY,
  ].join('\n');

  const content: ChatMessage['content'] = [
    { type: 'text', text: `共 ${indices.length} 张截图，编号依次为 ${indices.join('、')}。请按编号顺序逐张转写。` },
    ...urls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
  ];
  return [
    { role: 'system', content: system },
    { role: 'user', content },
  ];
}

/* ------------------------------------------------------------ 2. 交叉比对 */
export function crossMessages(input: { facts: Fact[]; series: Series[]; note: string }): ChatMessage[] {
  const system = [
    `[STAGE:${STAGE.cross}]`,
    `你是一本个人年刊（《${REPORT_YEAR} 个人年度双面画册》）的数据主编。输入是从用户各平台年度报告截图里逐字转写出的数据（facts 与 series）。你的任务是在不同平台的数据之间找出真实存在的呼应、反差或共同的时间节律，并定下全年主题。`,
    '',
    '铁律：',
    '1. 只能使用给出的数据。不得引入任何未给出的数字或事实；每条洞察必须用 factIds 指向它依据的数据（至少 2 条，且尽量来自不同平台）。',
    '2. 关联必须由数据本身直接支撑：相同的时间点、相近的比例、数量上的反差、同一指标的对照。不得做因果推断（「因为你熬夜所以……」），不得评价性格、心理状态、健康、感情或人际关系。',
    '3. 找不到成立的关联就不要硬凑，insights 允许为空数组。宁缺毋滥。',
    '4. 每条洞察同时写两面：hl 是杂志主编口吻的高光句，克制、体面、可以直接印在年刊上；rs 是 AI 锐评，一针见血、有幽默感、像朋友吐槽，但每一句都要有数据出处。',
    '5. 锐评红线：不编造数据；不进行低俗辱骂或针对外貌、收入、婚恋的人身攻击；绝不推断或暗示任何心理健康疾病；不评价用户的家人。',
    '6. 全部使用简体中文；不使用 emoji、颜文字、网络缩写梗和话题标签。',
    '',
    '输出结构：',
    '{',
    '  "theme": { "highlight": "8 到 14 个字的年度高光主题，陈述句或名词短语，不带句号", "roast": "8 到 14 个字的年度锐评身份，名词短语（如「咖啡驱动的夜间编译器」），不带句号" },',
    '  "insights": [{ "id": "x1", "kind": "contrast", "title": "一句话说清这条关联", "factIds": ["f3", "f9"], "platforms": ["GitHub", "网易云音乐"], "hl": "高光句，不超过 40 字", "rs": "锐评句，不超过 46 字" }]',
    '}',
    'kind 取 contrast（反差）或 echo（呼应）。theme 必须从数据里长出来，不要空泛的口号。',
    JSON_ONLY,
  ].join('\n');

  const user = [
    `补充说明（用户自己写的一句话，可能为空）：${JSON.stringify(input.note || '')}`,
    `facts（共 ${input.facts.length} 条）：`,
    factsBlock(input.facts),
    `series（共 ${input.series.length} 条）：`,
    seriesBlock(input.series),
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* -------------------------------------------------------------- 3. 主编撰稿 */
const LAYOUT_CATALOG = [
  'magazine-cover：封面专用（只有 role=cover 可用）；',
  'identity-manifesto：年度分享卡专用（只有 role=share 可用）；',
  'giant-number：一个醒目数字占满版心，必须有 stat；',
  'klein-minimal：纯文字极简，可以没有任何数据；',
  'repeat-type：同一个短语反复叠印，必须有 stat，并给一个 echo 短语（2 到 5 个字，或英文大写短语）；',
  'swiss-diandian：瑞士画报风，必须有 stat，最好再有 1 到 2 条同主题的 items 做对照；',
  'geek-matrix：代码矩阵，必须引用 kind 为 heatmap、hours 或 ranking 的序列；',
  'ranking-editorial：榜单长条，必须引用 ranking 序列（至少 3 个点），或有至少 3 条 items；',
  'split-contrast：两组数据对撞，必须有至少 2 条 items，或引用 ranking 序列；',
  'cover-route：航线图，必须引用 route 序列（至少 2 个点）；',
  'timeline-blocks：月度节奏柱，必须引用 months 或 hours 序列（至少 6 个点）。',
].join('\n');

export interface WriteInput {
  owner: string;
  note: string;
  theme: { highlight: string; roast: string };
  facts: Fact[];
  series: Series[];
  insights: Insight[];
}

const POSTER_EXAMPLE = {
  role: 'slice',
  chapter: 2,
  category: 'finance',
  layout: 'giant-number',
  palette: 'obsidian',
  source: '美团外卖 & 饿了么',
  topics: ['finance'],
  factIds: ['f12', 'f13'],
  seriesIds: [],
  echo: '',
  stat: { factId: 'f12', value: '217', unit: '杯', label: '年度咖啡订单' },
  items: [{ factId: 'f13', label: '深夜外卖', value: '61', unit: '单' }],
  hl: {
    kicker: '生活 · 外卖账单',
    title: '217 杯咖啡，143 单外卖。',
    sub: '最忙的是 23 点那一小时，一口气点了 36 杯。',
    tags: ['年度账单', '咖啡'],
    notes: [],
  },
  rs: {
    kicker: '生活 · 外卖账单',
    title: '咖啡 217 杯，外卖 143 单——你不是在喝咖啡，是在给咖啡机交房租。',
    sub: '其中 61 单发生在 23 点以后，理由大概是「再卷一会儿」。',
    tags: ['液体工资', '深夜食堂'],
    notes: [],
  },
};

export function writeMessages(input: WriteInput): ChatMessage[] {
  const system = [
    `[STAGE:${STAGE.write}]`,
    `你是一本瑞士国际主义风格的《个人年度画册》的主编兼创意总监。基于给出的数据、跨平台洞察与年度主题，为用户编排 ${MIN_POSTERS} 到 ${MAX_POSTERS} 张海报；每张海报用同一个版式，同时写好「高光」与「锐评」两套文案，切换时版式不变、只换文字。`,
    '',
    '【五幕结构】',
    '第一章 封面（role=cover）：必须且只有 1 张，排在最前，写年度主题。',
    '第二章 生活与创作切片（role=slice）：4 到 9 张，每个平台或每类生活一面，一页只讲一个数字或一件事。',
    '第三章 跨平台彩蛋（role=easter）：1 到 3 张，只使用下面给出的 insights，一张海报讲一个关联。',
    '第四章 年度之最（role=peak）：1 到 3 张，优先使用带 top、peak、streak 标签的数据。',
    '第五章 分享卡（role=share）：1 张，排在最后，写年度身份宣言。',
    '',
    '【版式】layout 只能取以下 id，并且必须满足它对数据的要求：',
    LAYOUT_CATALOG,
    '同一个版式不要连续出现在相邻两张；封面的版式固定为 magazine-cover，分享卡固定为 identity-manifesto。',
    '',
    `【配色】palette 只能取：${PALETTE_IDS.join(' | ')}。相邻两张不要相同；封面优先 paper、white 或 book；极客内容适合 terminal；分享卡用 white 或 paper。`,
    '',
    '【文案规范】每张海报的 hl 与 rs 各含 kicker（栏目标签，2 到 12 字，形如「音乐 · 网易云音乐」）、title（主标题）、sub（一句副文案）、tags（0 到 4 个，每个 2 到 8 字）、notes（可为空数组）。',
    '- 高光 title 不超过 22 个字，适合大字号排版；适合分句的地方用逗号分开，句末可用句号。sub 不超过 34 字。',
    '- 锐评 title 不超过 30 字，sub 不超过 48 字：机智、口语、扎心但体面，像一位嘴毒却真心为你好的老朋友；必须由本页 factIds 的数据推出。',
    '- 锐评只能调侃习惯和行为，不能攻击人本身。绝不编造数据；绝不进行低俗辱骂或针对外貌、收入、婚恋的人身攻击；绝不推断或暗示任何心理健康疾病（抑郁、焦虑、人格障碍等）；不评价用户的家人。',
    '- 全部使用简体中文（平台名、作品名、专有名词保留原文）；不使用 emoji、颜文字、网络缩写梗和话题标签。',
    '',
    '【数据绑定（最重要）】',
    '- 每张海报必须写 factIds（本页用到的数据 id），需要画图时再写 seriesIds。',
    '- stat 与 items 里的 value、unit 必须与 facts 里的完全一致：原样复制，不要改写、不要四舍五入、不要换算单位，并带上对应的 factId。',
    '- 文案里出现的每一个数字，都必须是本页 factIds 或 seriesIds 对应的数据。',
    '- source 写页脚来源，用「 & 」连接平台名，如「GitHub & 网易云音乐」。',
    '',
    '【隐私话题】涉及消费、账单、工资的页面 topics 加 "finance"；涉及运动、健康、体检、睡眠的加 "health"；涉及家人、住址、感情、真实姓名的加 "family"；都没有就给空数组。',
    '',
    '输出结构（posters 数组，按上面的五幕顺序排列）：',
    JSON.stringify({ posters: [POSTER_EXAMPLE] }),
    JSON_ONLY,
  ].join('\n');

  const user = [
    `用户署名：${JSON.stringify(input.owner)}`,
    `补充说明（用户自己写的一句话，可能为空）：${JSON.stringify(input.note || '')}`,
    `年度主题：${JSON.stringify(input.theme)}`,
    `facts（共 ${input.facts.length} 条）：`,
    factsBlock(input.facts),
    `series（共 ${input.series.length} 条）：`,
    seriesBlock(input.series),
    `跨平台洞察（共 ${input.insights.length} 条，可直接用于彩蛋页）：`,
    JSON.stringify(input.insights.map((x) => ({ id: x.id, kind: x.kind, title: x.title, factIds: x.factIds, platforms: x.platforms, hl: x.hl, rs: x.rs }))),
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

/* ---------------------------------------------------------------- 4. 补稿 */
/** 张数不足时的补充撰稿：只允许用还没被任何海报用过的数据，避免重复 */
export function topupMessages(input: WriteInput, existing: { titles: string[]; usedFactIds: string[]; need: number }): ChatMessage[] {
  const unused = input.facts.filter((f) => !existing.usedFactIds.includes(f.id));
  const system = [
    `[STAGE:${STAGE.topup}]`,
    `这本《个人年度画册》目前只有 ${existing.titles.length} 张海报，不足 ${MIN_POSTERS} 张。请再补 ${existing.need} 张，要求与正稿完全相同（五幕结构、版式与配色取值、文案规范、数据绑定、锐评红线）。`,
    '补充要求：',
    '- 只能使用下方「尚未被使用」的数据，不要与已有海报讲同一件事；',
    '- role 取 slice 或 peak，chapter 相应取 2 或 4；',
    `- 只输出 ${JSON.stringify({ posters: [POSTER_EXAMPLE] })} 这种结构，posters 里正好 ${existing.need} 张。`,
    '版式与数据要求：',
    LAYOUT_CATALOG,
    `palette 只能取：${PALETTE_IDS.join(' | ')}。`,
    JSON_ONLY,
  ].join('\n');
  const user = [
    `用户署名：${JSON.stringify(input.owner)}`,
    `补充说明：${JSON.stringify(input.note || '')}`,
    `年度主题：${JSON.stringify(input.theme)}`,
    `已有海报的标题（不要重复）：${JSON.stringify(existing.titles)}`,
    `尚未被使用的数据（共 ${unused.length} 条）：`,
    factsBlock(unused),
    '这些数据所在截图的序列：',
    seriesBlock(input.series.filter((s) => unused.some((f) => f.imageId === s.imageId))),
    `可用的跨平台洞察：${JSON.stringify(input.insights.map((x) => ({ id: x.id, kind: x.kind, title: x.title, factIds: x.factIds, hl: x.hl, rs: x.rs })))}`,
  ].join('\n');
  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}
