/**
 * 归一化：把模型输出（结构可能不完整）整理成前端可直接渲染的 Report。
 * 服务端在流水线末尾调用一次；浏览器端收到结果后再调用一次做兜底；
 * 内置示例数据也走同一条路径，保证示例与真实生成的行为完全一致。
 */
import type {
  AuditIssue,
  Category,
  Chapter,
  Copy,
  Fact,
  Insight,
  LayoutId,
  PaletteId,
  Poster,
  PosterItem,
  PosterStat,
  Report,
  Role,
  Series,
  SeriesKind,
  SourceImage,
  Topic,
} from './types';
import { CATEGORY_IDS, LAYOUT_IDS, MAX_POSTERS, PALETTE_IDS, REPORT_YEAR, SERIES_KINDS } from './constants';
import { maskText, type MaskCounter } from './mask';
import { eligibleLayouts, paletteOptions, usableSeries } from './eligibility';

/* ---------- 基础读取 ---------- */
type Dict = Record<string, any>;
const isObj = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const obj = (v: unknown): Dict | undefined => (isObj(v) ? v : undefined);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const str = (v: unknown): string => {
  if (typeof v === 'string') return v.trim();
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  return '';
};
const int = (v: unknown, d: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : d;
};

/** 把「2,140」「¥8,940」「31%」这类写法解析成数值；解析不出返回 null */
export function parseNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const m = v.replace(/[,，\s¥￥$€£]/g, '').replace(/^[约+]+/, '').match(/^-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

/** 千分位格式；年份（1900—2099）不加逗号 */
export function fmtNumber(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) {
    if (n >= 1900 && n <= 2099) return String(n);
    return n.toLocaleString('en-US');
  }
  return String(n);
}

/** 数值统一成带千分位的展示串；非数值原样返回 */
export function formatValue(v: unknown): string {
  const s = str(v);
  const n = parseNumber(s);
  if (n !== null && /^[-+]?[\d,，]*(\.\d+)?\s*[%％]?$/.test(s)) {
    return fmtNumber(n) + (/[%％]$/.test(s) ? '%' : '');
  }
  return s;
}

const NUM_TOKEN = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g;

const CATEGORY_ALIAS: Record<string, Category> = {
  音乐: 'music',
  播客: 'music',
  出行: 'travel',
  旅行: 'travel',
  消费: 'finance',
  账单: 'finance',
  理财: 'finance',
  健康: 'health',
  运动: 'health',
  代码: 'geek',
  极客: 'geek',
  编程: 'geek',
  创作: 'creation',
  视频: 'creation',
  游戏: 'game',
  阅读: 'reading',
  屏幕: 'screen',
  相册: 'photo',
  照片: 'photo',
  生活: 'life',
  其他: 'other',
};

function category(v: unknown, fallback: Category = 'other'): Category {
  const s = str(v).toLowerCase();
  if ((CATEGORY_IDS as string[]).includes(s)) return s as Category;
  return CATEGORY_ALIAS[str(v)] ?? fallback;
}

const FAMILY_HINT =
  /家人|家庭|父母|爸妈|爸爸|妈妈|老婆|老公|孩子|儿子|女儿|男友|女友|伴侣|结婚|恋爱|相亲|住址|家人生日|家庭住址/;

export interface NormalizeOptions {
  sample?: boolean;
  mock?: boolean;
  model?: string;
  durationMs?: number;
  id?: string;
  note?: string;
  owner?: string;
  year?: number;
  now?: string;
}

const ROLE_CHAPTER: Record<Role, Chapter> = { cover: 1, slice: 2, easter: 3, peak: 4, share: 5 };

