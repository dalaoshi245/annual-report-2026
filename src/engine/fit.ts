/**
 * 文本量度与自适应字号。
 * 用 Canvas measureText（与 DOM 同一套字体引擎）模拟浏览器断行，算出给定文本
 * 在「固定宽度 + 行数上限」内能用的最大字号。纯计算、同步、带缓存，
 * 所以高光 ⇄ 锐评切换时不需要重新量度，也不会触发同步回流。
 *
 * 断行规则（按优先级）：
 *   1. 行数不超过上限、字号尽量大（二分求解）；
 *   2. 末行不能只剩一两个字（孤字成行）；
 *   3. 展示级大字不在词的中间断开——用 Intl.Segmenter 的中文分词找词边界，
 *      配合标点与空格，挑一个字号几乎不变、断在词边界的断法。
 */
import { FAMILIES, familyWeight, type Family } from './fonts';

export interface FitSpec {
  text: string;
  family: Family;
  weight: number;
  /** 可用宽度（px） */
  w: number;
  /** 最大字号 */
  max: number;
  /** 最小字号，低于它宁可裁切也不再缩小 */
  min?: number;
  /** 最多行数，默认 1（不换行） */
  lines?: number;
  /** 字距（em） */
  tracking?: number;
}

export interface FitResult {
  size: number;
  lines: number;
  /**
   * 每一行的断行位置（按模拟排版的真实断点写死，渲染结果与量度结果完全一致）：
   * 正数表示在该下标前插入换行，负数 -n 表示把下标 n 处的空格换成换行
   */
  br?: number[];
}

/** 量度留的余量：吸收逐段量度与整段排版之间的细微差异（每行断点都会写死，余量太小会被浏览器二次折行） */
const SAFE = 1.01;
const WIDTH_SLACK = 1;

interface Unit {
  t: string;
  /** 100px 字号下的宽度（已含余量） */
  w: number;
  space: boolean;
  /** 文本里的硬换行 */
  br?: boolean;
  /** 该单元首字符在原文里的下标 */
  at: number;
}

interface Tokens {
  units: Unit[];
  /** 词边界的起始下标（含 0） */
  bounds: Set<number>;
}

let ctx: CanvasRenderingContext2D | null = null;
const widthCache = new Map<string, number>();
const tokenCache = new Map<string, Tokens>();
const boundaryCache = new Map<string, Set<number>>();
const fitCache = new Map<string, FitResult>();

export function clearFontCaches() {
  widthCache.clear();
  tokenCache.clear();
  boundaryCache.clear();
  fitCache.clear();
}

function measure100(text: string, family: Family, weight: number): number {
  const key = `${family}|${weight}|${text}`;
  let w = widthCache.get(key);
  if (w === undefined) {
    if (!ctx && typeof document !== 'undefined') {
      try {
        ctx = document.createElement('canvas').getContext('2d');
      } catch {
        ctx = null;
      }
    }
    if (ctx) {
      ctx.font = `${weight} 100px ${FAMILIES[family]}`;
      w = ctx.measureText(text).width;
    } else {
      w = text.length * 100;
    }
    if (widthCache.size > 40000) widthCache.clear();
    widthCache.set(key, w);
  }
  return w;
}

const CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF\uAC00-\uD7AF]/u;
/** 不能出现在行首的字符：吸附到前一个断行单元 */
const NO_START = '，。、；：！？）」』】》〉’”%,.;:!?)]}…—～';
/** 不能出现在行尾的字符：吸附到后一个断行单元 */
const NO_END = '（「『【《〈“‘([{「『';
const WS = /\s/u;

/* ---------- 分词：展示级大字只在词与词之间断行 ---------- */
let segmenter: Intl.Segmenter | null | undefined;
function wordBoundaries(text: string): Set<number> {
  const hit = boundaryCache.get(text);
  if (hit) return hit;
  const out = new Set<number>();
  try {
    segmenter ??= typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter('zh', { granularity: 'word' }) : null;
    if (segmenter) for (const seg of segmenter.segment(text)) out.add(seg.index);
  } catch {
    out.clear();
  }
  if (boundaryCache.size > 8000) boundaryCache.clear();
  boundaryCache.set(text, out);
  return out;
}

