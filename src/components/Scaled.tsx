/**
 * 等比缩放容器：内部按海报的逻辑尺寸（720×960 等）排版，整体缩放到容器宽度。
 * 海报内部的字号计算不受缩放影响，所以 3:4 / 9:16 两种画幅都不会因为缩放而错版。
 */
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ScaleCtx } from '../engine/context';

export function Scaled({ w, h, children, className, style }: {
  w: number; h: number; children: ReactNode; className?: string; style?: CSSProperties;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setScale(el.clientWidth / w);
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => window.removeEventListener('resize', update);
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [w]);

  return (
    <div ref={ref} className={className} style={{ position: 'relative', width: '100%', aspectRatio: `${w} / ${h}`, overflow: 'hidden', ...style }}>
      <div style={{ position: 'absolute', left: 0, top: 0, width: w, height: h, transform: `scale(${scale})`, transformOrigin: '0 0' }}>
        <ScaleCtx.Provider value={scale}>{children}</ScaleCtx.Provider>
      </div>
    </div>
  );
}