export function normalizeReport(raw: unknown, opts: NormalizeOptions = {}): Report {
  const counter: MaskCounter = { n: 0 };
  /** 读取字符串并脱敏 */
  const tx = (v: unknown) => maskText(str(v), counter);
  const src = obj(raw) ?? {};
  const year = opts.year ?? REPORT_YEAR;

  /* ---------- 截图 ---------- */
  const images: SourceImage[] = arr(src.images).map((im, i) => {
    const o = obj(im) ?? {};
    const status = str(o.status);
    return {
      id: str(o.id) || `img${i + 1}`,
      index: int(o.index, i + 1),
      name: tx(o.name) || `截图 ${i + 1}`,
      thumb: str(o.thumb),
      platform: tx(o.platform) || '未知平台',
      category: category(o.category),
      period: tx(o.period),
      summary: tx(o.summary),
      status: (['read', 'duplicate', 'failed', 'unread'] as const).find((s) => s === status) ?? 'read',
      duplicateOf: str(o.duplicateOf) || undefined,
    };
  });
  const imageById = new Map(images.map((im) => [im.id, im]));
  const usableImage = (id: string) => {
    const im = imageById.get(id);
    return !!im && im.status === 'read';
  };

  /* ---------- 数据与序列 ---------- */
  const facts: Fact[] = [];
  const factIds = new Set<string>();
  arr(src.facts).forEach((f, i) => {
    const o = obj(f);
    if (!o) return;
    const label = tx(o.label ?? o.name);
    const imageId = str(o.imageId ?? o.image) || images[0]?.id || '';
    if (!label || !usableImage(imageId)) return;
    let id = str(o.id) || `f${i + 1}`;
    while (factIds.has(id)) id = `${id}_${i}`;
    factIds.add(id);
    const im = imageById.get(imageId);
    facts.push({
      id,
      imageId,
      platform: tx(o.platform) || im?.platform || '未知平台',
      category: category(o.category, im?.category),
      label,
      value: tx(formatValue(o.value)),
      unit: tx(o.unit),
      number: parseNumber(o.value),
      tags: listOf(o.tags).map((t) => tx(t).toLowerCase()).filter(Boolean),
    });
  });
  const factById = new Map(facts.map((f) => [f.id, f]));

  const series: Series[] = [];
  const seriesIds = new Set<string>();
  arr(src.series).forEach((s, i) => {
    const o = obj(s);
    if (!o) return;
    const imageId = str(o.imageId ?? o.image) || images[0]?.id || '';
    if (!usableImage(imageId)) return;
    const kind = str(o.kind).toLowerCase() as SeriesKind;
    if (!SERIES_KINDS.includes(kind)) return;
    let id = str(o.id) || `s${i + 1}`;
    while (seriesIds.has(id)) id = `${id}_${i}`;
    seriesIds.add(id);
    const im = imageById.get(imageId);
    const points = arr(o.points)
      .map((p) => {
        const po = obj(p) ?? {};
        const v = Number(po.v);
        return {
          k: tx(po.k ?? po.label ?? po.name),
          v: Number.isFinite(v) ? v : Number.NaN,
          ...(tx(po.note) ? { note: tx(po.note) } : {}),
        };
      })
      .filter((p) => p.k !== '');
    const item: Series = {
      id,
      imageId,
      kind,
      name: tx(o.name) || '数据序列',
      unit: tx(o.unit),
      points: kind === 'route' ? points : points.filter((p) => Number.isFinite(p.v)),
    };
    if (usableSeries(item)) series.push(item);
  });
  const seriesById = new Map(series.map((s) => [s.id, s]));
  const platformOfSeries = (s: Series) => imageById.get(s.imageId)?.platform ?? '';
  const platformOfFact = (id: string) => factById.get(id)?.platform ?? '';

  /* ---------- 跨平台洞察 ---------- */
  const insights: Insight[] = [];
  arr(src.insights).forEach((x, i) => {
    const o = obj(x);
    if (!o) return;
    const ids = listOf(o.factIds ?? o.facts).map((f) => str(f)).filter((id) => factById.has(id));
    const title = tx(o.title);
    if (!title) return;
    insights.push({
      id: str(o.id) || `x${i + 1}`,
      kind: str(o.kind) === 'echo' ? 'echo' : 'contrast',
      title,
      platforms: listOf(o.platforms).map(tx).filter(Boolean),
      factIds: ids,
      hl: tx(o.hl ?? o.highlight) || title,
      rs: tx(o.rs ?? o.roast) || title,
    });
  });

  /* ---------- 海报 ---------- */
  const rawPosters = arr(src.posters).map(obj).filter((o): o is Dict => !!o);

  const roleOf = (v: unknown, i: number): Role => {
    const s = str(v).toLowerCase();
    if (s === 'cover' || s === 'slice' || s === 'easter' || s === 'peak' || s === 'share') return s;
    return i === 0 ? 'cover' : i === rawPosters.length - 1 ? 'share' : 'slice';
  };

  const factRef = (v: unknown) => {
    const id = str(isObj(v) ? (v as Dict).id : v);
    return factById.has(id) ? id : undefined;
  };

  const normCopy = (v: unknown, base?: Copy): Copy => {
    const o = obj(v) ?? {};
    const b = base ?? { kicker: '', title: '', sub: '', tags: [], notes: [] };
    return {
      kicker: tx(o.kicker ?? o.label) || b.kicker,
      title: tx(o.title) || b.title,
      sub: tx(o.sub ?? o.subtitle) || b.sub,
      tags: listOf(o.tags).map((t) => tx(t)).filter(Boolean).slice(0, 6).map((t) => t.slice(0, 18)),
      notes: listOf(o.notes).map((n) => tx(n)).filter(Boolean),
    };
  };

  const normStat = (o: Dict): PosterStat | undefined => {
    const st = obj(o.stat) ?? obj(o.big) ?? obj(o.number);
    if (!st || str(st.value) === '') return undefined;
    return {
      value: tx(formatValue(st.value)),
      unit: tx(st.unit),
      label: tx(st.label),
      factId: factRef(st.factId ?? st.fact),
    };
  };

  const normItems = (o: Dict): PosterItem[] =>
    arr(o.items)
      .map((it, j): PosterItem | null => {
        const io = obj(it) ?? {};
        const label = tx(io.label ?? io.name);
        if (!label) return null;
        return {
          id: `i${j + 1}`,
          label,
          value: tx(formatValue(io.value)),
          unit: tx(io.unit),
          factId: factRef(io.factId ?? io.fact),
        } satisfies PosterItem;
      })
      .filter((it): it is PosterItem => it !== null)
      .slice(0, 8);

  const resolveSeries = (o: Dict): Series[] => {
    const raw = o.seriesIds ?? o.series ?? o.seriesRef ?? obj(o.visual)?.series;
    const ids = listOf(raw).map((x) => str(isObj(x) ? (x as Dict).id : x));
    const seen = new Set<string>();
    const list: Series[] = [];
    for (const id of ids) {
      const s = seriesById.get(id);
      if (s && !seen.has(id)) {
        seen.add(id);
        list.push(s);
      }
    }
    return list;
  };

  // 缺少年度分享卡时，用跨平台的真实数据补一张
  const hasShare = rawPosters.some((o) => str(o.role).toLowerCase() === 'share');
  if (!hasShare) {
    const ranked = [...facts].sort((a, b) => Number(b.tags.includes('top')) - Number(a.tags.includes('top')));
    const picked: Fact[] = [];
    for (const f of ranked) {
      if (picked.length >= 6) break;
      if (f.number === null) continue;
      if (picked.some((p) => p.platform === f.platform)) continue;
      picked.push(f);
    }
    for (const f of ranked) {
      if (picked.length >= 4) break;
      if (f.number !== null && !picked.includes(f)) picked.push(f);
    }
    rawPosters.push({
      role: 'share',
      chapter: 5,
      layout: 'identity-manifesto',
      palette: 'white',
      factIds: picked.map((f) => f.id),
      items: picked.map((f) => ({ label: f.label, value: f.value, unit: f.unit, factId: f.id })),
      hl: { kicker: '年度身份 · 2026', title: tx(src.theme && isObj(src.theme) ? src.theme.highlight : '') || '这一年，完整的我。' },
      rs: { kicker: '年度身份 · 2026 · 人间清醒版', title: tx(src.theme && isObj(src.theme) ? src.theme.roast : '') || '人间清醒版年度总结。' },
    });
  }
  // 缺少封面时，把第一张升格为封面（自动补的分享卡除外）
  if (
    !rawPosters.some((o) => str(o.role).toLowerCase() === 'cover') &&
    rawPosters[0] &&
    str(rawPosters[0].role).toLowerCase() !== 'share'
  ) {
    rawPosters[0] = { ...rawPosters[0], role: 'cover', chapter: 1 };
  }

  const posters: (Poster & { order: number })[] = [];
  rawPosters.forEach((o, i) => {
    const hlSrc = obj(o.highlight) ?? obj(o.hl) ?? {};
    const rsSrc = obj(o.roast) ?? obj(o.rs) ?? {};
    const flatTitle = tx(o.title);
    if (!str(hlSrc.title) && !str(rsSrc.title) && !flatTitle) return;

    const role = roleOf(o.role, i);
    const chapterRaw = int(o.chapter, 0);
    const chapter = (chapterRaw >= 1 && chapterRaw <= 5 ? chapterRaw : ROLE_CHAPTER[role]) as Chapter;

    const stat = normStat(o);
    const items = normItems(o);
    const echo = tx(o.echo ?? obj(o.visual)?.echo) || undefined;
    const pSeries = resolveSeries(o);
    const factIds = [
      ...new Set(listOf(o.factIds ?? o.facts).map(factRef).filter((id): id is string => !!id)),
    ];
    // stat / items 上挂着的事实 ID 也算引用，保证溯源完整
    for (const extra of [stat?.factId, ...items.map((it) => it.factId)]) {
      if (extra && !factIds.includes(extra)) factIds.push(extra);
    }

    const props = { role, stat, items, echo };
    const eligible = eligibleLayouts(props, pSeries);
    const askedLayout = str(o.layout);
    let layout = (LAYOUT_IDS as string[]).includes(askedLayout) ? (askedLayout as LayoutId) : undefined;
    if (!layout || !eligible.includes(layout)) {
      layout =
        role === 'cover'
          ? 'magazine-cover'
          : role === 'share'
            ? 'identity-manifesto'
            : stat
              ? 'giant-number'
              : 'klein-minimal';
    }
    const pals = paletteOptions(layout);
    const askedPal = str(o.palette ?? o.theme) as PaletteId;
    const palette = PALETTE_IDS.includes(askedPal) && pals.includes(askedPal) ? askedPal : pals[0];

    // 隐私话题：模型标注 + 由引用的数据类别推断
    const topics = new Set<Topic>();
    for (const t of listOf(o.topics)) {
      const s = str(t).toLowerCase();
      if (s === 'finance' || s === 'health' || s === 'family') topics.add(s);
    }
    const posterCategory = category(o.category);
    if (posterCategory === 'finance') topics.add('finance');
    if (posterCategory === 'health') topics.add('health');
    for (const id of factIds) {
      const c = factById.get(id)?.category;
      if (c === 'finance') topics.add('finance');
      if (c === 'health') topics.add('health');
    }
    for (const s of pSeries) {
      const c = imageById.get(s.imageId)?.category;
      if (c === 'finance') topics.add('finance');
      if (c === 'health') topics.add('health');
    }

    const hl = normCopy(hlSrc, flatTitle ? { kicker: '', title: flatTitle, sub: '', tags: [], notes: [] } : undefined);
    // 两套文案必须并存：缺失锐评稿时退化为高光稿，保证切换模式永远有内容
    const rs = normCopy(rsSrc, hl);
    if (FAMILY_HINT.test([hl.title, hl.sub, hl.kicker, rs.title, rs.sub, rs.kicker].join(' '))) topics.add('family');

    const platforms = [...new Set([...factIds.map(platformOfFact), ...pSeries.map(platformOfSeries)].filter(Boolean))];
    const source = tx(o.source) || platforms.slice(0, 3).join(' & ') || '我的截图';

    posters.push({
      order: i,
      id: `p${String(i + 1).padStart(2, '0')}`,
      role,
      chapter,
      category: posterCategory,
      layout,
      palette,
      source,
      topics: (['finance', 'health', 'family'] as Topic[]).filter((t) => topics.has(t)),
      factIds,
      stat,
      items: items.length ? items : undefined,
      seriesIds: pSeries.map((s) => s.id),
      echo,
      hl,
      rs,
    });
  });

  posters.sort((a, b) => a.chapter - b.chapter || a.order - b.order);
  // 超出 16 张时从尾部裁掉，但分享卡保留
  let final = posters;
  if (final.length > MAX_POSTERS) {
    const share = final.find((p) => p.role === 'share');
    final = final.filter((p) => p.role !== 'share').slice(0, MAX_POSTERS - (share ? 1 : 0));
    if (share) final.push(share);
  }

  const themeSrc = obj(src.theme);
  const theme = {
    hl: tx(themeSrc?.highlight ?? themeSrc?.hl) || '这一年，完整的我。',
    rs: tx(themeSrc?.roast ?? themeSrc?.rs) || '人间清醒版年度总结。',
  };

  const report: Report = {
    id: opts.id ?? 'r1',
    year,
    owner: tx(opts.owner ?? src.owner) || '我',
    createdAt: opts.now ?? new Date().toISOString(),
    note: tx(opts.note ?? src.note),
    images,
    facts,
    series,
    insights,
    theme,
    posters: final.map(({ order: _order, ...p }, i) => ({ ...p, id: `p${String(i + 1).padStart(2, '0')}` })),
    audit: { checked: 0, grounded: {}, issues: [] },
    meta: {
      sample: opts.sample,
      mock: opts.mock,
      model: opts.model,
      durationMs: opts.durationMs,
      maskedCount: counter.n,
      platformCount: new Set([...facts.map((f) => f.platform), ...series.map(platformOfSeries)]).size,
      imageCount: images.filter((im) => im.status === 'read').length,
      factCount: facts.length,
      duplicateCount: images.filter((im) => im.status === 'duplicate').length,
    },
  };
  report.audit = auditReport(report);
  return report;
}

