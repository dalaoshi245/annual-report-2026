/**
 * 应用入口：首页 → 上传 → 解析舞台 → 工作台，四个阶段用一个状态机串联（单页，无路由库）。
 */
import { useCallback, useEffect, useState } from 'react';
import type { Report } from '../shared/types';
import { buildSampleReport } from '../shared/sample';
import { StudioProvider, createState, initialPrefs, useStudio, type Prefs } from './state/studio';
import { Studio } from './studio/Studio';
import { Landing } from './landing/Landing';
import { UploadSheet } from './landing/UploadSheet';
import { AnalyzeStage, type AnalysisRun } from './landing/AnalyzeStage';
import { runAnalysis, type JobProgress } from './lib/api';
import type { PreparedImage } from './lib/image';
import { clearSession, loadSession, saveSession } from './lib/session';
import { prepareFonts } from './engine/fonts';
import { Spinner } from './components/ui';

type Stage =
  | { name: 'landing' }
  | { name: 'analyzing'; run: AnalysisRun; images: PreparedImage[] }
  | { name: 'studio'; report: Report; sample: boolean; prefs?: Prefs; key: number };

function useFontsReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    prepareFonts(() => setReady(true)).then(() => setReady(true));
  }, []);
  return ready;
}

/** 工作台内：状态一变就写会话缓存（内置示例不缓存） */
function Persistor({ enabled }: { enabled: boolean }) {
  const s = useStudio();
  useEffect(() => {
    if (!enabled) return;
    const t = window.setTimeout(() => saveSession(s.report, s.prefs), 400);
    return () => window.clearTimeout(t);
  }, [enabled, s.report, s.prefs]);
  return null;
}

function initialStage(): Stage {
  const params = new URLSearchParams(window.location.search);
  if (params.get('sample') === '1' || params.get('demo') === '1') {
    return { name: 'studio', report: buildSampleReport(), sample: true, key: 0 };
  }
  return { name: 'landing' };
}

export function App() {
  const [stage, setStage] = useState<Stage>(initialStage);
  const [sheet, setSheet] = useState<{ open: boolean; files: File[] | null }>({ open: false, files: null });
  const fontsReady = useFontsReady();

  useEffect(() => {
    document.title =
      stage.name === 'studio'
        ? stage.sample
          ? '示例演示 · 2026 双面画册'
          : '2026 双面画册 · 编辑工作台'
        : '这一年，完整的我。· 个人年度总结 2026 双面画册';
    document.body.dataset.stage = stage.name;
  }, [stage]);

  const openSample = useCallback(() => {
    clearSession();
    setSheet({ open: false, files: null });
    setStage({ name: 'studio', report: buildSampleReport(), sample: true, key: Date.now() });
  }, []);

  const goHome = useCallback(() => setStage({ name: 'landing' }), []);

  const startAnalysis = useCallback((images: PreparedImage[], note: string, owner: string) => {
    // 分析在事件处理函数里发起（而不是在 effect 里），保证只提交一次
    const ac = new AbortController();
    let last: JobProgress | null = null;
    const listeners = new Set<(j: JobProgress) => void>();
    const promise = runAnalysis({
      images,
      note,
      owner,
      signal: ac.signal,
      onProgress: (j) => {
        last = j;
        listeners.forEach((l) => l(j));
      },
    });
    promise.catch(() => {}); // 失败由解析舞台统一展示
    setStage({
      name: 'analyzing',
      images,
      run: {
        promise,
        cancel: () => ac.abort(),
        subscribe: (fn) => {
          listeners.add(fn);
          if (last) fn(last);
          return () => {
            listeners.delete(fn);
          };
        },
      },
    });
  }, []);

  const onAnalyzed = useCallback((_report: Report) => {
    if (_report.posters.length < 1) {
      setStage({ name: 'landing' });
      return;
    }
    setStage({ name: 'studio', report: _report, sample: !!_report.meta.mock, prefs: initialPrefs(), key: Date.now() });
  }, []);

  if (!fontsReady) {
    return (
      <div className="boot" aria-label="正在装载字体">
        <span className="mono">2026 · 双面画册</span>
        <Spinner size={18} />
      </div>
    );
  }

  if (stage.name === 'studio') {
    const initial = createState(stage.report, stage.sample, stage.prefs);
    return (
      <StudioProvider key={stage.key} initial={initial}>
        <Persistor enabled={!stage.sample} />
        <Studio
          onHome={goHome}
          onUpload={() => {
            setSheet({ open: true, files: null });
            setStage({ name: 'landing' });
          }}
        />
      </StudioProvider>
    );
  }

  if (stage.name === 'analyzing') {
    return (
      <AnalyzeStage
        images={stage.images}
        run={stage.run}
        onCancel={() => setStage({ name: 'landing' })}
        onDone={onAnalyzed}
        onSample={openSample}
      />
    );
  }

  const saved = loadSession();
  return (
    <>
      <Landing
        onUpload={() => setSheet({ open: true, files: null })}
        onFiles={(files) => setSheet({ open: true, files })}
        onSample={openSample}
        onResume={saved ? () => setStage({ name: 'studio', report: saved.report, sample: false, prefs: saved.prefs, key: Date.now() }) : undefined}
      />
      <UploadSheet
        open={sheet.open}
        pendingFiles={sheet.files}
        onClose={() => setSheet({ open: false, files: null })}
        onFilesConsumed={() => setSheet((s) => ({ ...s, files: null }))}
        onStart={startAnalysis}
        onSample={openSample}
      />
    </>
  );
}
