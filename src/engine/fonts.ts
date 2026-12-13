/**
 * 字体栈。
 * 拉丁字符使用随仓库内嵌的 OFL 字体（Inter / Archivo Black / Anton / IBM Plex Mono），
 * 中文使用系统字体（苹方 / 微软雅黑 / 思源黑体），封面字使用系统宋体黑体级字重。
 * 画布量度（fit.ts）与 DOM 排版共用同一份字体栈，保证量出来的宽度就是排出来的宽度。
 */

export type Family = 'sans' | 'display' | 'condensed' | 'mono' | 'song';

export const FAMILIES: Record<Family, string> = {
  sans: '"Inter Variable", "Inter", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", "Source Han Sans SC", sans-serif',
  display: '"Archivo Black", "Inter", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
  condensed: '"Anton", "Archivo Black", "Helvetica Neue", "PingFang SC", "Microsoft YaHei", sans-serif',
  mono: '"IBM Plex Mono", "SFMono-Regular", Menlo, Consolas, "PingFang SC", "Microsoft YaHei", monospace',
  song: '"Songti SC", "Source Han Serif SC", "Noto Serif CJK SC", "Noto Serif SC", "SimSun", serif',
};

/** 默认行高（倍）。中文要留够上下余量，保证 overflow 裁切永远不会切到笔画 */
export const LEADING: Record<Family, number> = {
  sans: 1.3,
  display: 1,
  condensed: 1.08,
  mono: 1.45,
  song: 1.3,
};

/** Archivo Black 与 Anton 只有 400 字重；请求更粗字重会触发浏览器伪加粗，量度与排版就会对不上 */
export const familyWeight = (family: Family, weight: number) =>
  family === 'display' || family === 'condensed' ? 400 : weight;

const FACES = [
  '400 100px "Archivo Black"',
  '400 100px "Anton"',
  '100 100px "Inter Variable"',
  '900 100px "Inter Variable"',
  '400 100px "IBM Plex Mono"',
  '600 100px "IBM Plex Mono"',
];

let readyPromise: Promise<void> | null = null;
let clearHook: (() => void) | null = null;

/** 预加载全部内嵌字体。海报必须在字体就位后再量度排版，否则会缓存到回退字体的错误宽度。 */
export function prepareFonts(onReady?: () => void): Promise<void> {
  clearHook = onReady ?? clearHook;
  if (!readyPromise) {
    readyPromise = (async () => {
      if (typeof document !== 'undefined' && 'fonts' in document) {
        try {
          await Promise.all(FACES.map((face) => document.fonts.load(face)));
          await document.fonts.ready;
        } catch {
          // 字体加载失败时继续使用系统字体
        }
      }
      clearHook?.();
    })();
  }
  return readyPromise;
}
