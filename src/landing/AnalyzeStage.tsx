/**
 * 解析舞台：等待模型时的高级印刷排字风进度。
 * 每个阶段都对应服务端流水线里真实的一步，进度与已识别平台来自轮询结果，不是假动画。
 */
import { useEffect, useRef, useState } from 'react';
import type { Report } from '../../shared/types';
import { ApiError, type JobProgress } from '../lib/api';
import type { PreparedImage } from '../lib/image';
import { prepareFonts } from '../engine/fonts';
import { Icon, Spinner } from '../components/ui';

export interface AnalysisRun {
  promise: Promise<Report>;
  cancel: () => void;
  subscribe: (fn: (job: JobProgress) => void) => () => void;
}

const STEPS: { key: JobProgress['stage']; text: string }[] = [
  { key: 'read', text: '正在读取截图中的数字与时间轴…' },
  { key: 'cross', text: '正在交叉比对跨平台隐藏暗线…' },
  { key: 'write', text: '正在撰写主编高光稿与 AI 锐评稿…' },
  { key: 'layout', text: '正在执行瑞士网格排版与防溢出检查…' },
];

const ERROR_TEXT: Record<string, { title: string; hint: string }> = {
  NO_API_KEY: {
    title: '这台服务还没有配置智谱 API Key',
    hint: '站长在服务端 .env 里设置 ZHIPU_API_KEY 并重启后即可使用上传分析；现在可以先看示例。',
  },
  AUTH: { title: 'API Key 无效或已过期', hint: '请站长检查服务端的 ZHIPU_API_KEY。' },
  MODEL: { title: '模型不可用', hint: '请站长在服务端 .env 里把 GLM_MODEL 设为一个可用的多模态模型。' },
  BUSY: { title: '服务器正忙', hint: '当前排队的分析较多，请等一两分钟再试。' },
  RATE: { title: '操作有点频繁', hint: '为了保护接口额度，同一网络每 10 分钟最多发起 4 次分析，请稍后再试。' },
  TIMEOUT: { title: '这次分析等得太久了', hint: '模型可能正忙，请稍后重试。' },
  UPSTREAM: { title: '模型服务暂时没有响应', hint: '请稍后重试；如果持续出现，请站长检查网络与接口额度。' },
  EMPTY: { title: '没能从这些截图里读出足够的年度数据', hint: '试试换成带年度总结、账单汇总或统计数字的截图。' },
};

export function AnalyzeStage({ images, run, onCancel, onDone, onSample }: {
  images: PreparedImage[];
  run: AnalysisRun;
  onCancel: () => void;
  onDone: (report: Report) => void;
  onSample: () => void;
}) {
  const [job, setJob] = useState<JobProgress | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [finishing, setFinishing] = useState(false);
  const doneRef = useRef(false);

  useEffect(() => run.subscribe(setJob), [run]);

  useEffect(() => {
    run.promise
      .then(async (report) => {
        if (doneRef.current) return;
        doneRef.current = true;
        setFinishing(true);
        await prepareFonts();
        onDone(report);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.code === 'CANCELLED') return;
        setError(e instanceof ApiError ? e : new ApiError('UNKNOWN', '分析失败，请重试'));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const seen = new Map((job?.seen ?? []).map((x) => [x.index, x]));
  const current = finishing ? 3 : job ? STEPS.findIndex((s) => s.key === job.stage) : 0;
  const percent = finishing ? 100 : Math.round((job?.progress ?? 0) * 100);
  const mock = !!job?.mock;

  if (error) {
    const text = ERROR_TEXT[error.code] ?? { title: '分析没能完成', hint: error.hint };
    return (
      <div className="stage">
        <div className="stage-error" role="alert">
          <span className="stage-error-ico">{Icon.alert}</span>
          <h2>{text.title}</h2>
          <p>{error.code === 'UNKNOWN' || !ERROR_TEXT[error.code] ? error.message : text.hint}</p>
          {ERROR_TEXT[error.code] && text.hint !== error.message && <p className="stage-error-raw mono">{error.message}</p>}
          <div className="stage-error-actions">
            <button type="button" className="btn" onClick={onCancel}>
              返回重新上传
            </button>
            <button type="button" className="btn btn-primary" onClick={onSample}>
              先看示例
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="stage">
      <header className="stage-top">
        <span className="mono stage-eyebrow">{mock ? '离线演示 · 生成流程预览' : '正在编排你的 2026 年度特刊'}</span>
        <button type="button" className="btn btn-sm" onClick={onCancel}>
          取消
        </button>
      </header>

      <div className="stage-progress" aria-hidden="true">
        <span style={{ width: `${percent}%` }} />
      </div>

      <div className="stage-main">
        <section className="stage-steps" aria-live="polite">
          <div className="stage-figure">
            <span key={current} className="stage-figure-n">{['01', '02', '03', '04'][Math.max(0, current)]}</span>
            <span className="stage-figure-p mono">{percent}%</span>
          </div>
          <ol>
            {STEPS.map((s, i) => {
              const state = i < current || finishing ? 'done' : i === current ? 'active' : 'pending';
              return (
                <li key={s.key} className={`is-${state}`}>
                  <span className="stage-step-n mono">{i < current || finishing ? Icon.check : `0${i + 1}`}</span>
                  <span className="stage-step-text">{s.text}</span>
                  <span className="stage-step-meta mono">
                    {state === 'active' && s.key === 'read' && job ? `${job.read.done} / ${job.read.total}` : state === 'active' ? '进行中' : ''}
                  </span>
                </li>
              );
            })}
          </ol>
          {mock && <p className="stage-mono mono">离线演示模式：没有调用模型，也没有读取你的截图；完成后返回内置示例数据</p>}
        </section>

        <section className="stage-film" aria-label="截图读取进度">
          {images.map((im, i) => {
            const got = seen.get(i + 1);
            return (
              <figure key={im.id} className={`film${got ? ' is-done' : job && i < job.read.done ? ' is-reading' : ''}`}>
                <img src={im.thumb} alt="" />
                {got ? (
                  <figcaption>
                    <span className="film-ok">{Icon.check}</span>
                    <span>{got.platform}</span>
                  </figcaption>
                ) : (
                  <figcaption className="mono">{job && i < job.read.done ? <Spinner size={12} /> : '等待'}</figcaption>
                )}
              </figure>
            );
          })}
        </section>
      </div>

      <p className="stage-foot mono">
        {mock
          ? '这台服务没有连接模型：下面的进度是模拟的，结果是一组内置示例，不是你上传截图的分析'
          : current <= 0
            ? `GLM-5.4 正在逐张读取 ${images.length} 张截图里的数字、时间与作品`
            : current === 1
              ? '在不同平台的数据之间寻找时间与行为上的呼应或反差'
              : current === 2
                ? '同一份数据，同时写成高光稿与锐评稿'
                : '两套文案已就位，正在做字号自适应与防溢出检查'}
      </p>
    </div>
  );
}
