import type { LayoutId, PaletteId, Poster, Series, SeriesKind } from './types';
import { LAYOUT_IDS } from './constants';

type EligibleProps = Pick<Poster, 'role' | 'stat' | 'items' | 'echo'>;

/** 取第一条符合 kind 的序列（按海报引用顺序） */
export function pickSeries<T extends Series | undefined>(list: T[], ...kinds: SeriesKind[]): T | undefined {
  return list.find((s) => s && kinds.includes(s.kind));
}

/** 只保留点数达标、取值合法、可被版式安全渲染的序列 */
export function usableSeries(s: Series | undefined): boolean {
  if (!s) return false;
  const pts = s.points ?? [];
  if (!pts.length) return false;
  // route 的 k 是机场三字码 / 城市名，其余序列的 v 必须是有限数值
  return pts.every((p) => (s.kind === 'route' ? !!p.k : Number.isFinite(p.v)));
}

/**
 * 一张海报在「不改数据」的前提下可以落到哪些版式。
 * 版式对数据有硬性要求（没有航线数据就排不出航线图），所以换版式只在可满足的集合里循环。
 */
export function eligibleLayouts(p: EligibleProps, series: Series[] = []): LayoutId[] {
  const out = new Set<LayoutId>();
  const itemCount = p.items?.length ?? 0;
  const has = (kinds: SeriesKind[], min: number) =>
    series.some((s) => s && kinds.includes(s.kind) && s.points.length >= min);
  const rankingPts = series.find((s) => s?.kind === 'ranking')?.points.length ?? 0;

  // 通用版式：只要有文案就能排
  out.add('klein-minimal');
  out.add('swiss-diandian');

  if (p.stat) out.add('giant-number');
  if (p.stat && p.echo) out.add('repeat-type');

  if (itemCount >= 2) out.add('split-contrast');
  if (itemCount >= 3) out.add('ranking-editorial');

  if (has(['route'], 2)) out.add('cover-route');
  if (has(['months', 'hours'], 6)) out.add('timeline-blocks');
  if (rankingPts >= 2) out.add('split-contrast');
  if (rankingPts >= 3) out.add('ranking-editorial');
  if (has(['heatmap', 'hours', 'ranking'], 2)) out.add('geek-matrix');

  if (p.role === 'cover') out.add('magazine-cover');
  if (p.role === 'share') out.add('identity-manifesto');

  // 按目录顺序输出，保证换版式时的循环顺序稳定
  return LAYOUT_IDS.filter((id) => out.has(id));
}

/** 每套版式契合的配色，首个为该版式的默认配色 */
export function paletteOptions(layout: LayoutId): PaletteId[] {
  switch (layout) {
    case 'swiss-diandian':
      return ['paper']; // 签名版式：暖灰报刊纸 + 克莱因蓝 / 朱砂红 / 信号黄，不换底色
    case 'magazine-cover':
      return ['paper', 'white', 'red', 'black', 'cream', 'book'];
    case 'giant-number':
      return ['obsidian', 'white', 'paper', 'black', 'red', 'terminal', 'sun'];
    case 'repeat-type':
      return ['red', 'cream', 'black', 'paper', 'sun'];
    case 'klein-minimal':
      return ['white', 'obsidian', 'blue'];
    case 'cover-route':
      return ['white', 'paper', 'book', 'blue', 'obsidian'];
    case 'geek-matrix':
      return ['terminal', 'obsidian', 'black', 'white'];
    case 'ranking-editorial':
      return ['white', 'black', 'red', 'paper', 'cream', 'terminal'];
    case 'split-contrast':
      return ['black', 'red', 'paper', 'obsidian', 'sun'];
    case 'timeline-blocks':
      return ['paper', 'white', 'cream', 'black', 'obsidian', 'book'];
    case 'identity-manifesto':
      return ['white', 'obsidian', 'red', 'paper', 'black', 'blue', 'book'];
  }
}

/**
 * 「换一版」的候选序列：先保证版式一定不同，配色随之轮换。
 * 返回值不含当前组合本身。
 */
export function restyleOptions(
  p: Pick<Poster, 'role' | 'stat' | 'items' | 'echo' | 'layout' | 'palette'>,
  series: Series[] = [],
): { layout: LayoutId; palette: PaletteId }[] {
  const others = eligibleLayouts(p, series).filter((l) => l !== p.layout);
  const out: { layout: LayoutId; palette: PaletteId }[] = [];
  others.forEach((layout, i) => {
    const pal = paletteOptions(layout);
    // 同一版式给出两个配色位，轮转后与当前配色错开
    [pal[i % pal.length], pal[(i + 1) % pal.length]].forEach((palette) => {
      if (layout === p.layout && palette === p.palette) return;
      out.push({ layout, palette });
    });
  });
  return out;
}