function near(allowed: Set<number>, n: number): boolean {
  if (allowed.has(n)) return true;
  for (const a of allowed) {
    if (Math.abs(a - n) <= Math.max(0.051, Math.abs(a) * 0.0005)) return true;
    if (Math.abs(a) >= 100 && Math.round(a / 100) * 100 === n) return true;
    if (Math.abs(a) >= 1000 && Math.round(a / 1000) * 1000 === n) return true;
  }
  return false;
}

/**
 * 数字溯源审计：海报文案里出现的每个阿拉伯数字，都必须能在它引用的截图数据里找到。
 * 找不到的不改写，只如实标出来，交给用户核对。
 */
export function auditReport(report: Pick<Report, 'posters' | 'facts' | 'series' | 'year'>): Report['audit'] {
  const factById = new Map(report.facts.map((f) => [f.id, f]));
  const seriesById = new Map(report.series.map((s) => [s.id, s]));
  const allNumbers = new Set<number>();
  for (const f of report.facts) if (f.number !== null) allNumbers.add(f.number);
  for (const s of report.series) for (const p of s.points) allNumbers.add(p.v);

  const issues: AuditIssue[] = [];
  const grounded: Record<string, number> = {};
  let checked = 0;

  for (const p of report.posters) {
    const allowed = new Set<number>();
    let refs = 0;
    for (const id of p.factIds) {
      const f = factById.get(id);
      if (f && f.number !== null) {
        allowed.add(f.number);
        refs++;
      }
    }
    for (const sid of p.seriesIds) {
      seriesById
        .get(sid)
        ?.points.forEach((pt) => {
          allowed.add(pt.v);
          const k = parseNumber(pt.k);
          if (k !== null) allowed.add(k);
        });
    }
    grounded[p.id] = refs;

    const bad = new Set<string>();
    // stat / items 上没有挂事实 ID、又对不上任何截图数据的数字，同样标出来
    const checkValue = (v: string | undefined) => {
      const n = parseNumber(v);
      if (n === null) return;
      if (!near(allowed, n) && !near(allNumbers, n)) bad.add(v ?? '');
    };
    checkValue(p.stat?.value);
    p.items?.forEach((it) => checkValue(it.value));

    for (const c of [p.hl, p.rs]) {
      for (const text of [c.kicker, c.title, c.sub, ...c.tags, ...c.notes]) {
        for (const m of text.matchAll(NUM_TOKEN)) {
          checked++;
          const n = parseNumber(m[0]);
          if (n === null) continue;
          const before = text[m.index! - 1] ?? '';
          const after = text.slice(m.index! + m[0].length);
          // 年份（含下一年 Flag）、月份序号、时刻（23 点 / 23:00）、带「万」折算单位的数据均正常识别
          const scaled = after[0] === '万' ? n * 10000 : n;
          const benign =
            n === report.year ||
            n === report.year + 1 ||
            before === ':' ||
            // 紧跟在字母后面的数字是编号的一部分（x1、PR2），不是数据
            /[A-Za-z]/.test(before) ||
            /[月点时:：]/.test(after[0] ?? '') ||
            // 区间的起点：0到3点、9—12月
            /^[到至~—–-]\d{1,3}(点|时|月|日|号)/.test(after) ||
            (/[第]/.test(before) && n <= 31);
          if (!benign && !near(allowed, n) && !near(allowed, scaled) && !near(allNumbers, n) && !near(allNumbers, scaled)) {
            bad.add(m[0]);
          }
        }
      }
    }
    if (bad.size) issues.push({ posterId: p.id, tokens: [...bad] });
  }
  return { checked, grounded, issues };
}

