/**
 * 应用层通用 UI：双面切换开关、双面文字、线性图标、提示条。
 * 图标全部是内联 SVG（不用 emoji），保证各平台渲染一致。
 */
import { useEffect, type ReactNode } from 'react';
import type { Mode } from '../../shared/types';

const I = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg
    width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
    fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"
    style={{ display: 'block', flex: 'none' }}
  >
    <path d={d} />
  </svg>
);

export const Icon = {
  back: <I d="M19 12H5M11 18l-6-6 6-6" />,
  expand: <I d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  data: <I d="M4 6h16M4 12h16M4 18h9" />,
  zip: <I d="M4 4h16v16H4zM4 9h16M10 4v5" />,
  long: <I d="M8 3h8v18H8zM10 7h4M10 11h4M10 15h4" />,
  share: <I d="M12 15V4M8 8l4-4 4 4M5 13v7h14v-7" />,
  close: <I d="M6 6l12 12M18 6L6 18" />,
  up: <I d="M12 19V5M6 11l6-6 6 6" />,
  down: <I d="M12 5v14M6 13l6 6 6-6" />,
  left: <I d="M15 5l-7 7 7 7" />,
  right: <I d="M9 5l7 7-7 7" />,
  check: <I d="M5 12.5l4.5 4.5L19 7.5" />,
  alert: <I d="M12 4l9 16H3zM12 10v4M12 17.2v.3" />,
  lock: <I d="M6 11h12v9H6zM9 11V8a3 3 0 016 0v3" />,
  plus: <I d="M12 5v14M5 12h14" />,
  trash: <I d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" />,
  upload: <I d="M12 16V4M7 9l5-5 5 5M5 15v5h14v-5" />,
  image: <I d="M4 5h16v14H4zM4 15l5-5 4 4 3-3 4 4M9.5 9.5v.3" />,
  edit: <I d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  swap: <I d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4" />,
  hide: <I d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM4 20L20 4" />,
  show: <I d="M3 12s3.5-6 9-6 9 6 9 6-3.5 6-9 6-9-6-9-6zM12 12v.3" />,
  info: <I d="M12 4l9 16H3zM12 10v4M12 17.2v.3" />,
};

/** 四角星 / 闪电：高光与锐评的模式标记 */
export const StarGlyph = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
    <path d="M12 0L14.7 9.3L24 12L14.7 14.7L12 24L9.3 14.7L0 12L9.3 9.3Z" fill="currentColor" />
  </svg>
);
export const BoltGlyph = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block', flex: 'none' }}>
    <path d="M13.6 1L3 14.1h7.5L9.3 23L21 9.7h-7.8L13.6 1Z" fill="currentColor" />
  </svg>
);

export const MODE_LABEL: Record<Mode, string> = { highlight: '高光大片', roast: 'AI 锐评' };

/** 全局模式切换大开关：滑块在两格之间移动，底色随人格切换（黑 → 朱砂红） */
export function ModeSwitch({ mode, onChange, compact }: { mode: Mode; onChange: (m: Mode) => void; compact?: boolean }) {
  const pick = (m: Mode) => onChange(m);
  return (
    <div className={`mswitch mode-${mode}${compact ? ' is-compact' : ''}`} role="tablist" aria-label="双面切换">
      <span className="mswitch-thumb" aria-hidden="true" />
      <button type="button" role="tab" aria-selected={mode === 'highlight'} onClick={() => pick('highlight')}>
        <StarGlyph size={compact ? 12 : 14} />
        <span>高光大片</span>
      </button>
      <button type="button" role="tab" aria-selected={mode === 'roast'} onClick={() => pick('roast')}>
        <BoltGlyph size={compact ? 13 : 15} />
        <span>AI 锐评</span>
      </button>
    </div>
  );
}

/** 应用层的双面文字：两层叠放，随 data-mode 淡入淡出 */
export function Dual({ a, b, mode, className }: { a: string; b?: string; mode: Mode; className?: string }) {
  const bb = b ?? a;
  return (
    <span className={`dual ${className ?? ''}`} data-mode={mode}>
      <span className="dual-a">{a}</span>
      {bb !== a && <span className="dual-b">{bb}</span>}
    </span>
  );
}

/** 底部提示条（导出进度 / 错误） */
export function Toast({
  message, detail, tone = 'info', action, onDismiss,
}: {
  message: ReactNode; detail?: ReactNode; tone?: 'info' | 'ok' | 'error'; action?: ReactNode; onDismiss?: () => void;
}) {
  useEffect(() => {
    if (tone === 'info' || !onDismiss) return;
    const t = setTimeout(onDismiss, tone === 'ok' ? 4200 : 9000);
    return () => clearTimeout(t);
  }, [message, tone, onDismiss]);
  return (
    <div className={`toast tone-${tone}`} role="status">
      <span className="toast-dot" aria-hidden="true" />
      <div className="toast-body">
        <div className="toast-msg">{message}</div>
        {detail && <div className="toast-detail">{detail}</div>}
      </div>
      {action}
      {onDismiss && (
        <button type="button" className="toast-x" onClick={onDismiss} aria-label="关闭提示">
          {Icon.close}
        </button>
      )}
    </div>
  );
}

export const Spinner = ({ size = 18 }: { size?: number }) => <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
