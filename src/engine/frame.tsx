/**
 * 版式框架：几何、上下文类型、正文容器与几个版式共用的小工具。
 * PosterView 与各版式都依赖它，彼此之间不产生循环引用。
 */
import type { ComponentType, CSSProperties, ReactNode } from 'react';
import type { Copy, Poster, Series, SeriesKind } from '../../shared/types';
import type { Palette } from './palettes';
import { LEADING, type Family } from './fonts';
import { advanceAt, fitSize, type FitSpec } from './fit';
import { T } from './prims';

export interface Geo {
  w: number;
  h: number;
  /** 页边距 */
  p: number;
  /** 正文宽度 */
  cw: number;
  /** 正文顶部 y（页眉 + 审计章留白之下） */
  top: number;
  bodyH: number;
  footTop: number;
  narrow: boolean;
}

export function geometry(w: number, h: number): Geo {
  const narrow = w < 600;
  const p = narrow ? 36 : 48;
  const top = p + 24 + (narrow ? 72 : 78);
  const footTop = h - p - 24;
  return { w, h, p, cw: w - p * 2, top, bodyH: footTop - 22 - top, footTop, narrow };
}

/** 版式组件拿到的上下文 */
export interface LContext {
  poster: Poster;
  /** 本页引用的序列（按引用顺序） */
  series: Series[];
  pal: Palette;
  g: Geo;
  /** 设计稿尺寸换算：以 720 宽为基准，按画幅与自动缩字系数缩放。版式里所有尺寸都必须经过它 */
  u: (x: number) => number;
  hl: Copy;
  rs: Copy;
}

export type LayoutComponent = ComponentType<{ c: LContext }>;

/** 正文容器：版式里的流式内容都放在这里，溢出会被硬裁切，永远不会压到页脚 */
export function Body({ g, children, style }: { g: Geo; children: ReactNode; style?: CSSProperties }) {
  return (
    <div className="pv-body" style={{ left: g.p, top: g.top, width: g.cw, height: g.bodyH, ...style }}>
      {children}
    </div>
  );
}

export interface PosterCtx {
  index: number;
  total: number;
  owner: string;
  /** 本页核对过的数据条数 */
  grounded: number;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');
export const hasCjk = (s: string) => /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3040-\u30FF]/.test(s);

/** 取第一条符合 kind 的序列 */
export function pickSeries(list: Series[], ...kinds: SeriesKind[]): Series | undefined {
  return list.find((s) => kinds.includes(s.kind));
}

/**
 * 预估一段双面文字渲染后的高度（与 <T> 的算法一致）。
 * 版式用它做高度预算：先算标题、副文案占多高，再决定主视觉能用多少空间。
 */
export function textHeight(
  a: string | undefined,
  b: string | undefined,
  spec: Omit<FitSpec, 'text'>,
  family: Family = 'sans',
): number {
  const lead = LEADING[family];
  const h = (text?: string) => {
    if (!text) return 0;
    const r = fitSize({ ...spec, text, family });
    return r.lines * r.size * lead;
  };
  return Math.max(h(a), b && b !== a ? h(b) : 0);
}

/** 文本在指定字号下的实际宽度（不超过可用宽度） */
export function tightWidth(spec: FitSpec, size: number): number {
  return Math.ceil(Math.min(spec.w, advanceAt(spec, size)));
}

/** 按 <T> 实际会用到的字号量出的占位宽度。让「单位」紧贴在数字后面，而不是贴着文本框右边 */
export function fitTight(spec: FitSpec, min: number): number {
  return tightWidth(spec, fitSize({ ...spec, min }).size);
}

/** 小标题：等宽字；高光态强调色，锐评态锐评色 */
export function Kicker({ c, i = 0, w, max = 15, style }: {
  c: LContext; i?: number; w?: number; max?: number; style?: CSSProperties;
}) {
  return (
    <T
      a={c.hl.kicker}
      b={c.rs.kicker}
      family="mono"
      weight={600}
      w={w ?? c.g.cw}
      max={c.u(max)}
      min={c.u(10)}
      lines={2}
      tracking={0.04}
      color="var(--accent-text)"
      colorB="var(--hot-text)"
      i={i}
      style={style}
    />
  );
}

/** 双面标签胶囊：两套标签各占一层，叠放在同一个格子里；data-face 标明属于哪一面，供 Design Linter 分面检查 */
export function TagRow({ c, size = 13, gap, i = 0, style }: {
  c: LContext; size?: number; gap?: number; i?: number; style?: CSSProperties;
}) {
  const tagsA = c.hl.tags.filter(Boolean);
  const tagsB = c.rs.tags.filter(Boolean);
  if (!tagsA.length && !tagsB.length) return null;
  const row = (tags: string[], cls: string, face: 'highlight' | 'roast') => (
    <div
      key={face}
      className={cls}
      data-face={face}
      style={{ gridArea: '1 / 1', display: 'flex', flexWrap: 'wrap', gap: c.u(gap ?? 8), alignItems: 'center' }}
    >
      {tags.map((t, j) => (
        <span
          key={j}
          data-fit
          data-box="text"
          data-tone
          style={{
            display: 'inline-flex', alignItems: 'center', height: c.u(size * 2.3), padding: `0 ${c.u(12)}px`,
            border: `2px solid var(--ink)`, borderRadius: c.u(size * 2.3), boxSizing: 'border-box', flex: 'none',
            fontFamily: 'var(--f-mono)', fontWeight: 600, fontSize: c.u(size), lineHeight: 1, letterSpacing: '0.02em',
            whiteSpace: 'nowrap', overflow: 'hidden', color: 'var(--body)',
          }}
        >
          {t}
        </span>
      ))}
    </div>
  );
  return (
    <div className="duo" style={{ display: 'grid', '--d': `${i * 24}ms` } as CSSProperties}>
      {tagsA.length > 0 && row(tagsA, 'duo-a', 'highlight')}
      {tagsB.length > 0 && tagsB.join() !== tagsA.join() && row(tagsB, 'duo-b', 'roast')}
    </div>
  );
}
