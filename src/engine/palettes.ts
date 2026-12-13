/**
 * 主题配色。每套配色用「语义色位」描述，版式只引用色位、不写死颜色：
 *   bg / ink / body / muted            画布与文字
 *   accent / hot / sun                 大色块（高光强调 / 锐评强调 / 点缀）
 *   block / onBlock                    核心实色块与块上文字
 *   *Text                              可用于任意字号的强调色（对比度 ≥ 4.5）
 * 约束（由 verifyPalettes 与运行时 Design Linter 共同保证）：
 *   body、muted、*Text、on* 在各自底色上 ≥ 4.5；ink 仅保证 ≥ 3（大字号使用）。
 * 全部为纯色，没有任何渐变。
 */
import type { PaletteId } from '../../shared/types';
import { PALETTE_IDS } from '../../shared/constants';

export interface PaletteBase {
  id: PaletteId;
  bg: string;
  ink: string;
  body: string;
  muted: string;
  accent: string;
  accentText: string;
  hot: string;
  hotText: string;
  sun: string;
  block: string;
  onBlock: string;
  onBlockMuted: string;
  /** 色块上的强调色（任意字号 ≥ 4.5） */
  onBlockAccent: string;
  onAccent: string;
  onHot: string;
  onSun: string;
  line: string;
  dim: string;
  soft: string;
  /** 热力等级 0—4 */
  heat: [string, string, string, string, string];
}

/** 完整配色 = 基础色位 + 大字号可用的强调色 + 小字页面元素用色 */
export type Palette = PaletteBase & {
  /** 大字号可用的高光强调色（对比度 ≥ 3） */
  accentInk: string;
  /** 大字号可用的锐评强调色（对比度 ≥ 3） */
  hotInk: string;
  /** 页码这类小号页面元素：ink 与底色对比不够 4.5 时（如红底米字）退到正文色 */
  chrome: string;
};