function tokenize(text: string, family: Family, weight: number): Tokens {
  const key = `${family}|${weight}|${text}`;
  const hit = tokenCache.get(key);
  if (hit) return hit;

  const units: Unit[] = [];
  let buf = ''; // 拉丁字母、数字等连续文本
  let bufAt = 0;
  let pend = ''; // 开引号、开括号不能落在行尾：先挂起，并入后面那个单元
  let pendAt = 0;
  const emit = (t: string, at: number, w: number, space = false, br = false) => {
    units.push({ t, w, space, br, at });
  };
  const flush = () => {
    if (pend || buf) emit(pend + buf, pend ? pendAt : bufAt, measure100(pend + buf, family, weight) * SAFE);
    pend = '';
    buf = '';
  };
  const spaceW = measure100(' ', family, weight) * SAFE;
  const chars = Array.from(text);
  let pos = 0;

  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const at = pos;
    pos += ch.length;
    if (ch === '\n') {
      flush();
      emit('\n', at, 0, false, true);
    } else if (WS.test(ch)) {
      flush();
      if (units.length && !units[units.length - 1].space) emit(' ', at, spaceW, true);
    } else if (NO_END.includes(ch)) {
      if (buf) flush();
      if (!pend) pendAt = at;
      pend += ch;
    } else if (CJK.test(ch)) {
      if (buf) flush();
      emit(pend + ch, pend ? pendAt : at, measure100(pend + ch, family, weight) * SAFE);
      pend = '';
    } else if (NO_START.includes(ch)) {
      // 不能落在行首：并进前一个单元
      if (!buf && !pend) {
        const last = units[units.length - 1];
        if (last && !last.space && !last.br) {
          last.t += ch;
          last.w = measure100(last.t, family, weight) * SAFE;
          continue;
        }
      }
      if (pend) {
        buf = pend + ch;
        bufAt = pendAt;
        pend = '';
      } else {
        if (!buf) bufAt = at;
        buf += ch;
      }
    } else {
      if (!buf) bufAt = at;
      buf += ch;
    }
  }
  flush();

  const tokens: Tokens = { units, bounds: wordBoundaries(text) };
  if (tokenCache.size > 8000) tokenCache.clear();
  tokenCache.set(key, tokens);
  return tokens;
}

/** 模拟整段排版的结果 */
interface Layout {
  lines: number;
  /** 末行填充比例（末行很短就是「孤字成行」） */
  fill: number;
  /** 最短一行的填充比例 */
  min: number;
  /** 是否存在落在词中间的断行（上一行末尾既不是标点也不是空格，断点也不在词边界） */
  mid: boolean;
  /** 是否存在没断在标点之后的断行（词边界断开比词中间好，但仍不如断在标点之后） */
  offPunct: boolean;
  /** 各行的断点（编码方式同 FitResult.br），只收软换行，不含文本里原有的硬换行 */
  breaks: number[];
}

function layout(tok: Tokens, size: number, width: number, tracking: number): Layout {
  const scale = size / 100;
  let x = 0;
  let pending = 0;
  let lines = 1;
  let prev = '';
  let mid = false;
  let offPunct = false;
  let min = 1;
  let lastSpaceAt = -1;
  const breaks: number[] = [];
  const endLine = () => {
    min = Math.min(min, x / width);
  };
  for (const u of tok.units) {
    if (u.br) {
      endLine();
      lines++;
      x = 0;
      pending = 0;
      prev = '';
      continue;
    }
    if (u.space) {
      if (x > 0) pending = u.w * scale + tracking * size;
      lastSpaceAt = u.at;
      prev = ' ';
      continue;
    }
    const w = u.w * scale + tracking * size * Math.max(0, Array.from(u.t).length - 1);
    if (x > 0 && x + pending + w > width) {
      endLine();
      lines++;
      x = 0;
      pending = 0;
      // 断在空格处就把空格换成换行（不留行尾空格），否则在这个单元之前断
      const atSpace = prev === ' ' && lastSpaceAt >= 0;
      breaks.push(atSpace ? -lastSpaceAt - 1 : u.at);
      // 数字和它后面的量词也不拆开（「143 / 单」）
      if (prev !== ' ' && !BREAK_AFTER.has(prev) && !tok.bounds.has(u.at)) mid = true;
      else if (/[0-9]$/.test(prev) && !/^[0-9.,]/.test(u.t)) mid = true;
      if (!PUNCT.has(prev)) offPunct = true;
    }
    prev = u.t.charAt(u.t.length - 1);
    x += pending + w;
    pending = 0;
    // 比整行还长的单元按逐字断行折算（DOM 侧对应 overflow-wrap: anywhere）
    if (x > width) {
      const extra = Math.floor(x / width);
      lines += extra;
      x -= extra * width;
    }
  }
  endLine();
  return { lines, fill: Math.min(1, x / width), min: Math.min(1, min), mid, offPunct, breaks };
}

