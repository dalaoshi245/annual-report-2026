/**
 * 分析流水线：截图 → 四个阶段 → 归一化的 Report。
 *
 *   read   逐批把截图交给 GLM-5.4 誊录成结构化数据（平台、事实、时间序列），并在服务端去重；
 *   cross  把所有数据交给模型做跨平台关联，产出年度主题与「彩蛋」洞察（失败则降级为不做关联）；
 *   write  主编撰稿：一次产出 8—16 张海报，每张同时写好高光与锐评两套文案；
 *   layout 文案安全兜底 → 归一化 → 数字溯源审计。
 *
 * 鲁棒性原则：read / cross 的局部失败尽量降级（少几张图、少几条关联），
 * 只有「一张都读不出」或「撰稿彻底失败」才让整个任务失败。
 */
import { createHash } from 'node:crypto';
import type { Category, Fact, Insight, Report, Series, SeriesKind, SourceImage } from '../../shared/types';
import { CATEGORY_IDS, MIN_POSTERS, SERIES_KINDS, VISION_BATCH } from '../../shared/constants';
import { normalizeReport, parseNumber } from '../../shared/normalize';
import { buildSampleReport } from '../../shared/sample';
import { ApiError, toApiError } from './errors';
import type { Zhipu } from './zhipu';
import { crossMessages, extractMessages, topupMessages, writeMessages, type WriteInput } from './prompts';
import { cleanCopy, cleanText, clip, formatNumbers, unsafeRoast, type CopyLimits } from './sanitize';
import { STEP_TEXT, type Seen, type StageContext } from './jobs';
import type { Effort } from './config';

export interface InputImage {
  index: number;
  name: string;
  dataUrl: string;
  /** 抽屉里展示用的小图（浏览器端生成的 320px 缩略图） */
  thumb: string;
  mime: 'image/jpeg' | 'image/png';
  bytes: number;
  /** 图片内容的 SHA-1，用来识别重复上传 */
  hash: string;
}

export interface AnalyzeInput {
  id: string;
  images: InputImage[];
  note: string;
  owner: string;
  model: string;
}

export interface PipelineConfig {
  effortExtract: Effort;
  effortEdit: Effort;
}

/* ---------- 宽松读取：模型输出的结构可能不完整，能读多少读多少 ---------- */
type Dict = Record<string, any>;
const obj = (v: unknown): Dict | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
};
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const n = Number(v.replace(/[,，\s]/g, ''));
    return Number.isFinite(n) ? n : null;
  }
  return null;
};
const int = (v: unknown): number => Math.trunc(Number(v)) || 0;
const idOf = (v: unknown) => str(v && typeof v === 'object' ? (v as Dict).id : v);
const categoryOf = (v: unknown): Category => {
  const s = str(v).toLowerCase();
  return (CATEGORY_IDS as string[]).includes(s) ? (s as Category) : 'other';
};

