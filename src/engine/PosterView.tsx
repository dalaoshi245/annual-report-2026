/**
 * 海报外框：页眉编号、页脚数据来源角标、锐评审计章，
 * 以及挂载后的 Design Linter 与自动缩字闭环。
 */
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { CATEGORY_LABEL, ROLE_LABEL } from '../../shared/constants';
import { RATIOS, type Mode, type Poster, type Ratio, type Series } from '../../shared/types';
import { PALETTE, type Palette } from './palettes';
import { geometry, hasCjk, pad2, type Geo, type LContext, type PosterCtx } from './frame';
import { ScaleCtx } from './context';
import { runLinter, setLinter, type LinterResult } from './linter';
import { BoltGlyph, StarGlyph, T } from './prims';
import { LAYOUTS } from './layouts';

export interface PosterViewProps {
  poster: Poster;
  /** 报告里的全部序列（需引用稳定），组件内部按 poster.seriesIds 取用 */
  allSeries?: Series[];
  mode: Mode;
  ratio: Ratio;
  ctx: PosterCtx;
  /** 导出用：只渲染当前模式、关闭全部过渡与动画 */
  staticMode?: boolean;
  /** Design Linter 收敛后回调 */
  onReady?: (result: LinterResult) => void;
}

/** 自动缩字最多下调的档数（每档 −5%） */
const MAX_PRESS = 8;

const sectionOf = (poster: Poster) =>
  poster.role === 'slice' ? CATEGORY_LABEL[poster.category] : ROLE_LABEL[poster.role];

const cssVars = (pal: Palette, g: Geo, w: number) =>
  ({
    '--p': `${g.p}px`,
    '--foot-top': `${g.footTop}px`,
    '--k': w / 720,
    '--heat-0': pal.heat[0],
    '--heat-1': pal.heat[1],
    '--heat-2': pal.heat[2],
    '--heat-3': pal.heat[3],
    '--heat-4': pal.heat[4],
    '--bg': pal.bg,
    '--ink': pal.ink,
    '--body': pal.body,
    '--chrome': pal.chrome,
    '--muted': pal.muted,
    '--accent': pal.accent,
    '--accent-text': pal.accentText,
    '--hot': pal.hot,
    '--hot-text': pal.hotText,
    '--accent-ink': pal.accentInk,
    '--hot-ink': pal.hotInk,
    '--sun': pal.sun,
    '--block': pal.block,
    '--on-block': pal.onBlock,
    '--on-block-muted': pal.onBlockMuted,
    '--on-block-accent': pal.onBlockAccent,
    '--on-accent': pal.onAccent,
    '--on-hot': pal.onHot,
    '--on-sun': pal.onSun,
    '--line': pal.line,
    '--dim': pal.dim,
    '--soft': pal.soft,
  }) as CSSProperties;

export function PosterView({ poster, allSeries = [], mode, ratio, ctx, staticMode, onReady }: PosterViewProps) {
  const [press, setPress] = useState(0);
  const scale = useContext(ScaleCtx);
  const rootRef = useRef<HTMLDivElement>(null);
  const resultRef = useRef<LinterResult | null>(null);

  const { w, h } = RATIOS[ratio];
  const pal = PALETTE[poster.palette] ?? PALETTE.paper;
  const g = useMemo(() => geometry(w, h), [w, h]);
  const Layout = LAYOUTS[poster.layout] ?? LAYOUTS['klein-minimal'];
  const seriesKey = poster.seriesIds.join('|');
  const series = useMemo(
    () => seriesKey.split('|').map((id) => allSeries.find((s) => s.id === id)).filter((s): s is Series => !!s),
    [seriesKey, allSeries],
  );
  const k = (w / 720) * (1 - 0.05 * press);
  const lctx = useMemo<LContext>(
    () => ({ poster, series, pal, g, u: (x: number) => Math.round(x * k * 2) / 2, hl: poster.hl, rs: poster.rs }),
    // seriesKey 已完整代表 series 的内容
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [poster, seriesKey, allSeries, g, k],
  );

  // Design Linter：可自动修复的问题（溢出 / 越界 / 重叠）逐级缩字后复查
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const res = runLinter(root, w, h);
    resultRef.current = res;
    setLinter(poster.id, res);
    if (res.issues.some((i) => i.auto) && press < MAX_PRESS) setPress((p) => p + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poster, seriesKey, w, h, press, scale]);

  useEffect(() => {
    if (!onReady) return;
    const r = resultRef.current;
    if (r && (!r.issues.some((i) => i.auto) || press >= MAX_PRESS)) onReady(r);
  });

  const owner = ctx.owner.slice(0, 24);
  const u = lctx.u;
  const tagW = u(198);
  const section = sectionOf(poster);
  const single = staticMode ? { mode } : {};

  return (
    <div
      ref={rootRef}
      className={`pv mode-${mode}${staticMode ? ' is-static' : ''}${g.narrow ? ' is-narrow' : ''}`}
      data-poster={poster.id}
      data-layout={poster.layout}
      style={{ width: w, height: h, backgroundColor: pal.bg, color: pal.body, ...cssVars(pal, g, w) }}
    >
      <div className="pv-topline" />
      <div className="pv-head">
        <span className="pv-meta" data-tone data-box="chrome">
          {hasCjk(owner) ? `${owner} · 2026` : `${owner.toUpperCase()} — 2026`}
        </span>
        <span className="pv-meta pv-no" data-tone data-box="chrome">
          {pad2(ctx.index)} / {pad2(ctx.total)}
        </span>
      </div>

      <Layout c={lctx} />

      <div className="stamp" data-box="solid" data-face="roast" aria-hidden="true">
        <BoltGlyph size={u(17)} />
        <span className="stamp-t" data-tone>AI 锐评</span>
        <span className="stamp-s" data-tone>已核对 {ctx.grounded} 项</span>
      </div>

      <div className="pv-foot">
        <T
          a={`来源 · ${poster.source}`}
          family="mono"
          weight={500}
          w={g.cw - tagW - u(16)}
          max={u(13)}
          min={u(8)}
          color="var(--muted)"
          {...single}
        />
        <div className="pv-tag" data-box="chrome" style={{ width: tagW }}>
          <span className="tag-ico tag-hl"><StarGlyph size={u(11)} /></span>
          <span className="tag-ico tag-rs"><BoltGlyph size={u(12)} /></span>
          <T
            a={`高光 · ${section}`}
            b={`锐评 · 已核对 ${ctx.grounded} 项`}
            family="mono"
            weight={600}
            w={tagW - u(20)}
            max={u(13)}
            min={u(8)}
            color="var(--accent-text)"
            colorB="var(--hot-text)"
            {...single}
          />
        </div>
      </div>
    </div>
  );
}
