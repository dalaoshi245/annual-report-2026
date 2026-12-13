/**
 * 导出中心：单张 PNG / JPG、全部导出 ZIP、年度长图、年度综合分享卡。
 * 所有导出都走 lib/render.ts 的 2 倍栅格化管线（1440×1920 或 1080×1920）。
 */
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import JSZip from 'jszip';
import { RATIOS, type Poster } from '../../shared/types';
import { renderPoster } from '../lib/render';
import { canvasToBlob, dataUrlToBlob, isIOS, loadImageElement, safeName, saveBlob } from '../lib/download';
import { pad2 } from '../engine/frame';
import { useStudio, type StudioState } from '../state/studio';
import { Toast } from '../components/ui';

export interface ExportProgress {
  label: string;
  done: number;
  total: number;
}

interface Notice {
  tone: 'ok' | 'error';
  message: string;
  detail?: string;
}

interface ExporterApi {
  busy: boolean;
  exportOne: (poster: Poster, index: number, format: 'png' | 'jpeg') => Promise<void>;
  exportZip: () => Promise<void>;
  exportLong: () => Promise<void>;
  exportShare: () => Promise<void>;
}

interface Outcome {
  warn?: number;
  ok?: string;
}

const Ctx = createContext<ExporterApi | null>(null);

export function useExporter(): ExporterApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useExporter 必须在 ExportHost 内使用');
  return v;
}

function fileNames(st: StudioState, poster?: Poster, index = 0) {
  const modeName = st.prefs.mode === 'highlight' ? '高光' : '锐评';
  const base = `${st.report.year}年度画册`;
  const page = poster ? `_${pad2(index + 1)}_${safeName(poster.layout)}` : '';
  return {
    modeName,
    single: (ext: string) => `${base}_${modeName}${page}.${ext}`,
    zip: `${base}_${modeName}_全部海报.zip`,
    long: `${base}_${modeName}_年度长图.jpg`,
    share: `${base}_${modeName}_年度分享卡.png`,
  };
}

