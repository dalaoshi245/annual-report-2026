/**
 * 高清渲染管线。
 * 海报在屏幕外的导出舞台上按 1:1 渲染（静态单层、无过渡动画），
 * 等 Design Linter 收敛后交给 html-to-image，以 2 倍栅格化输出：
 *   3:4  → 1440×1920     9:16 → 1080×1920
 */
import { createRoot, type Root } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { toJpeg, toPng } from 'html-to-image';
import { RATIOS, type Mode, type Poster, type Ratio, type Series } from '../../shared/types';
import { PosterView } from '../engine/PosterView';
import type { PosterCtx } from '../engine/frame';
import { PALETTE } from '../engine/palettes';
import { prepareFonts } from '../engine/fonts';
import type { LinterResult } from '../engine/linter';

export interface RenderArgs {
  poster: Poster;
  allSeries: Series[];
  mode: Mode;
  ratio: Ratio;
  ctx: PosterCtx;
  format: 'png' | 'jpeg';
  /** 栅格化倍率，默认 2 */
  pixelRatio?: number;
}

export interface RenderResult {
  dataUrl: string;
  width: number;
  height: number;
  lint: LinterResult;
}

let stageEl: HTMLDivElement | null = null;
let stageRoot: Root | null = null;

function getStage() {
  if (!stageEl) {
    stageEl = document.createElement('div');
    stageEl.setAttribute('aria-hidden', 'true');
    stageEl.style.cssText = 'position:fixed;left:-12000px;top:0;width:1200px;height:1200px;overflow:hidden;pointer-events:none;';
    document.body.appendChild(stageEl);
    stageRoot = createRoot(stageEl);
  }
  return { el: stageEl, root: stageRoot! };
}

async function doRender({ poster, allSeries, mode, ratio, ctx, format, pixelRatio = 2 }: RenderArgs): Promise<RenderResult> {
  await prepareFonts();
  const { el, root } = getStage();
  const { w, h, outW, outH } = RATIOS[ratio];
  const pal = PALETTE[poster.palette] ?? PALETTE.paper;
  let lint: LinterResult | null = null;

  await new Promise<void>((resolve, reject) => {
    let done = false;
    const finish = (err?: Error) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => finish(new Error('海报渲染超时，请重试')), 12000);
    try {
      flushSync(() => {
        root.render(
          <PosterView
            poster={poster}
            allSeries={allSeries}
            mode={mode}
            ratio={ratio}
            ctx={ctx}
            staticMode
            onReady={(res) => {
              lint = res;
              finish();
            }}
          />,
        );
      });
    } catch (e) {
      finish(e instanceof Error ? e : new Error('海报渲染失败'));
    }
  });

  const node = el.firstElementChild as HTMLElement | null;
  if (!node) throw new Error('海报渲染失败');
  const options = {
    pixelRatio,
    width: w,
    height: h,
    canvasWidth: w,
    canvasHeight: h,
    style: { transform: 'none' },
    skipAutoScale: false,
  };
  try {
    const dataUrl =
      format === 'jpeg'
        ? await toJpeg(node, { ...options, quality: 0.94, backgroundColor: pal.bg })
        : await toPng(node, options);
    return { dataUrl, width: outW * (pixelRatio / 2), height: outH * (pixelRatio / 2), lint: lint ?? { ok: false, issues: [], at: 0 } };
  } finally {
    root.render(null);
  }
}

// 导出舞台是共享的，同一时间只渲染一张海报
let queue: Promise<unknown> = Promise.resolve();

export function renderPoster(args: RenderArgs): Promise<RenderResult> {
  const task = queue.then(() => doRender(args), () => doRender(args));
  queue = task.catch(() => {});
  return task;
}