function countLines(tok: Tokens, size: number, width: number, tracking: number): number {
  return layout(tok, size, width, tracking).lines;
}

/** 指定字号下的整段宽度（不换行时使用） */
export function advanceAt(spec: FitSpec, size: number): number {
  const tracking = spec.tracking ?? 0;
  let total = 0;
  for (const u of tokenize(spec.text, spec.family, familyWeight(spec.family, spec.weight)).units) {
    total += (u.w * size) / 100 + tracking * size * Math.max(0, Array.from(u.t).length - 1);
  }
  return total;
}

/** 在给定字号下会排成几行 */
export function linesAt(spec: FitSpec, size: number): number {
  return countLines(
    tokenize(spec.text, spec.family, familyWeight(spec.family, spec.weight)),
    size,
    spec.w * WIDTH_SLACK,
    spec.tracking ?? 0,
  );
}

/** 末行填充低于这个比例视为孤字成行，值得换个断法 */
const RUNT = 0.34;
/** 不在这个字号以上的文字按正文处理：正文在词中间断行是正常的 */
const DISPLAY_MIN = 20;
/** 换断法之后，任何一行都不该短于这个比例（避免修掉末行孤字，却造出一行只剩两个字） */
const FLOOR = 0.3;
/** 可以在其后强制断行的标点 */
const BREAK_AFTER = new Set(Array.from('，。；：！？、,;:!?—'));
/** 展示级文字优先断在这些标点之后（句子与分句的自然边界） */
const PUNCT = new Set(Array.from('，。；：！？,;:!?'));

/** 候选断点：标点之后 → 空格处 → 词边界处（正数表示在该下标前插入换行，负数 -n 表示把下标 n 处的空格换成换行） */
function breakCandidates(text: string, bounds: Set<number>): number[] {
  const chars = Array.from(text);
  const afterPunct: number[] = [];
  const atSpace: number[] = [];
  const atWord: number[] = [];
  let pos = 0;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const at = pos;
    pos += ch.length;
    if (i === 0 || i === chars.length - 1) continue;
    // 避头尾：标点不能落在行首，开引号不能落在行尾
    if (NO_START.includes(ch) || NO_END.includes(chars[i - 1])) continue;
    if (BREAK_AFTER.has(ch)) afterPunct.push(at + ch.length);
    else if (ch === ' ' && chars[i + 1] !== ' ') atSpace.push(-at - 1);
    else if (bounds.has(at)) atWord.push(at);
  }
  // 词边界可能很多：均匀抽样，控制计算量
  const stride = Math.ceil(atWord.length / 8);
  const words = atWord.filter((_, i) => i % stride === 0);
  return [...afterPunct, ...atSpace, ...words].slice(0, 16);
}

/** 按断点写入硬换行：正数表示在该下标前插入换行，负数 -n 表示把下标 n 处的空格换成换行 */
export function applyBreaks(text: string, br: number[]): string {
  if (!br.length) return text;
  const sorted = [...br].sort((a, b) => Math.abs(a) - Math.abs(b));
  let out = '';
  let pos = 0;
  for (const at of sorted) {
    const i = at < 0 ? -at - 1 : at;
    if (i < pos || i >= text.length) continue;
    out += text.slice(pos, i) + '\n';
    pos = at < 0 ? i + 1 : i;
  }
  return out + text.slice(pos);
}

const withBreak = (text: string, at: number) => applyBreaks(text, [at]);

