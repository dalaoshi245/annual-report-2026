/**
 * 会话缓存：分析结果与界面偏好存进 sessionStorage。
 * 刷新页面不会丢掉刚生成的画册；关闭标签页即清空，截图缩略图不会长期留在磁盘上。
 */
import type { Report } from '../../shared/types';
import type { Prefs } from '../state/studio';

const KEY = 'annual-report-2026.session';

export function saveSession(report: Report, prefs: Prefs) {
  try {
    // 内置示例随时可以重新打开，不需要缓存
    if (report.meta.sample) return;
    sessionStorage.setItem(KEY, JSON.stringify({ report, prefs, at: Date.now() }));
  } catch {
    // 存储空间不足时静默放弃缓存
  }
}

export function loadSession(): { report: Report; prefs: Prefs } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.report?.posters?.length || !data?.prefs) return null;
    return { report: data.report, prefs: data.prefs };
  } catch {
    return null;
  }
}

export function clearSession() {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
