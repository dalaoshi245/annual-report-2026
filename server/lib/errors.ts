/**
 * 服务端统一错误：code 与浏览器端解析舞台的提示文案一一对应
 * （见 src/landing/AnalyzeStage.tsx 的 ERROR_TEXT）。
 */

export type ErrorCode =
  | 'NO_API_KEY'
  | 'AUTH'
  | 'MODEL'
  | 'BUSY'
  | 'RATE'
  | 'TIMEOUT'
  | 'UPSTREAM'
  | 'EMPTY'
  | 'BAD_REQUEST'
  | 'TOO_LARGE'
  | 'NOT_FOUND'
  | 'CANCELLED'
  | 'UNKNOWN';

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode,
    message: string,
    /** HTTP 状态码；0 表示这是任务内部的错误（由轮询带回） */
    public readonly status = 500,
    public readonly hint?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 把任意异常收敛成 ApiError；未知错误不向浏览器泄露内部细节 */
export function toApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  const msg = e instanceof Error ? e.message : String(e);
  return new ApiError('UNKNOWN', msg || '服务端出现未预期的错误', 500);
}

export interface ErrorBody {
  code: string;
  message: string;
  hint?: string;
}

export const errorBody = (e: ApiError): ErrorBody => ({ code: e.code, message: e.message, ...(e.hint ? { hint: e.hint } : {}) });

export const NO_KEY_HINT = '站长在服务端 .env 里设置 ZHIPU_API_KEY 并重启后即可使用上传分析；现在可以先看示例。';