export function fitSize(spec: FitSpec): FitResult {
  const min = spec.min ?? 8;
  const maxLines = spec.lines ?? 1;
  const tracking = spec.tracking ?? 0;
  const key = [spec.text, spec.family, spec.weight, Math.round(spec.w * 4), spec.max, min, maxLines, tracking].join('|');
  const hit = fitCache.get(key);
  if (hit) return hit;

  if (!spec.text) return { size: min, lines: 0 };

  const fam = spec.family;
  const wt = familyWeight(fam, spec.weight);
  const tok = tokenize(spec.text, fam, wt);
  const width = spec.w * WIDTH_SLACK;
  /** 自然断行下，行数不超上限的最大字号 */
  const natural = (t: Tokens): number => {
    if (countLines(t, spec.max, width, tracking) <= maxLines) return spec.max;
    if (countLines(t, min, width, tracking) > maxLines) return min;
    let lo = min;
    let hi = spec.max;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      if (countLines(t, mid, width, tracking) <= maxLines) lo = mid;
      else hi = mid;
    }
    return lo;
  };

  let size: number;
  let br: number[] | undefined;
  if (maxLines === 1) {
    const total = advanceAt(spec, 100);
    size = total > 0 ? Math.min(spec.max, (width / total) * 100) : spec.max;
  } else {
    size = natural(tok);
    const nat = layout(tok, size, width, tracking);
    // 两种情况值得换个断法（字号基本不变）：
    //   1. 末行只剩一两个字（孤字成行）；
    //   2. 展示级文字没有断在标点之后——至少要断在词边界，能断在标点之后最好
    const display = size >= DISPLAY_MIN;
    if (nat.lines >= 2 && (nat.fill < RUNT || (display && nat.offPunct)) && size > min) {
      const rank = (r: Layout) => (display ? (r.mid ? 2 : r.offPunct ? 1 : 0) : 0);
      let best = { size, lines: nat.lines, min: nat.min, rank: rank(nat), at: 0 };
      for (const at of breakCandidates(spec.text, tok.bounds)) {
        const t2 = tokenize(withBreak(spec.text, at), fam, wt);
        const s2 = natural(t2);
        if (s2 < size * 0.9) continue;
        const l2 = layout(t2, s2, width, tracking);
        // 不能修掉末行孤字，却在别的位置留下一行只剩两个字
        if (l2.min < FLOOR && l2.min < nat.min + 0.15) continue;
        const r2 = rank(l2);
        // 依次比较：行数少 → 断在标点之后 > 词边界 > 词中间 → 字号大 → 最短的一行更饱满
        const better =
          l2.lines < best.lines ||
          (l2.lines === best.lines &&
            (r2 < best.rank ||
              (r2 === best.rank &&
                (s2 > best.size + 0.01 || (Math.abs(s2 - best.size) <= 0.01 && l2.min > best.min + 0.03)))));
        if (better) best = { size: s2, lines: l2.lines, min: l2.min, rank: r2, at };
      }
      if (best.at) {
        size = best.size;
        br = [best.at];
      }
    }
  }
  size = Math.max(min, Math.floor(size * 2) / 2);

  // 把模拟排版的每一行断点都写死：渲染结果与量度结果完全一致，不会因为浏览器多挤出半个字而错位。
  // 候选断点先写入得到临时文本，临时文本里的下标要换算回原文下标（插入换行 +1，删掉空格 −1）
  const cand = br?.[0];
  const text2 = cand === undefined ? spec.text : withBreak(spec.text, cand);
  const fin = layout(tokenize(text2, fam, wt), size, width, tracking);
  const toOriginal = (j: number) => {
    if (cand === undefined) return j;
    if (cand >= 0) return j > cand ? j - 1 : j;
    return j > -cand - 1 ? j + 1 : j;
  };
  const soft = fin.breaks.map((j) => {
    const o = toOriginal(j < 0 ? -j - 1 : j);
    return j < 0 ? -o - 1 : o;
  });
  const all = [...(br ?? []), ...soft];
  const res: FitResult = { size, lines: fin.lines, ...(all.length ? { br: all } : {}) };
  if (fitCache.size > 20000) fitCache.clear();
  fitCache.set(key, res);
  return res;
}
