import { createContext } from 'react';

/**
 * 海报当前的显示缩放比例。Design Linter 读取的是真实 DOM 的渲染尺寸，
 * 所以必须等外层容器量出缩放比例后再执行检查。
 * 导出舞台里海报按 1:1 渲染，使用默认值即可。
 */
export const ScaleCtx = createContext(1);