export function ExportHost({ children }: { children: ReactNode }) {
  const s = useStudio();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const lock = useRef(false);
  // 导出是异步的，全程读取最新状态
  const stateRef = useRef(s);
  stateRef.current = s;

  const render = useCallback(
    async (poster: Poster, index: number, total: number, format: 'png' | 'jpeg', pixelRatio = 2) => {
      const st = stateRef.current;
      return renderPoster({
        poster,
        allSeries: st.report.series,
        mode: st.prefs.mode,
        ratio: st.prefs.ratio,
        format,
        pixelRatio,
        ctx: {
          index: index + 1,
          total,
          owner: st.report.owner,
          grounded: st.report.audit.grounded[poster.id] ?? poster.factIds.length,
        },
      });
    },
    [],
  );

  const run = async (label: string, total: number, fn: (step: (done: number, label?: string) => void) => Promise<Outcome | void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const res = await fn((done, l) => setProgress({ label: l ?? label, done, total }));
      if (res?.warn) {
        setNotice({
          tone: 'error',
          message: `已导出，但有 ${res.warn} 张海报存在排版告警`,
          detail: '画布里标红的「需检查」卡片可换一版或编辑文案，处理后再导出。',
        });
      } else {
        setNotice({ tone: 'ok', message: res?.ok ?? '已导出' });
      }
    } catch (e) {
      setNotice({ tone: 'error', message: '导出失败', detail: e instanceof Error ? e.message : '未知错误，请重试' });
    } finally {
      lock.current = false;
      setBusy(false);
      setProgress(null);
    }
  };

  const api = useMemo<ExporterApi>(() => {
    const list = () => stateRef.current.visible;

    const exportOne = async (poster: Poster, index: number, format: 'png' | 'jpeg') => {
      const ext = format === 'png' ? 'png' : 'jpg';
      await run('正在渲染海报', 1, async (step) => {
        step(0);
        const r = await render(poster, index, list().length, format);
        step(1);
        saveBlob(dataUrlToBlob(r.dataUrl), fileNames(stateRef.current, poster, index).single(ext));
        return { ok: `第 ${pad2(index + 1)} 张已导出（${ext.toUpperCase()} · ${r.width}×${r.height}）` };
      });
    };

    const exportZip = async () => {
      const posters = list();
      await run('正在渲染海报', posters.length, async (step) => {
        const st = stateRef.current;
        const names = fileNames(st);
        const zip = new JSZip();
        let warn = 0;
        for (let i = 0; i < posters.length; i++) {
          step(i);
          const r = await render(posters[i], i, posters.length, 'png');
          if (!r.lint.ok) warn++;
          zip.file(fileNames(st, posters[i], i).single('png'), r.dataUrl.split(',')[1] ?? '', { base64: true });
        }
        // 附一份数据与文案备份，方便二次创作
        zip.file(
          '数据与文案备份.json',
          JSON.stringify(
            {
              title: `${st.report.year}年度画册（${names.modeName}）`,
              owner: st.report.owner,
              theme: st.report.theme,
              facts: st.report.facts.map(({ id, platform, label, value, unit }) => ({ id, platform, label, value, unit })),
              posters: posters.map((p, i) => ({
                page: i + 1, layout: p.layout, palette: p.palette, source: p.source,
                stat: p.stat, items: p.items, highlight: p.hl, roast: p.rs,
              })),
            },
            null,
            2,
          ),
        );
        step(posters.length, '正在打包 ZIP');
        const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
        saveBlob(blob, names.zip);
        return warn ? { warn } : { ok: `已导出 ${posters.length} 张海报（ZIP）` };
      });
    };

    const exportLong = async () => {
      const posters = list();
      // iOS 单张画布有约 1677 万像素上限，超过会得到空白图：苹果移动端降到 1 倍栅格
      const pixelRatio = isIOS() ? 1 : 2;
      const { outW, outH } = RATIOS[stateRef.current.prefs.ratio];
      const W = (outW * pixelRatio) / 2;
      const H = (outH * pixelRatio) / 2;
      await run('正在渲染海报', posters.length + 1, async (step) => {
        if (H * posters.length > 32000) throw new Error('海报张数太多，无法拼成一张长图');
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H * posters.length;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('当前浏览器不支持画布导出');
        let warn = 0;
        for (let i = 0; i < posters.length; i++) {
          step(i);
          const r = await render(posters[i], i, posters.length, 'png', pixelRatio);
          if (!r.lint.ok) warn++;
          const img = await loadImageElement(r.dataUrl);
          ctx.drawImage(img, 0, i * H, W, H);
        }
        step(posters.length, '正在拼接长图');
        const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
        saveBlob(blob, fileNames(stateRef.current).long);
        return warn ? { warn } : { ok: `年度长图已生成（${W}×${H * posters.length}）` };
      });
    };

    const exportShare = async () => {
      const posters = list();
      const idx = Math.max(0, posters.findIndex((p) => p.role === 'share'));
      const share = posters[idx];
      if (!share) return;
      await run('正在渲染分享卡', 1, async (step) => {
        step(0);
        const r = await render(share, idx, posters.length, 'png');
        step(1);
        saveBlob(dataUrlToBlob(r.dataUrl), fileNames(stateRef.current).share);
        return r.lint.ok ? { ok: '年度分享卡已导出' } : { warn: 1 };
      });
    };

    return { busy: false, exportOne, exportZip, exportLong, exportShare };
  }, [render]);

  return (
    <Ctx.Provider value={{ ...api, busy }}>
      {children}
      {progress && busy && (
        <Toast
          message={progress.label}
          detail={
            <span className="toast-progress">
              <span className="toast-bar"><span style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }} /></span>
              <span className="mono">{progress.done} / {progress.total}</span>
            </span>
          }
        />
      )}
      {notice && <Toast tone={notice.tone} message={notice.message} detail={notice.detail} onDismiss={() => setNotice(null)} />}
    </Ctx.Provider>
  );
}