const BASE: Record<PaletteId, PaletteBase> = {
  paper: {
    id: 'paper',
    bg: '#F4F1EA', ink: '#121212', body: '#121212', muted: '#5C5850',
    accent: '#1D4ED8', accentText: '#1D4ED8', hot: '#FF3B1D', hotText: '#C4210A', sun: '#FDE047',
    block: '#121212', onBlock: '#F4F1EA', onBlockMuted: '#A39E93', onBlockAccent: '#8FB0FF', onAccent: '#FFFFFF', onHot: '#121212', onSun: '#121212',
    line: 'rgba(18,18,18,0.22)', dim: 'rgba(18,18,18,0.07)', soft: '#E3DED2',
    heat: ['rgba(18,18,18,0.08)', '#B9C6F0', '#6E8DEB', '#3E6FE3', '#1D4ED8'],
  },
  white: {
    id: 'white',
    bg: '#FFFFFF', ink: '#14161A', body: '#14161A', muted: '#5F6672',
    accent: '#0066FF', accentText: '#0066FF', hot: '#FF3B1D', hotText: '#D12A0D', sun: '#FDE047',
    block: '#14161A', onBlock: '#FFFFFF', onBlockMuted: '#A3A9B5', onBlockAccent: '#5AA6FF', onAccent: '#FFFFFF', onHot: '#14161A', onSun: '#14161A',
    line: 'rgba(20,22,26,0.16)', dim: 'rgba(20,22,26,0.06)', soft: '#E9ECF2',
    heat: ['rgba(20,22,26,0.08)', '#B3D1FF', '#66A3FF', '#2E85FF', '#0066FF'],
  },
  obsidian: {
    id: 'obsidian',
    bg: '#14161A', ink: '#FFFFFF', body: '#FFFFFF', muted: '#A3A9B5',
    accent: '#0066FF', accentText: '#6AA6FF', hot: '#FF3B1D', hotText: '#FF5A40', sun: '#FDE047',
    block: '#FFFFFF', onBlock: '#14161A', onBlockMuted: '#5F6672', onBlockAccent: '#0066FF', onAccent: '#FFFFFF', onHot: '#14161A', onSun: '#14161A',
    line: 'rgba(255,255,255,0.2)', dim: 'rgba(255,255,255,0.08)', soft: '#23262D',
    heat: ['rgba(255,255,255,0.08)', '#0E3A8C', '#0F52C9', '#0B6AF5', '#5AA6FF'],
  },
  cream: {
    id: 'cream',
    bg: '#F3ECDC', ink: '#111111', body: '#111111', muted: '#4A463E',
    accent: '#111111', accentText: '#C22A0E', hot: '#FF3B1D', hotText: '#C22A0E', sun: '#FDE047',
    block: '#111111', onBlock: '#F3ECDC', onBlockMuted: '#B5AD9C', onBlockAccent: '#FF7A62', onAccent: '#F3ECDC', onHot: '#111111', onSun: '#111111',
    line: 'rgba(17,17,17,0.24)', dim: 'rgba(17,17,17,0.08)', soft: '#E4DAC4',
    heat: ['rgba(17,17,17,0.08)', '#F3B7AA', '#EC8270', '#F05C42', '#FF3B1D'],
  },
  black: {
    id: 'black',
    bg: '#111111', ink: '#F3ECDC', body: '#F3ECDC', muted: '#B5AD9C',
    accent: '#FF3B1D', accentText: '#FF5A40', hot: '#FDE047', hotText: '#FDE047', sun: '#FDE047',
    block: '#F3ECDC', onBlock: '#111111', onBlockMuted: '#4A463E', onBlockAccent: '#C22A0E', onAccent: '#111111', onHot: '#111111', onSun: '#111111',
    line: 'rgba(243,236,220,0.24)', dim: 'rgba(243,236,220,0.08)', soft: '#262420',
    heat: ['rgba(243,236,220,0.08)', '#5A1F14', '#8F2A18', '#C9321A', '#FF3B1D'],
  },
  red: {
    id: 'red',
    bg: '#F0341E', ink: '#FFF3E4', body: '#1C0500', muted: '#2A0802',
    accent: '#FFF3E4', accentText: '#1C0500', hot: '#111111', hotText: '#1C0500', sun: '#FDE047',
    block: '#111111', onBlock: '#FFF3E4', onBlockMuted: '#C9B9A6', onBlockAccent: '#FF6A50', onAccent: '#111111', onHot: '#FFF3E4', onSun: '#111111',
    line: 'rgba(17,5,0,0.3)', dim: 'rgba(17,5,0,0.1)', soft: '#C82A16',
    heat: ['rgba(17,5,0,0.12)', '#7A1607', '#4F0E04', '#2A0802', '#111111'],
  },
  terminal: {
    id: 'terminal',
    bg: '#0A0E0A', ink: '#E9F2E6', body: '#E9F2E6', muted: '#93A88E',
    accent: '#39FF14', accentText: '#39FF14', hot: '#FF3B1D', hotText: '#FF5A40', sun: '#FDE047',
    block: '#39FF14', onBlock: '#0A0E0A', onBlockMuted: '#1F4A1A', onBlockAccent: '#06280A', onAccent: '#0A0E0A', onHot: '#0A0E0A', onSun: '#0A0E0A',
    line: 'rgba(233,242,230,0.18)', dim: 'rgba(233,242,230,0.07)', soft: '#1B3A22',
    heat: ['rgba(233,242,230,0.08)', '#17351A', '#1F6B26', '#2DB32E', '#39FF14'],
  },
  sun: {
    id: 'sun',
    bg: '#FDE047', ink: '#121212', body: '#121212', muted: '#4F4708',
    accent: '#1D4ED8', accentText: '#1D4ED8', hot: '#FF3B1D', hotText: '#B91D06', sun: '#FDE047',
    block: '#121212', onBlock: '#FDE047', onBlockMuted: '#A39E93', onBlockAccent: '#FDE047', onAccent: '#FFFFFF', onHot: '#121212', onSun: '#121212',
    line: 'rgba(18,18,18,0.28)', dim: 'rgba(18,18,18,0.09)', soft: '#F2C918',
    heat: ['rgba(18,18,18,0.10)', '#F2C918', '#E0B00A', '#C89A06', '#121212'],
  },
  blue: {
    id: 'blue',
    bg: '#1D4ED8', ink: '#FFFFFF', body: '#FFFFFF', muted: '#D9E1FB',
    accent: '#FDE047', accentText: '#FDE047', hot: '#D9280C', hotText: '#FFE1D6', sun: '#FDE047',
    block: '#FFFFFF', onBlock: '#1D4ED8', onBlockMuted: '#3F4C96', onBlockAccent: '#1D4ED8', onAccent: '#1D4ED8', onHot: '#FFFFFF', onSun: '#1D4ED8',
    line: 'rgba(255,255,255,0.28)', dim: 'rgba(255,255,255,0.1)', soft: '#173FB4',
    heat: ['rgba(255,255,255,0.10)', '#4C74E5', '#7D9AEE', '#B9CAF7', '#FFFFFF'],
  },
  book: {
    id: 'book',
    bg: '#EFE6D3', ink: '#1B1712', body: '#1B1712', muted: '#584E3F',
    accent: '#1D4ED8', accentText: '#1D4ED8', hot: '#FF3B1D', hotText: '#B3300F', sun: '#FDE047',
    block: '#1B1712', onBlock: '#EFE6D3', onBlockMuted: '#B0A592', onBlockAccent: '#E9C46A', onAccent: '#FFFFFF', onHot: '#1B1712', onSun: '#1B1712',
    line: 'rgba(27,23,18,0.22)', dim: 'rgba(27,23,18,0.08)', soft: '#DACBB0',
    heat: ['rgba(27,23,18,0.08)', '#C9B896', '#A2381A', '#7C2A12', '#1B1712'],
  },
};