function oldValuePattern(value: string, n: number | null): RegExp | null {
  if (n !== null && Number.isFinite(n) && String(Math.abs(n)).length <= 15) {
    // 2140 → /2140/ 与 /2,140/ 两种写法都要命中
    const [intPart, fracPart] = String(Math.abs(n)).split('.');
    const groups = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ').split(' ');
    const body = groups.join(',?');
    const frac = fracPart ? `\\.${fracPart}` : '';
    return new RegExp(`(?<![\\d.])-?${body}${frac}(?![\\d])`, 'g');
  }
  const s = value.trim();
  return s ? new RegExp(s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : null;
}

/**
 * 用户在溯源抽屉里修正了一个数字：更新事实本身，并同步到所有引用它的海报文案。
 * 只替换「旧值的等价写法」（2140 / 2,140），不碰其它数字。
 */
export function withFactValue(report: Report, factId: string, next: string): Report {
  const prev = report.facts.find((f) => f.id === factId);
  if (!prev) return report;
  const value = formatValue(next);
  if (value === prev.value) return report;
  const facts = report.facts.map((f) =>
    f.id === factId ? { ...f, value, number: parseNumber(next) } : f,
  );
  const re = oldValuePattern(prev.value, prev.number);
  const swap = (s: string) => (re ? s.replace(re, value) : s);
  const mapCopy = (c: Copy): Copy => ({
    kicker: swap(c.kicker),
    title: swap(c.title),
    sub: swap(c.sub),
    tags: c.tags.map(swap),
    notes: c.notes.map(swap),
  });
  const posters = report.posters.map((p) => {
    const uses =
      p.factIds.includes(factId) || p.stat?.factId === factId || !!p.items?.some((it) => it.factId === factId);
    if (!uses) return p;
    return {
      ...p,
      hl: mapCopy(p.hl),
      rs: mapCopy(p.rs),
      echo: p.echo ? swap(p.echo) : p.echo,
      stat: p.stat
        ? { ...p.stat, value: p.stat.factId === factId ? value : swap(p.stat.value), label: swap(p.stat.label) }
        : undefined,
      items: p.items?.map((it) => (it.factId === factId ? { ...it, value } : it)),
    };
  });
  const nextReport: Report = { ...report, facts, posters };
  return { ...nextReport, audit: auditReport(nextReport) };
}