/** 这些错误重试也没用，直接让任务失败并给出准确提示 */
const FATAL = new Set(['NO_API_KEY', 'AUTH', 'MODEL', 'CANCELLED']);

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new ApiError('CANCELLED', '已取消', 0));
      return;
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new ApiError('CANCELLED', '已取消', 0));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let cursor = 0;
  const worker = async () => {
    while (cursor < items.length) {
      const i = cursor++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** 单次请求里图片总字节的上限：既控制请求体大小，也控制单次视觉读取的负担 */
const BATCH_BYTES = 9 * 1024 * 1024;

function makeBatches(images: InputImage[]): InputImage[][] {
  const batches: InputImage[][] = [];
  let cur: InputImage[] = [];
  let bytes = 0;
  for (const im of images) {
    if (cur.length && (cur.length >= VISION_BATCH || bytes + im.bytes > BATCH_BYTES)) {
      batches.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(im);
    bytes += im.bytes;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

export const hashOf = (dataUrl: string) => createHash('sha1').update(dataUrl.slice(dataUrl.indexOf(',') + 1)).digest('hex');

interface RawImage {
  id: string;
  index: number;
  name: string;
  thumb: string;
  platform: string;
  category: string;
  period: string;
  summary: string;
  status: SourceImage['status'];
  duplicateOf?: string;
}

interface RawFact {
  index: number;
  label: string;
  value: string;
  unit: string;
  tags: string[];
}

interface RawSeries {
  index: number;
  kind: SeriesKind;
  name: string;
  unit: string;
  points: { k: string; v: number; note?: string }[];
}

/** 一句话的清洗：去符号、整数加千分位、按长度上限截断 */
const cleanLine = (v: unknown, max: number) => clip(formatNumbers(cleanText(v)), max);

/* ------------------------------------------------------------------ read */
async function stageRead(llm: Zhipu, cfg: PipelineConfig, input: AnalyzeInput, ctx: StageContext): Promise<{ images: RawImage[]; facts: Fact[]; series: Series[] }> {
  const { update, log, signal } = ctx;
  const total = input.images.length;
  const raw: RawImage[] = input.images.map((im, i) => ({
    id: `img${i + 1}`,
    index: i + 1,
    name: im.name,
    thumb: im.thumb,
    platform: '',
    category: 'other',
    period: '',
    summary: '',
    status: 'unread',
  }));

  // 同一张图传了两次：不必再让模型读一遍
  const firstOfHash = new Map<string, number>();
  input.images.forEach((im, i) => {
    const first = firstOfHash.get(im.hash);
    if (first === undefined) firstOfHash.set(im.hash, i);
    else {
      raw[i].status = 'duplicate';
      raw[i].duplicateOf = `img${first + 1}`;
      raw[i].summary = '与前面的截图完全相同';
    }
  });
  const unique = input.images.filter((im) => raw[im.index - 1].status !== 'duplicate');
  const batches = makeBatches(unique);
  let done = total - unique.length;
  const rawFacts: RawFact[] = [];
  const rawSeries: RawSeries[] = [];
  let lastError: ApiError | null = null;

  const publish = () => {
    const seen: Seen[] = raw
      .filter((r) => r.status === 'read')
      .map((r) => ({ index: r.index, platform: r.platform || '未识别平台', category: categoryOf(r.category) }));
    update({
      stage: 'read',
      step: 1,
      stepText: STEP_TEXT.read,
      progress: 0.04 + 0.5 * (total ? done / total : 1),
      read: { done, total },
      seen,
    });
  };
  publish();

  await mapLimit(batches, 3, async (batch) => {
    const indices = batch.map((im) => im.index);
    const urls = batch.map((im) => im.dataUrl);
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const { data, raw: meta } = await llm.chatJson<unknown>(
          { messages: extractMessages(indices, urls), effort: cfg.effortExtract, temperature: 0.2, maxTokens: 8192, signal },
          log,
        );
        const before = rawFacts.length;
        const beforeSeries = rawSeries.length;
        applyExtract(data, batch);
        const gotFacts = rawFacts.length - before;
        const gotSeries = rawSeries.length - beforeSeries;
        log(`第 ${indices.join('、')} 张读取完成：${gotFacts} 条数据、${gotSeries} 组序列（${meta.attempts} 次调用）`);
        if (!gotFacts && !gotSeries && attempt < 2) {
          // 能解析却一条数据都没有：多半是模型偶尔答偏（回复很短或答非所问）。清掉这一轮的痕迹，换一次重来
          log(`第 ${indices.join('、')} 张的回复里没有数据，重新读取一次（finish=${meta.finish}）：${meta.text.replace(/\s+/g, ' ').slice(0, 300)}`);
          for (const im of batch) Object.assign(raw[im.index - 1], { platform: '', category: 'other', period: '', summary: '', status: 'unread' });
          continue;
        }
        done += batch.length;
        publish();
        return;
      } catch (e) {
        const err = toApiError(e);
        if (FATAL.has(err.code)) throw e;
        log(`第 ${indices.join('、')} 张第 ${attempt} 次读取失败：${err.message}`);
        if (attempt >= 2) {
          for (const im of batch) {
            raw[im.index - 1].status = 'failed';
            raw[im.index - 1].summary = '这张截图没能读取，已跳过';
          }
          lastError = err;
          done += batch.length;
          publish();
          return;
        }
      }
    }
  });

  /** 把一批截图的誊录结果写进 raw / rawFacts / rawSeries */
  function applyExtract(data: unknown, batch: InputImage[]) {
    const allowed = new Set(batch.map((im) => im.index));
    const d = obj(data) ?? {};
    for (const it of list(d.images)) {
      const o = obj(it);
      if (!o) continue;
      const idx = int(o.index);
      if (!allowed.has(idx)) continue;
      const r = raw[idx - 1];
      r.platform = str(o.platform) || '未识别平台';
      r.category = str(o.category).toLowerCase() || 'other';
      r.period = str(o.period);
      r.summary = str(o.summary);
      r.status = 'read';
    }
    for (const f of list(d.facts)) {
      const o = obj(f);
      if (!o) continue;
      const label = str(o.label ?? o.name);
      const value = str(o.value ?? o.val);
      if (!label || !value) continue;
      let idx = int(o.imageIndex ?? o.index);
      // 说不清来自哪张截图的数据不采用（溯源是硬要求）；只有单张的一批可以直接归属
      if (!allowed.has(idx)) {
        if (batch.length !== 1) continue;
        idx = batch[0].index;
      }
      rawFacts.push({ index: idx, label, value, unit: str(o.unit), tags: list(o.tags).map((t) => str(t).toLowerCase()).filter(Boolean) });
    }
    for (const s of list(d.series)) {
      const o = obj(s);
      if (!o) continue;
      const kind = str(o.kind).toLowerCase() as SeriesKind;
      if (!(SERIES_KINDS as string[]).includes(kind)) continue;
      let idx = int(o.imageIndex ?? o.index);
      if (!allowed.has(idx)) {
        if (batch.length !== 1) continue;
        idx = batch[0].index;
      }
      const points = list(o.points)
        .map((p) => {
          const po = obj(p) ?? {};
          const v = num(po.v ?? po.value);
          const k = str(po.k ?? po.label ?? po.name);
          const note = str(po.note);
          return k !== '' && v !== null ? { k, v, ...(note ? { note } : {}) } : null;
        })
        .filter((p): p is { k: string; v: number; note?: string } => p !== null)
        .slice(0, 400);
      if (!points.length) continue;
      rawSeries.push({ index: idx, kind, name: str(o.name) || '数据序列', unit: str(o.unit), points });
    }
    // 模型既没描述、也没给出任何数据的截图：标记为读取失败
    for (const im of batch) {
      const r = raw[im.index - 1];
      if (r.status === 'unread') {
        r.status = 'failed';
        r.summary = '没能从这张截图里读出年度数据';
      }
    }
  }

  /* ---- 内容层面的重复：同一平台的同一份年度报告发了两次（比如不同分辨率） ---- */
  const sigOf = new Map<number, Set<string>>();
  for (const f of rawFacts) {
    const n = parseNumber(f.value);
    if (n === null) continue;
    if (!sigOf.has(f.index)) sigOf.set(f.index, new Set());
    sigOf.get(f.index)!.add(`${f.label}=${n}`);
  }
  const subset = (a: Set<string>, b: Set<string>) => a.size > 0 && b.size > 0 && [...a].every((v) => b.has(v));
  const none = new Set<string>();
  for (const r of raw) {
    if (r.status !== 'read') continue;
    const mine = sigOf.get(r.index) ?? none;
    const earlier = raw.find(
      (p) => p.index < r.index && p.status === 'read' && p.platform && p.platform === r.platform && (subset(mine, sigOf.get(p.index) ?? none) || subset(sigOf.get(p.index) ?? none, mine)),
    );
    if (earlier) {
      r.status = 'duplicate';
      r.duplicateOf = earlier.id;
      r.summary = `与第 ${earlier.index} 张是同一份年度报告`;
    }
  }
  // 同一份数据在几张截图里重复出现时只保留第一条
  const keptIndex = new Set(raw.filter((r) => r.status === 'read').map((r) => r.index));
  const seenFact = new Set<string>();
  const facts: Fact[] = [];
  const series: Series[] = [];
  let n = 0;
  for (const r of raw) {
    if (!keptIndex.has(r.index)) continue;
    const category = categoryOf(r.category);
    for (const f of rawFacts) {
      if (f.index !== r.index) continue;
      const key = `${r.platform}|${f.label}|${f.value}`;
      if (seenFact.has(key)) continue;
      seenFact.add(key);
      n += 1;
      facts.push({ id: `f${n}`, imageId: r.id, platform: r.platform, category, label: f.label, value: f.value, unit: f.unit, number: parseNumber(f.value), tags: f.tags });
    }
  }
  n = 0;
  for (const r of raw) {
    if (!keptIndex.has(r.index)) continue;
    for (const s of rawSeries) {
      if (s.index !== r.index) continue;
      n += 1;
      series.push({ id: `s${n}`, imageId: r.id, kind: s.kind, name: s.name, unit: s.unit, points: s.points });
    }
  }

  if (!facts.length && !series.length) {
    // 一张都没读出来：把真实原因告诉用户（超时 / 上游故障 / 确实没有数据）
    if (!raw.some((r) => r.status === 'read') && lastError) throw lastError;
    throw new ApiError('EMPTY', '没能从这些截图里读出足够的年度数据', 0, '试试换成带年度总结、账单汇总或统计数字的截图。');
  }
  if (raw.some((r) => r.status === 'failed')) {
    log(`有 ${raw.filter((r) => r.status === 'failed').length} 张截图没能读取，已跳过，其余照常分析`);
  }
  return { images: raw, facts, series };
}

/* ------------------------------------------------------------------ cross */
const FALLBACK_THEME = { highlight: '这一年，完整的我。', roast: '人间清醒版年度总结。' };

async function stageCross(
  llm: Zhipu,
  cfg: PipelineConfig,
  input: AnalyzeInput,
  facts: Fact[],
  series: Series[],
  ctx: StageContext,
): Promise<{ theme: { highlight: string; roast: string }; insights: Insight[] }> {
  const { log, signal } = ctx;
  ctx.update({ stage: 'cross', step: 2, stepText: STEP_TEXT.cross, progress: 0.6 });
  if (facts.length < 2) {
    log('可用数据不足两条，跳过跨平台关联');
    return { theme: FALLBACK_THEME, insights: [] };
  }
  try {
    const { data } = await llm.chatJson<Dict>({ messages: crossMessages({ facts, series, note: input.note }), effort: cfg.effortEdit, maxTokens: 8192, signal }, log);
    const ids = new Set(facts.map((f) => f.id));
    const insights: Insight[] = [];
    for (const x of list(data?.insights)) {
      const o = obj(x);
      if (!o) continue;
      const title = cleanLine(o.title, 60);
      const factIds = [...new Set(list(o.factIds ?? o.facts).map(idOf).filter((id) => ids.has(id)))];
      // 一条洞察至少要站得住两条数据；锐评越过红线的洞察整条不采用
      const roast = cleanLine(o.rs ?? o.roast, 120) || title;
      if (!title || factIds.length < 2 || unsafeRoast(roast)) continue;
      insights.push({
        id: `x${insights.length + 1}`,
        kind: str(o.kind) === 'echo' ? 'echo' : 'contrast',
        title,
        platforms: list(o.platforms).map(cleanText).filter(Boolean),
        factIds,
        hl: cleanLine(o.hl ?? o.highlight, 120) || title,
        rs: roast,
      });
      if (insights.length >= 8) break;
    }
    const t = obj(data?.theme) ?? {};
    const theme = {
      highlight: cleanLine(t.highlight ?? t.hl, 24) || FALLBACK_THEME.highlight,
      roast: cleanLine(t.roast ?? t.rs, 24) || FALLBACK_THEME.roast,
    };
    log(`跨平台洞察 ${insights.length} 条；年度主题「${theme.highlight}」`);
    return { theme, insights };
  } catch (e) {
    const err = toApiError(e);
    if (FATAL.has(err.code)) throw e;
    // 关联挖掘只是锦上添花：失败就降级为不做关联，后面的撰稿照常进行
    log(`跨平台关联失败，已降级：${err.message}`);
    return { theme: FALLBACK_THEME, insights: [] };
  }
}

/* ----------------------------------------------------------------- write */
async function stageWrite(llm: Zhipu, cfg: PipelineConfig, messages: ReturnType<typeof writeMessages>, ctx: StageContext): Promise<Dict[]> {
  const { data } = await llm.chatJson<Dict>({ messages, effort: cfg.effortEdit, maxTokens: 16384, signal: ctx.signal }, ctx.log);
  return list(data?.posters).map(obj).filter((p): p is Dict => !!p);
}

const HL: CopyLimits = { kicker: 18, title: 34, sub: 60, tag: 12, note: 44 };
const RS: CopyLimits = { kicker: 22, title: 44, sub: 72, tag: 12, note: 44 };

/** 文案安全兜底：清洗 + 锐评越界退回高光稿。返回清洗后的海报与被替换的句子数 */
function sanitizePosters(posters: Dict[]): { posters: Dict[]; replaced: number } {
  const out: Dict[] = [];
  let replaced = 0;
  for (const p of posters) {
    const hl = cleanCopy(p.hl ?? p.highlight, HL);
    const rs = cleanCopy(p.rs ?? p.roast, RS);
    for (const key of ['kicker', 'title', 'sub'] as const) {
      if (unsafeRoast(rs[key])) {
        rs[key] = hl[key];
        replaced += 1;
      }
    }
    for (const c of [hl, rs]) {
      c.tags = c.tags.filter((t) => !unsafeRoast(t));
      c.notes = c.notes.filter((t) => !unsafeRoast(t));
    }
    if (!hl.title && !rs.title) continue;
    // 归一化时优先读 highlight / roast 键，这里必须删掉，保证用的是清洗后的文案
    const next: Dict = { ...p, hl, rs };
    delete next.highlight;
    delete next.roast;
    out.push(next);
  }
  return { posters: out, replaced };
}

const titleOf = (p: Dict) => str(obj(p.hl ?? p.highlight)?.title) || str(obj(p.rs ?? p.roast)?.title) || str(p.title);

/* ----------------------------------------------------------------- 主流程 */
export async function runAnalysis(llm: Zhipu, cfg: PipelineConfig, input: AnalyzeInput, ctx: StageContext): Promise<Report | null> {
  const started = Date.now();
  const { log, signal } = ctx;

  const read = await stageRead(llm, cfg, input, ctx);
  const cross = await stageCross(llm, cfg, input, read.facts, read.series, ctx);

  ctx.update({ stage: 'write', step: 3, stepText: STEP_TEXT.write, progress: 0.7 });
  const wi: WriteInput = { owner: input.owner, note: input.note, theme: cross.theme, facts: read.facts, series: read.series, insights: cross.insights };
  let posters = await stageWrite(llm, cfg, writeMessages(wi), ctx);
  log(`主稿 ${posters.length} 张海报`);

  // 张数不足时补一稿：只允许使用还没被任何海报用过的数据
  if (posters.length < MIN_POSTERS) {
    const need = Math.min(MIN_POSTERS - posters.length, 6);
    const used = new Set<string>();
    const titles = posters.map(titleOf).filter(Boolean);
    for (const p of posters) {
      for (const f of list(p.factIds ?? p.facts)) used.add(idOf(f));
      for (const it of [obj(p.stat), ...list(p.items).map(obj)]) {
        const id = str(it?.factId ?? it?.fact);
        if (id) used.add(id);
      }
    }
    const unused = read.facts.filter((f) => !used.has(f.id));
    if (unused.length) {
      ctx.update({ progress: 0.82 });
      try {
        const more = await stageWrite(llm, cfg, topupMessages(wi, { titles, usedFactIds: [...used], need }), ctx);
        posters = [...posters, ...more.filter((p) => !titles.includes(titleOf(p)))];
        log(`补稿后共 ${posters.length} 张海报`);
      } catch (e) {
        const err = toApiError(e);
        if (FATAL.has(err.code)) throw e;
        log(`补稿失败，按现有张数继续：${err.message}`);
      }
    }
  }

  ctx.update({ stage: 'layout', step: 4, stepText: STEP_TEXT.layout, progress: 0.94 });
  const clean = sanitizePosters(posters);
  if (clean.replaced) log(`有 ${clean.replaced} 句锐评越过了红线，已退回高光稿`);
  const report = normalizeReport(
    {
      images: read.images.map(({ id, index, name, thumb, platform, category, period, summary, status, duplicateOf }) => ({
        id, index, name, thumb, platform, category, period, summary, status, ...(duplicateOf ? { duplicateOf } : {}),
      })),
      facts: read.facts,
      series: read.series,
      insights: cross.insights,
      theme: cross.theme,
      posters: clean.posters.map((p) => ({ ...p, echo: cleanText(p.echo) || undefined, source: cleanText(p.source) })),
    },
    { id: input.id, owner: input.owner, note: input.note, model: input.model, durationMs: Date.now() - started },
  );
  if (signal.aborted) throw new ApiError('CANCELLED', '已取消', 0);
  log(`排版完成：${report.posters.length} 张海报，${report.meta.factCount} 条数据，脱敏 ${report.meta.maskedCount} 处`);
  return report.posters.length ? report : null;
}

/* ------------------------------------------------------------ 离线演示 */
/**
 * ANALYZE_MOCK=1：不调用模型，按真实的节奏模拟四个阶段的进度，最后返回内置样本。
 * 结果带 meta.mock，界面会明确标注「演示模式」，不会冒充用户截图的分析结果。
 */
export async function runMock(input: AnalyzeInput, ctx: StageContext): Promise<Report | null> {
  const started = Date.now();
  const total = input.images.length;
  const sample = buildSampleReport();
  for (let done = 1; done <= total; done++) {
    await sleep(380, ctx.signal);
    ctx.update({
      stage: 'read',
      step: 1,
      stepText: STEP_TEXT.read,
      progress: 0.04 + 0.5 * (done / total),
      read: { done, total },
      // 用户的截图并没有被读取：缩略图下如实标注，不把样本里的平台名安到用户的截图上
      seen: Array.from({ length: done }, (_, i) => ({ index: i + 1, platform: '演示 · 未读取', category: 'other' as const })),
    });
  }
  await sleep(600, ctx.signal);
  ctx.update({ stage: 'cross', step: 2, stepText: STEP_TEXT.cross, progress: 0.64 });
  await sleep(700, ctx.signal);
  ctx.update({ stage: 'write', step: 3, stepText: STEP_TEXT.write, progress: 0.8 });
  await sleep(500, ctx.signal);
  ctx.update({ stage: 'layout', step: 4, stepText: STEP_TEXT.layout, progress: 0.96 });
  await sleep(300, ctx.signal);
  const note = input.note ? `（离线演示模式：以下为内置示例数据，不是你上传截图的分析结果）${input.note}` : '（离线演示模式：以下为内置示例数据，不是你上传截图的分析结果）';
  const report: Report = {
    ...sample,
    id: input.id,
    owner: sample.owner,
    note,
    createdAt: new Date().toISOString(),
    meta: { ...sample.meta, sample: false, mock: true, model: 'mock', durationMs: Date.now() - started },
  };
  return report;
}
