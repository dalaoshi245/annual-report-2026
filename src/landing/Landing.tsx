/**
 * 杂志封面级首页：瑞士画报式的留白与巨型排版 + 一组动态层叠的真实海报样张。
 * 支持点击选图、全屏拖拽投递、剪贴板直接粘贴。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Mode, Poster } from '../../shared/types';
import { buildSampleReport } from '../../shared/sample';
import { api, type HealthInfo } from '../lib/api';
import { isImageFile } from '../lib/image';
import { Scaled } from '../components/Scaled';
import { PosterView } from '../engine/PosterView';
import { BoltGlyph, Icon, ModeSwitch, StarGlyph } from '../components/ui';

const PLATFORMS = ['网易云音乐', 'Apple Music', '小宇宙', '高德地图', '航旅纵横', '12306', '支付宝', '微信账单', '美团外卖', 'GitHub', 'ZCode', 'Cursor', 'VS Code', '哔哩哔哩', 'Steam', '屏幕使用时间', '微信读书', '豆瓣', 'Keep', 'Apple Health', 'Garmin'];

/** 把提示里的环境变量名排成代码样式 */
function KeyNotice({ text }: { text: string }) {
  const [before, after] = text.split('ZHIPU_API_KEY');
  return (
    <>
      {before}
      {after !== undefined && (
        <>
          <code>ZHIPU_API_KEY</code>
          {after}
        </>
      )}
    </>
  );
}

export interface LandingProps {
  onUpload: () => void;
  onFiles: (files: File[]) => void;
  onSample: () => void;
  onResume?: () => void;
}

export function Landing({ onUpload, onFiles, onSample, onResume }: LandingProps) {
  // 预演开关：进入页面后每 4.8 秒自动切换一次，用户一旦手动操作就交还控制权
  const [mode, setMode] = useState<Mode>('highlight');
  const [auto, setAuto] = useState(true);
  const [dragging, setDragging] = useState(false);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const dragDepth = useRef(0);

  const sample = useMemo(() => buildSampleReport(), []);
  const picks = useMemo(() => [sample.posters[5], sample.posters[2], sample.posters[3]].filter(Boolean) as Poster[], [sample]);

  useEffect(() => {
    api.health().then(setHealth).catch(() => {});
  }, []);

  useEffect(() => {
    if (!auto) return;
    const t = window.setInterval(() => setMode((m) => (m === 'highlight' ? 'roast' : 'highlight')), 4800);
    return () => window.clearInterval(t);
  }, [auto]);

  // 全屏拖拽投递
  useEffect(() => {
    const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    };
    const onOver = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []).filter(isImageFile);
      if (files.length) onFiles(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [onFiles]);

  // 剪贴板直接粘贴
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = Array.from(e.clipboardData?.items ?? [])
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter((f): f is File => !!f && isImageFile(f));
      if (files.length) {
        e.preventDefault();
        onFiles(files);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [onFiles]);

  const manual = useCallback((m: Mode) => {
    setAuto(false);
    setMode(m);
  }, []);

  // 服务端的三种状态：正常 → 没有提示；离线演示（没有 Key 或 ANALYZE_MOCK=1）→ 上传分析返回内置示例；未配置且未开兜底 → 不能分析
  const notice = !health
    ? null
    : health.mock
      ? health.configured
        ? '当前是离线演示模式：上传分析不会读取你的截图，直接返回内置示例数据。'
        : '还没配置 API Key：上传分析会以离线演示返回内置示例（不读取你的截图），站长在服务端设置 ZHIPU_API_KEY 后即可启用。'
      : !health.configured
        ? '这台服务还没有配置智谱 API Key：示例可以直接体验，上传分析需要站长在服务端设置 ZHIPU_API_KEY。'
        : null;

  return (
    <div className="landing">
      <header className="landing-top">
        <div className="wordmark">
          <span className="mono">ANNUAL REPORT</span>
          <strong>2026 · 双面画册</strong>
        </div>
        <div className="landing-preview">
          <span className="mono landing-preview-label">试玩切换预演</span>
          <ModeSwitch mode={mode} onChange={manual} />
        </div>
      </header>

      <main className="landing-main">
        <div className="landing-copy">
          <span className="eyebrow mono">个人年度总结 · 由智谱 GLM-5.4 驱动</span>
          <h1 className="landing-title">
            这一年，
            <br />
            完整的我。
          </h1>
          <p className="landing-sub">
            每个 App 都记录了你的一部分。
            <br />
            把碎片交给 AI，一面排成高光大片，一面听句人间真话。
          </p>

          <div className="landing-cta">
            <button type="button" className="btn btn-primary btn-xl" onClick={onUpload}>
              {Icon.upload}
              上传我的年度记忆
            </button>
            <button type="button" className="linkish" onClick={onSample}>
              先看一个示例（科技博主 2026 双面样本）
              {Icon.right}
            </button>
            {onResume && (
              <button type="button" className="linkish" onClick={onResume}>
                继续编辑上一次的画册
                {Icon.right}
              </button>
            )}
          </div>

          {notice ? (
            // 配置异常时，这一行换成醒目的提示（不额外占高度，保证首屏完整）
            <p className="landing-warn landing-hint" role="status">
              {Icon.alert}
              {/* 文字必须包在同一个容器里：提示框是 flex 布局，散着的文字会被 <code> 切成几段、各自断行 */}
              <span>
                <KeyNotice text={notice} />
              </span>
            </p>
          ) : (
            <p className="landing-hint mono">
              截图、照片、账单都可以 · 拖进来或直接 Ctrl / Cmd + V 粘贴 · 1—20 张 · 发送前在浏览器本地压缩
            </p>
          )}
        </div>

        <div className="landing-stack" aria-label="海报样张">
          {picks.map((poster, i) => (
            <div className={`stack-card stack-card-${i}`} key={poster.id}>
              <Scaled w={720} h={960}>
                <PosterView
                  poster={poster}
                  allSeries={sample.series}
                  mode={mode}
                  ratio="3:4"
                  ctx={{ index: sample.posters.indexOf(poster) + 1, total: sample.posters.length, owner: sample.owner, grounded: sample.audit.grounded[poster.id] ?? 0 }}
                />
              </Scaled>
            </div>
          ))}
          <span className="stack-caption mono" data-mode={mode}>
            {mode === 'highlight' ? <StarGlyph size={12} /> : <BoltGlyph size={13} />}
            {mode === 'highlight' ? '高光大片 · 体面，适合直接发' : 'AI 锐评 · 扎心，但有据可查'}
          </span>
        </div>
      </main>

      <footer className="landing-foot">
        <div className="ticker" aria-hidden="true">
          <div className="ticker-track">
            {[...PLATFORMS, ...PLATFORMS].map((p, i) => (
              <span key={i}>{p}</span>
            ))}
          </div>
        </div>
        <p className="landing-cap mono">
          示例：用一组内置样本生成 · 海报由 HTML / CSS / SVG 程序化排版，文字真实可编辑
        </p>
      </footer>

      {dragging && (
        <div className="drop-overlay" role="alert">
          <div className="drop-box">
            {Icon.image}
            <strong>松手，把这一年的碎片都扔进来</strong>
            <span className="mono">JPG / PNG / WEBP · 最多 20 张 · 自动压缩后发送</span>
          </div>
        </div>
      )}
    </div>
  );
}
