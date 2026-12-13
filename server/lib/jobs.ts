/**
 * 内存里的异步任务队列。
 * 分析要调用多次多模态模型，耗时以分钟计，所以设计成「POST 拿任务号 → 轮询进度 → 取回结果」。
 * 任务只存在进程内存里：截图与生成的数据不做任何持久化，进程重启即清空。
 */
import { randomUUID } from 'node:crypto';
import type { Category, Report } from '../../shared/types';
import { ApiError, toApiError, type ErrorBody } from './errors';

export type Stage = 'read' | 'cross' | 'write' | 'layout';

/** 四个阶段的原样文案，与解析舞台一一对应 */
export const STEP_TEXT: Record<Stage, string> = {
  read: '正在读取截图中的数字与时间轴…',
  cross: '正在交叉比对跨平台隐藏暗线…',
  write: '正在撰写主编高光稿与 AI 锐评稿…',
  layout: '正在执行瑞士网格排版与防溢出检查…',
};

export interface Seen {
  index: number;
  platform: string;
  category: Category;
}

/** 流水线可以更新的进度字段 */
export interface JobPatch {
  stage: Stage;
  step: 1 | 2 | 3 | 4;
  stepText: string;
  /** 0—1 */
  progress: number;
  read: { done: number; total: number };
  seen?: Seen[];
  mock?: boolean;
}

/** 浏览器轮询拿到的快照（与 src/lib/api.ts 的 JobProgress 一致） */
export interface JobSnapshot extends JobPatch {
  id: string;
  status: 'running' | 'done' | 'error';
  result?: Report | null;
  error?: ErrorBody | null;
}

export interface StageContext {
  signal: AbortSignal;
  update: (patch: Partial<JobPatch>) => void;
  log: (msg: string) => void;
}

interface Job extends JobSnapshot {
  controller: AbortController;
  createdAt: number;
  updatedAt: number;
  maxAgeMs: number;
}

export class JobStore {
  private readonly jobs = new Map<string, Job>();
  private running = 0;
  private readonly timer: NodeJS.Timeout;

  constructor(
    /** 同时运行的分析任务上限 */
    private readonly concurrency: number,
    /** 已结束任务的保留时长 */
    private readonly ttlMs: number,
    private readonly logger: (msg: string) => void = () => {},
  ) {
    this.timer = setInterval(() => this.sweep(), 30_000);
    this.timer.unref();
  }

  get runningCount() {
    return this.running;
  }

  get isFull() {
    return this.running >= this.concurrency;
  }

  create(input: { read: { done: number; total: number }; mock?: boolean }): Job {
    const now = Date.now();
    const job: Job = {
      id: randomUUID(),
      status: 'running',
      stage: 'read',
      step: 1,
      stepText: STEP_TEXT.read,
      progress: 0.02,
      read: input.read,
      ...(input.mock ? { mock: true } : {}),
      controller: new AbortController(),
      createdAt: now,
      updatedAt: now,
      maxAgeMs: Number.POSITIVE_INFINITY,
    };
    this.jobs.set(job.id, job);
    return job;
  }

  /** 在后台跑一个任务；runner 的结果与异常都会落到任务快照上 */
  start(job: Job, maxAgeMs: number, runner: (ctx: StageContext) => Promise<Report | null>): void {
    job.maxAgeMs = maxAgeMs;
    this.running++;
    const { controller } = job;
    const update: StageContext['update'] = (patch) => {
      if (job.status !== 'running') return;
      Object.assign(job, patch);
      job.updatedAt = Date.now();
    };
    // 总时长兜底：流水线里某一步卡死也不能让任务永远挂着
    const kill = setTimeout(() => {
      if (job.status === 'running') controller.abort(new ApiError('TIMEOUT', '这次分析等得太久了', 0, '模型可能正忙，请稍后重试。'));
    }, maxAgeMs);
    kill.unref();

    const log = (msg: string) => this.logger(`[${job.id.slice(0, 8)}] ${msg}`);
    runner({ signal: controller.signal, update, log })
      .then((result) => {
        if (job.status !== 'running') return;
        if (!result || !result.posters.length) {
          throw new ApiError('EMPTY', '没能从这些截图里读出足够的年度数据', 0, '试试换成带年度总结、账单汇总或统计数字的截图。');
        }
        job.status = 'done';
        job.stage = 'layout';
        job.step = 4;
        job.stepText = STEP_TEXT.layout;
        job.progress = 1;
        job.result = result;
      })
      .catch((e: unknown) => {
        if (job.status !== 'running') return;
        const aborted = controller.signal.aborted;
        const reason: unknown = controller.signal.reason;
        const err = aborted
          ? reason instanceof ApiError
            ? reason
            : new ApiError('CANCELLED', '已取消', 0)
          : toApiError(e);
        job.status = 'error';
        job.error = { code: err.code, message: err.message, ...(err.hint ? { hint: err.hint } : {}) };
      })
      .finally(() => {
        clearTimeout(kill);
        this.running--;
        job.updatedAt = Date.now();
      });
  }

  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    if (job.status === 'running') {
      job.status = 'error';
      job.error = { code: 'CANCELLED', message: '已取消' };
      job.controller.abort();
    }
    return true;
  }

  snapshot(id: string): JobSnapshot | undefined {
    const job = this.jobs.get(id);
    if (!job) return undefined;
    const { controller: _c, createdAt: _cr, updatedAt: _u, maxAgeMs: _m, ...rest } = job;
    return rest;
  }

  /** 清理过期的已结束任务与超时的任务 */
  sweep(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs) {
      if (job.status === 'running') {
        if (now - job.createdAt > job.maxAgeMs + 5_000) this.cancel(id);
      } else if (now - job.updatedAt > this.ttlMs) {
        this.jobs.delete(id);
      }
    }
  }

  /** 进程退出：中断所有进行中的任务 */
  close(): void {
    clearInterval(this.timer);
    for (const [id, job] of this.jobs) if (job.status === 'running') this.cancel(id);
  }
}
