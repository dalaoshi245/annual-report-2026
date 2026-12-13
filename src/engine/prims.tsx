/**
 * 版式原子组件。海报里所有文字都经过 <T>：自适应字号、双面双层、接受 Design Linter 检查。
 * <T> 本身不知道画幅与缩字系数——版式通过上下文里的 u() 把尺寸换算好再传进来。
 */
import { useId, useMemo, type CSSProperties, type ReactNode } from 'react';
import { FAMILIES, LEADING, familyWeight, type Family } from './fonts';
import { advanceAt, applyBreaks, fitSize } from './fit';
import type { Mode } from '../../shared/types';

export interface TProps {
  /** 高光文案 */
  a: string;
  /** 锐评文案；缺省或与 a 相同时单层渲染 */
  b?: string;
  family?: Family;
  weight?: number;
  /** 可用宽度（px） */
  w: number;
  max: number;
  min?: number;
  /** 最多行数，默认 1（不换行） */
  lines?: number;
  /** 强制不换行 */
  nowrap?: boolean;
  tracking?: number;
  leading?: number;
  color?: string;
  /** 锐评层文字颜色，缺省同 color */
  colorB?: string;
  /** 文字下方实际底色（压在 SVG 色块上时必须声明，供对比度校验使用） */
  bg?: string;
  /** 锐评态下的实际底色（底色随模式切换的色块上使用） */
  bgB?: string;
  align?: 'left' | 'center' | 'right';
  upper?: boolean;
  /** 交错动画序号 */
  i?: number;
  style?: CSSProperties;
  /** 传入 mode 时渲染为静态单层（导出用） */
  mode?: Mode;
  /** 纯装饰文字（可出血，不参与边界与重叠检查） */
  deco?: boolean;
  /** 实体色块（参与重叠检查） */
  solid?: boolean;
  /** 描边空心字：文字填充透明，由描边呈现 */
  outline?: string;
}

/** style 里的纵向内边距。海报内一律 border-box，外框写死的 height 必须把它加上，否则会吃掉一行字的高度 */
function padYOf(style?: CSSProperties): number {
  if (!style) return 0;
  const num = (v: number | string | undefined) => (typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) || 0 : 0);
  if (style.paddingTop !== undefined || style.paddingBottom !== undefined) return num(style.paddingTop) + num(style.paddingBottom);
  const all = style.padding;
  if (typeof all === 'number') return all * 2;
  if (typeof all === 'string') {
    const p = all.split(/\s+/).map((x) => parseFloat(x) || 0);
    return p.length === 1 ? p[0] * 2 : p.length === 2 ? p[0] * 2 : (p[0] ?? 0) + (p[2] ?? 0);
  }
  return 0;
}

export function T(props: TProps) {
  const {
    a, b, family = 'sans', weight = 500, w, max, min, lines = 1, tracking = 0, leading,
    color, colorB, bg, bgB, align = 'left', upper, nowrap = lines === 1, i = 0, style, mode, deco, solid, outline,
  } = props;

  const bb = b ?? a;
  const hasA = !!a;
  const hasB = !!bb && bb !== a;
  const fw = familyWeight(family, weight);
  const base = { family, weight: fw, w, max, min, lines, tracking };
  const ra = hasA ? fitSize({ ...base, text: a }) : null;
  const rb = hasB ? fitSize({ ...base, text: bb }) : null;
  // 量度时确定的每一行断点，渲染时原样写成换行（pre-wrap）
  const ta = ra?.br ? applyBreaks(a, ra.br) : a;
  const tb = rb?.br ? applyBreaks(bb, rb.br) : bb;
  const text = mode === 'roast' ? tb : ta;
  if (!(ra || rb) || (mode && !text)) return null;

  const lead = leading ?? LEADING[family];
  // 两面各自取最大可用字号：高光版字大而克制，锐评版更密更狠；外框取较高者，切换时版式不跳动。
  // 两层各自带自己的字号——外框上的 fontSize 只用于继承与静态导出
  const height = Math.max(ra ? ra.lines * ra.size * lead : 0, rb ? rb.lines * rb.size * lead : 0) + padYOf(style);
  const fontSize = (mode === 'roast' ? rb ?? ra : ra ?? rb)!.size;
  const css: CSSProperties = {
    width: w,
    height,
    fontSize,
    lineHeight: lead,
    fontFamily: FAMILIES[family],
    fontWeight: fw,
    letterSpacing: tracking ? `${tracking}em` : undefined,
    textTransform: upper ? 'uppercase' : undefined,
    whiteSpace: nowrap ? 'nowrap' : 'pre-wrap',
    textAlign: align,
    color: outline ? 'transparent' : color,
    WebkitTextStroke: outline,
    ...style,
  };
  const box = deco ? 'deco' : solid ? 'solid' : 'text';
  const marks = { 'data-fit': true, 'data-box': box, 'data-bg': bg, 'data-bg-b': bgB, 'data-outline': outline ? '1' : undefined };

  if (mode) {
    return (
      <div className="duo" {...marks} style={css}>
        <span>{text}</span>
      </div>
    );
  }
  return (
    <div className="duo" {...marks} style={{ ...css, '--d': `${i * 24}ms` } as CSSProperties}>
      {hasA && <span className={hasB ? 'duo-a' : undefined} style={hasB && ra ? { fontSize: ra.size } : undefined}>{ta}</span>}
      {hasB && (
        <span className="duo-b" style={{ fontSize: rb!.size, ...(colorB ? { color: colorB } : {}) }}>
          {tb}
        </span>
      )}
    </div>
  );
}