/* ---------- 颜色计算 ---------- */
export function parseColor(c: string): [number, number, number, number] | null {
  const s = c.trim();
  let m = s.match(/^#([0-9a-f]{3})$/i);
  if (m) return m[1].split('').map((x) => parseInt(x + x, 16)) as unknown as [number, number, number, number];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) {
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
  if (s === 'transparent') return [0, 0, 0, 0];
  return null;
}

const lin = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

export function luminance(rgb: [number, number, number]): number {
  return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2]);
}

/** 把带透明度的前景色压到底色上，得到实际呈现的颜色 */
export function flatten(fg: string, bg: string): [number, number, number] {
  const f = parseColor(fg);
  const b = parseColor(bg);
  if (!f) return b ? [b[0], b[1], b[2]] : [0, 0, 0];
  if (!b) return [f[0], f[1], f[2]];
  const a = f[3];
  return [f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a)];
}

/** WCAG 对比度 */
export function contrast(fg: string, bg: string): number {
  const b = flatten(bg, '#FFFFFF');
  const f = flatten(fg, `rgb(${b[0]},${b[1]},${b[2]})`);
  const l1 = luminance(f);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** WCAG 对大字号（≥ 24px，或 ≥ 18.66px 粗体）的最低对比度 */
export const LARGE_MIN = 3;
export const TEXT_MIN = 4.5;

export function isLargeText(size: number, weight: number): boolean {
  return size >= 24 || (size >= 18.66 && weight >= 700);
}

/** 静态校验：每套配色的语义色位是否满足各自的对比度约束 */
export function verifyPalettes(): string[] {
  const bad: string[] = [];
  for (const id of PALETTE_IDS) {
    const p = PALETTE[id];
    const need: [string, string, number, string][] = [
      [p.body, p.bg, TEXT_MIN, 'body/bg'],
      [p.muted, p.bg, TEXT_MIN, 'muted/bg'],
      [p.ink, p.bg, LARGE_MIN, 'ink/bg'],
      [p.accentText, p.bg, TEXT_MIN, 'accentText/bg'],
      [p.hotText, p.bg, TEXT_MIN, 'hotText/bg'],
      [p.onBlock, p.block, TEXT_MIN, 'onBlock/block'],
      [p.onBlockMuted, p.block, TEXT_MIN, 'onBlockMuted/block'],
      [p.onBlockAccent, p.block, TEXT_MIN, 'onBlockAccent/block'],
      [p.onAccent, p.accent, TEXT_MIN, 'onAccent/accent'],
      [p.onHot, p.hot, TEXT_MIN, 'onHot/hot'],
      [p.onSun, p.sun, TEXT_MIN, 'onSun/sun'],
    ];
    for (const [fg, bg, min, name] of need) {
      const c = contrast(fg, bg);
      if (c + 1e-6 < min) bad.push(`${id}.${name} = ${c.toFixed(2)} < ${min}`);
    }
  }
  return bad;
}

// 大字号强调色：色块本身的对比度够 3 就直接用色块色，否则退到正文安全的强调色。
// 必须放在 contrast / luminance 定义之后（模块求值时就要调用它们）。
export const PALETTE = Object.fromEntries(
  PALETTE_IDS.map((id) => {
    const p = BASE[id];
    return [
      id,
      {
        ...p,
        accentInk: contrast(p.accent, p.bg) >= LARGE_MIN ? p.accent : p.accentText,
        hotInk: contrast(p.hot, p.bg) >= LARGE_MIN ? p.hot : p.hotText,
        chrome: contrast(p.ink, p.bg) >= TEXT_MIN ? p.ink : p.body,
      },
    ];
  }),
) as Record<PaletteId, Palette>;
