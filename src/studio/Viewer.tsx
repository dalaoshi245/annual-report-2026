/**
 * 沉浸全屏浏览：类似 Story 的翻页阅读器。
 * 键盘方向键 / 空格 / Home / End、滚轮、触屏上下左右滑动翻页；M 切换双面；Esc 退出。
 */
import { useCallback, useEffect, useRef, useState, type TouchEvent, type WheelEvent } from 'react';
import { RATIOS, type Ratio } from '../../shared/types';
import { useStudio } from '../state/studio';
import { PosterView } from '../engine/PosterView';
import { ScaleCtx } from '../engine/context';
import { pad2 } from '../engine/frame';
import { Icon, ModeSwitch } from '../components/ui';

export function Viewer({ index, onClose }: { index: number; onClose: () => void }) {
  const s = useStudio();
  const dispatch = s.dispatch;
  const total = s.visible.length;
  const [i, setI] = useState(() => Math.max(0, Math.min(index, total - 1)));
  const [dir, setDir] = useState<1 | -1>(1);
  const [size, setSize] = useState(() => ({ vw: window.innerWidth, vh: window.innerHeight }));
  const cur = useRef(i);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const go = useCallback(
    (next: number) => {
      if (next < 0 || next >= total || next === cur.current) return;
      setDir(next > cur.current ? 1 : -1);
      cur.current = next;
      setI(next);
    },
    [total],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      switch (e.key) {
        case 'ArrowRight':
        case 'ArrowDown':
        case 'PageDown':
        case ' ':
          e.preventDefault();
          go(cur.current + 1);
          break;
        case 'ArrowLeft':
        case 'ArrowUp':
        case 'PageUp':
          e.preventDefault();
          go(cur.current - 1);
          break;
        case 'Home':
          e.preventDefault();
          go(0);
          break;
        case 'End':
          e.preventDefault();
          go(total - 1);
          break;
        case 'Escape':
          closeRef.current();
          break;
        case 'm':
        case 'M':
          dispatch({ type: 'toggleMode' });
          break;
      }
    };
    const onResize = () => setSize({ vw: window.innerWidth, vh: window.innerHeight });
    window.addEventListener('keydown', onKey);
    window.addEventListener('resize', onResize);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', onResize);
      document.body.style.overflow = prevOverflow;
    };
  }, [go, total, dispatch]);

  /* 滚轮：一次手势只翻一页。触控板的惯性滚动会被识别为同一轮手势，不会连翻 */
  const wheel = useRef({ acc: 0, last: 0, armed: true });
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    const now = performance.now();
    const w = wheel.current;
    const gap = now - w.last;
    w.last = now;
    if (gap > 180) {
      w.acc = 0;
      w.armed = true;
    }
    if (!w.armed) return;
    w.acc += e.deltaY + e.deltaX;
    if (Math.abs(w.acc) < 40) return;
    const delta = w.acc;
    w.acc = 0;
    w.armed = false;
    go(cur.current + (delta > 0 ? 1 : -1));
  };

  /* 触屏：横向或纵向滑动超过 48px 即翻页 */
  const touch = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    const t = e.touches[0];
    touch.current = t ? { x: t.clientX, y: t.clientY } : null;
  };
  const onTouchEnd = (e: TouchEvent<HTMLDivElement>) => {
    const start = touch.current;
    touch.current = null;
    const t = e.changedTouches[0];
    if (!start || !t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 48) return;
    if (Math.abs(dx) > Math.abs(dy)) go(cur.current + (dx < 0 ? 1 : -1));
    else go(cur.current + (dy < 0 ? 1 : -1));
  };

  const poster = s.visible[i];
  if (!poster) return null;
  const { w, h } = RATIOS[s.prefs.ratio];
  const compact = size.vw < 760;
  const padX = compact ? 16 : 72;
  const chrome = compact ? 120 : 124;
  // 按视口等比放大到刚好放得下；限制上限，避免小画幅被拉得过大发虚
  const scale = Math.min((size.vw - padX * 2) / w, (size.vh - chrome) / h, compact ? 1.5 : 1.2);
  const ctx = {
    index: i + 1,
    total,
    owner: s.report.owner,
    grounded: s.report.audit.grounded[poster.id] ?? poster.factIds.length,
  };

  return (
    <div
      className={`viewer${s.prefs.mode === 'roast' ? ' is-roast' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="沉浸浏览"
      onWheel={onWheel}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      style={{ touchAction: 'none' }}
    >
      <div className="viewer-progress" aria-hidden="true">
        <span style={{ width: `${((i + 1) / total) * 100}%` }} />
      </div>
      <div className="viewer-bar">
        <span className="mono viewer-count">
          {pad2(i + 1)} / {pad2(total)}
        </span>
        <ModeSwitch compact mode={s.prefs.mode} onChange={(mode) => dispatch({ type: 'mode', mode })} />
        <div className="seg seg-ghost" role="group" aria-label="画幅比例">
          {(Object.keys(RATIOS) as Ratio[]).map((r) => (
            <button
              key={r}
              type="button"
              className={s.prefs.ratio === r ? 'on' : ''}
              aria-pressed={s.prefs.ratio === r}
              onClick={() => dispatch({ type: 'ratio', ratio: r })}
            >
              {r}
            </button>
          ))}
        </div>
        <button type="button" className="viewer-close" onClick={onClose} aria-label="退出全屏浏览">
          {Icon.close}
        </button>
      </div>

      <button type="button" className="viewer-arrow is-prev" onClick={() => go(cur.current - 1)} disabled={i === 0} aria-label="上一张">
        {Icon.left}
      </button>

      <div className="viewer-stage">
        <div className="viewer-paper" key={poster.id} data-dir={dir} style={{ width: Math.round(w * scale), height: Math.round(h * scale) }}>
          <div style={{ width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
            <ScaleCtx.Provider value={scale}>
              <PosterView poster={poster} allSeries={s.report.series} mode={s.prefs.mode} ratio={s.prefs.ratio} ctx={ctx} />
            </ScaleCtx.Provider>
          </div>
        </div>
      </div>

      <button type="button" className="viewer-arrow is-next" onClick={() => go(cur.current + 1)} disabled={i === total - 1} aria-label="下一张">
        {Icon.right}
      </button>

      <div className="viewer-hint mono">
        {compact ? '上下 / 左右滑动翻页 · 双面切换见上方' : '← → 方向键 · 滚轮 · 滑动翻页 · M 切换双面 · Esc 退出'}
      </div>
    </div>
  );
}