/** 胶囊标签。宽度由量度得出，紧贴文字 */
export function Chip({
  text, size, color, border, fill = 'transparent', pad, family = 'mono', weight = 600, style,
}: {
  text: string;
  size: number;
  color: string;
  border: string;
  fill?: string;
  pad?: number;
  family?: Family;
  weight?: number;
  style?: CSSProperties;
}) {
  if (!text) return null;
  const fw = familyWeight(family, weight);
  const p = pad ?? Math.round(size * 0.85);
  const width = Math.ceil(advanceAt({ text, family, weight: fw, w: 9999, max: size, tracking: 0.02 }, size)) + p * 2 + 4;
  const height = Math.ceil(size * 2.2);
  return (
    <span
      data-fit
      data-box="text"
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', boxSizing: 'border-box',
        width, height, padding: `0 ${p}px`, border: `2px solid ${border}`, borderRadius: height, background: fill,
        color, fontFamily: FAMILIES[family], fontSize: size, fontWeight: fw, letterSpacing: '0.02em', lineHeight: 1,
        whiteSpace: 'nowrap', overflow: 'hidden', flex: 'none', ...style,
      }}
    >
      {text}
    </span>
  );
}

/** 条形码装饰（纯几何，不含文字） */
export function Barcode({ w, h, color }: { w: number; h: number; color: string }) {
  const bars = useMemo(() => {
    let seed = 20261211;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const out: number[] = [];
    let x = 0;
    while (x < w) {
      const bw = 1 + rnd() * (h > 50 ? 4 : 3);
      const gap = 1 + rnd() * 2.4;
      out.push(x, bw);
      x += bw + gap;
    }
    return out;
  }, [w, h]);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      {bars.reduce<ReactNode[]>((acc, _x, idx) => {
        if (idx % 2) return acc;
        acc.push(<rect key={idx} x={bars[idx]} y={0} width={bars[idx + 1]} height={h * 0.82} fill={color} />);
        return acc;
      }, [])}
    </svg>
  );
}

const useUid = (prefix: string) => prefix + useId().replace(/[^a-zA-Z0-9]/g, '');

const PatternFill = ({ id, w, h, x, y, children }: {
  id: string; w: number; h: number; x: number; y: number; children: ReactNode;
}) => (
  <svg
    width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true"
    style={{ position: 'absolute', left: x, top: y, pointerEvents: 'none' }}
  >
    <defs>{children}</defs>
    <rect width={w} height={h} fill={`url(#${id})`} />
  </svg>
);

/** 波普半调圆点阵（默认 36px 网格）。SVG pattern 实现，不使用任何渐变 */
export function Halftone({ w, h, x = 0, y = 0, step = 36, dot = 2.4, color }: {
  w: number; h: number; x?: number; y?: number; step?: number; dot?: number; color: string;
}) {
  const id = useUid('ht');
  return (
    <PatternFill id={id} w={w} h={h} x={x} y={y}>
      <pattern id={id} width={step} height={step} patternUnits="userSpaceOnUse">
        <circle cx={step / 2} cy={step / 2} r={dot} fill={color} />
      </pattern>
    </PatternFill>
  );
}

/** 细网格线 */
export function GridLines({ w, h, x = 0, y = 0, step = 24, color }: {
  w: number; h: number; x?: number; y?: number; step?: number; color: string;
}) {
  const id = useUid('gl');
  return (
    <PatternFill id={id} w={w} h={h} x={x} y={y}>
      <pattern id={id} width={step} height={step} patternUnits="userSpaceOnUse">
        <path d={`M${step} 0H0V${step}`} fill="none" stroke={color} strokeWidth={1} />
      </pattern>
    </PatternFill>
  );
}

/** 四角星：高光模式标记 */
export function StarGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <path d="M12 0L14.7 9.3L24 12L14.7 14.7L12 24L9.3 14.7L0 12L9.3 9.3Z" fill="currentColor" />
    </svg>
  );
}

/** 闪电：锐评模式标记（用矢量图标而不是 emoji，保证各平台渲染一致） */
export function BoltGlyph({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
      <path d="M13.6 1L3 14.1h7.5L9.3 23L21 9.7h-7.8L13.6 1Z" fill="currentColor" />
    </svg>
  );
}
