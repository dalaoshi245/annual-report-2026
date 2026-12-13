/**
 * Design Linter：每张海报挂载后，对真实 DOM 做四项检查——
 *   1. 文字是否溢出容器；2. 是否越出正文区 / 画布；3. 文字块是否互相重叠；4. 文字对比度是否达标。
 * 前三项可通过整体缩字自动修复（由 PosterView 驱动），全部通过才标记「设计检查通过」。
 */
import { useSyncExternalStore } from 'react';
import type { Mode } from '../../shared/types';
import { LARGE_MIN, TEXT_MIN, contrast, isLargeText, parseColor } from './palettes';

export type IssueKind = 'overflow' | 'bounds' | 'overlap' | 'contrast';
export interface LinterIssue {
  kind: IssueKind;
  msg: string;
  /** 是否可通过自动缩字修复 */
  auto: boolean;
}
export interface LinterResult {
  ok: boolean;
  issues: LinterIssue[];
  at: number;
}

type Box = { x: number; y: number; w: number; h: number };

const describe = (el: Element) => {
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 14);
  return t ? `「${t}」` : el.tagName.toLowerCase();
};

const isClear = (c: string) => {
  const p = parseColor(c);
  return !p || p[3] === 0;
};

export function runLinter(root: HTMLElement, w: number, h: number): LinterResult {
  const issues: LinterIssue[] = [];
  const rr = root.getBoundingClientRect();
  const s = rr.width / w;
  if (!(s > 0)) return { ok: true, issues, at: Date.now() };

  const box = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { x: (r.left - rr.left) / s, y: (r.top - rr.top) / s, w: r.width / s, h: r.height / s };
  };

  const canvas: Box = { x: 0, y: 0, w, h };
  /** 文字下方实际呈现的底色：优先取显式声明，其次向上找第一个不透明背景 */
  const effectiveBg = (el: HTMLElement, roast: boolean): string => {
    let n: HTMLElement | null = el;
    while (n && n !== root) {
      if (roast && n.dataset.bgB) return n.dataset.bgB;
      if (n.dataset.bg) return n.dataset.bg;
      const c = getComputedStyle(n).backgroundColor;
      if (c && !isClear(c)) return c;
      n = n.parentElement;
    }
    return getComputedStyle(root).backgroundColor;
  };

  const cls = root.className;
  const isStatic = /\bis-static\b/.test(cls);
  // 双面版两层同时存在，两套几何各查一遍；导出用的静态版只有当前这一面
  const modes: Mode[] = isStatic ? [/\bmode-roast\b/.test(cls) ? 'roast' : 'highlight'] : ['highlight', 'roast'];
  // 量测期间关掉过渡与动画：切换模式类名后立即读到终态，而不是过渡中途的位置
  root.className = `${cls} is-linting`;

  for (const mode of modes) {
    const roast = mode === 'roast';
    if (!isStatic) root.className = `${cls.replace(/mode-(highlight|roast)/, `mode-${mode}`)} is-linting`;
    // 只属于另一面的元素（另一套标签胶囊、锐评章）在这一面不可见，不算溢出、越界或重叠
    const other = roast ? 'highlight' : 'roast';
    const active = (el: Element) => el.closest('[data-face]')?.getAttribute('data-face') !== other;

    /* 1. 溢出 */
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-fit]'))) {
      if (!active(el)) continue;
      let over = false;
      if (el.children.length) {
        for (const kid of Array.from(el.children) as HTMLElement[]) {
          if (kid.offsetLeft + kid.offsetWidth > el.clientWidth + 1.5 || kid.offsetTop + kid.offsetHeight > el.clientHeight + 1.5) over = true;
        }
      } else if (el.scrollWidth > el.clientWidth + 1.5 || el.scrollHeight > el.clientHeight + 1.5) {
        over = true;
      }
      if (over) issues.push({ kind: 'overflow', msg: `文字溢出 ${describe(el)}`, auto: true });
    }

    /* 2. 边界 */
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-box]'))) {
      if (el.dataset.box === 'deco' || !active(el)) continue;
      const b = box(el);
      if (b.w < 1 || b.h < 1) continue;
      // 正文容器内的元素以该容器为界（容器本身会硬裁切），其余以画布为界
      const own = el.closest<HTMLElement>('.pv-body');
      const inBody = !!own && own !== el;
      const f = inBody ? box(own) : canvas;
      if (b.x < f.x - 1 || b.y < f.y - 1 || b.x + b.w > f.x + f.w + 1 || b.y + b.h > f.y + f.h + 1) {
        issues.push({ kind: 'bounds', msg: `超出${inBody ? '正文区' : '画布'} ${describe(el)}`, auto: inBody });
      }
    }

    /* 3. 重叠 */
    const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-box="text"], [data-box="solid"]')).filter(active);
    const rects = blocks.map(box);
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        if (blocks[i].contains(blocks[j]) || blocks[j].contains(blocks[i])) continue;
        const a = rects[i];
        const b = rects[j];
        const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (ox > 2 && oy > 2) {
          issues.push({ kind: 'overlap', msg: `文字重叠 ${describe(blocks[i])} × ${describe(blocks[j])}`, auto: true });
        }
      }
    }

    /* 4. 对比度：这一面的每一层文字都要达标 */
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-fit] span, [data-tone]'))) {
      if (!active(el)) continue;
      // 描边空心字靠描边呈现、装饰字不承载信息，都不按填充色判断
      if (el.closest('[data-outline]') || el.closest('[data-box="deco"]')) continue;
      const cs = getComputedStyle(el);
      const size = parseFloat(cs.fontSize) || 16;
      const weight = parseInt(cs.fontWeight, 10) || 400;
      const ratio = contrast(cs.color, effectiveBg(el, roast));
      const min = isLargeText(size, weight) ? LARGE_MIN : TEXT_MIN;
      if (ratio + 0.01 < min) {
        issues.push({ kind: 'contrast', msg: `对比度 ${ratio.toFixed(1)} ${describe(el)}`, auto: false });
      }
    }
  }
  root.className = cls;

  const seen = new Set<string>();
  const unique = issues.filter((i) => {
    const k = i.kind + i.msg;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { ok: unique.length === 0, issues: unique.slice(0, 12), at: Date.now() };
}

/* ---------- 结果仓库：卡片工具条订阅「设计检查通过」状态 ---------- */
const store = new Map<string, LinterResult>();
const listeners = new Set<() => void>();

export function setLinter(id: string, result: LinterResult) {
  store.set(id, result);
  listeners.forEach((l) => l());
}

export function getLinter(id: string) {
  return store.get(id);
}

export function clearLinter(id: string) {
  store.delete(id);
  listeners.forEach((l) => l());
}

/** 一组海报里有多少张通过了设计检查；返回稳定的字符串快照（"通过数/总数"），尚未出结果时为 null */
export function useLinterTally(ids: string[]): string | null {
  const key = ids.join('|');
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!key) return null;
      let known = 0;
      let passed = 0;
      for (const id of ids) {
        const r = store.get(id);
        if (!r) continue;
        known++;
        if (r.ok) passed++;
      }
      return known ? `${passed}/${ids.length}` : null;
    },
    () => null,
  );
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useLinter(id: string): LinterResult | undefined {
  return useSyncExternalStore(subscribe, () => store.get(id), () => undefined);
}
