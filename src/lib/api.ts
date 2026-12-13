/**
 * 与服务端通信。分析是异步任务：POST 拿到任务号，轮询进度，完成后取回报告。
 */
import type { Category, Report } from '../../shared/types';
import { normalizeReport } from '../../shared/normalize';
import type { PreparedImage } from './image';

export interface JobProgress {
  id: string;
  status: 'running' | 'done' | 'error';
  /** read 读取截图 → cross 交叉比对 → write 撰稿 → layout 排版 */
  stage: 'read' | 'cross' | 'write' | 'layout';
  step: 1 | 2 | 3 | 4;
  stepText: string;
  progress: number;
  read: { done: number; total: number };
  /** 离线演示模式（未调用模型） */
  mock?: boolean;
  /** 每张截图的识别结果（随读取进度逐步到达） */
  seen?: { index: number; platform: string; category: Category }[];
  result?: Report | null;
  error?: { code: string; message: string; hint?: string } | null;
}

export interface HealthInfo {
  ok: boolean;
  configured: boolean;
  model: string;
  mock: boolean;
  maxImages: number;
}

export class ApiError extends Error {
  code: string;
  hint?: string;
  status: number;
  constructor(code: string, message: string, status = 0, hint?: string) {
    super(message);
    this.code = code;
    this.status = status;
    this.hint = hint;
  }
}

async function json<T>(res: Response): Promise<T> {
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) {
    const err = body?.error;
    throw new ApiError(err?.code ?? 'HTTP_ERROR', err?.message ?? `请求失败（${res.status}）`, res.status, err?.hint);
  }
  return body as T;
}

const get = <T>(url: string, init?: RequestInit) => fetch(url, { ...init, headers: { Accept: 'application/json' } }).then((r) => json<T>(r));
const post = <T>(url: string, body: unknown, method = 'POST') =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) }).then((r) =>
    json<T>(r),
  );

export const api = {
  health: () => get<HealthInfo>('/api/health'),
  /** thumb 是浏览器生成的 320px 小图，只用于结果页的数据溯源抽屉 */
  start: (payload: { images: { name: string; dataUrl: string; thumb: string }[]; note: string; owner: string }) =>
    post<{ id: string }>('/api/analyze', payload),
  job: (id: string) => get<JobProgress>(`/api/analyze/${encodeURIComponent(id)}`),
  cancel: (id: string) => post<{ ok: boolean }>(`/api/analyze/${encodeURIComponent(id)}`, {}, 'DELETE'),
};

export interface RunOptions {
  images: PreparedImage[];
  note: string;
  owner: string;
  onProgress: (job: JobProgress) => void;
  signal?: AbortSignal;
  timeoutMs?: number;
}

/** 发起分析并轮询到结束；服务端归一化后的报告在浏览器端再归一化一次兜底 */
export async function runAnalysis({ images, note, owner, onProgress, signal, timeoutMs = 10 * 60 * 1000 }: RunOptions): Promise<Report> {
  const started = Date.now();
  const { id } = await api.start({
    images: images.map((im) => ({ name: im.name, dataUrl: im.dataUrl, thumb: im.thumb })),
    note,
    owner,
  });
  let delay = 900;
  for (;;) {
    if (signal?.aborted) {
      api.cancel(id).catch(() => {});
      throw new ApiError('CANCELLED', '已取消');
    }
    if (Date.now() - started > timeoutMs) {
      api.cancel(id).catch(() => {});
      throw new ApiError('TIMEOUT', '分析等待超时，请稍后重试');
    }
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(2600, Math.round(delay * 1.12));
    if (signal?.aborted) {
      api.cancel(id).catch(() => {});
      throw new ApiError('CANCELLED', '已取消');
    }
    const job = await api.job(id);
    onProgress(job);
    if (job.status === 'done') {
      const raw = job.result;
      if (!raw) throw new ApiError('EMPTY', '服务端没有返回结果，请重试');
      const report = normalizeReport(raw, {
        sample: raw.meta?.sample,
        mock: raw.meta?.mock,
        id: raw.id,
        note: raw.note,
        owner: raw.owner,
        model: raw.meta?.model,
        durationMs: raw.meta?.durationMs,
        now: raw.createdAt,
      });
      // 脱敏在服务端已完成，保留服务端统计的脱敏次数
      report.meta.maskedCount = raw.meta?.maskedCount ?? 0;
      return report;
    }
    if (job.status === 'error') {
      throw new ApiError(job.error?.code ?? 'ANALYZE_FAILED', job.error?.message ?? '分析失败，请重试', 0, job.error?.hint);
    }
  }
}
