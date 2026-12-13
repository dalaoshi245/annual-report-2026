/**
 * 服务端配置：全部来自环境变量（.env 或进程环境）。
 *
 * API Key 安全铁律：ZHIPU_API_KEY 只在本文件被读取，只保存在服务端进程内存里，
 * 只在调用智谱接口时放进请求头。任何 HTTP 接口都不会把它返回给浏览器，
 * 前端打包产物里也不存在这个名字。
 */
import fs from 'node:fs';
import path from 'node:path';
import { MAX_IMAGES } from '../../shared/constants';

/** GLM-5.4 的推理强度只有这三档 */
export type Effort = 'low' | 'high' | 'max';

export interface Config {
  /** 项目根目录 */
  root: string;
  /** 前端构建产物目录（存在时由本服务托管） */
  distDir: string;
  port: number;
  apiKey: string;
  model: string;
  /** 智谱兼容的对话补全接口（多模态） */
  baseUrl: string;
  effortExtract: Effort;
  effortEdit: Effort;
  /** 单次模型调用的超时 */
  callTimeoutMs: number;
  /** 单个分析任务的总时长上限 */
  jobTimeoutMs: number;
  /** 部署在反向代理后面时设为 true，限流才能拿到真实访客 IP */
  trustProxy: boolean;
  /** 单个 IP 在 10 分钟内最多发起的分析次数 */
  rateMax: number;
  /** 同时运行的分析任务上限 */
  concurrency: number;
  /** 离线演示：不调用模型，返回内置示例 */
  mock: boolean;
  /** 没有配置 Key 时退回离线演示（结果带 mock 标记），而不是直接拒绝 */
  fallback: boolean;
  maxImages: number;
  /** 已结束任务的保留时长（供客户端取回结果） */
  jobTtlMs: number;
}

const bool = (v: string | undefined, dflt: boolean) => (v === undefined || v === '' ? dflt : /^(1|true|yes|on)$/i.test(v));
const int = (v: string | undefined, dflt: number, lo: number, hi: number) => {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const effort = (v: string | undefined, dflt: Effort): Effort => (v === 'low' || v === 'high' || v === 'max' ? v : dflt);

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const root = env.APP_ROOT ? path.resolve(env.APP_ROOT) : process.cwd();
  const callTimeoutMs = int(env.GLM_TIMEOUT_MS, 150_000, 10_000, 600_000);
  return {
    root,
    distDir: path.join(root, 'dist'),
    port: int(env.PORT, 8787, 1, 65535),
    apiKey: (env.ZHIPU_API_KEY ?? '').trim(),
    model: (env.GLM_MODEL ?? '').trim() || 'glm-5.4',
    baseUrl: (env.ZHIPU_BASE_URL ?? '').trim() || 'https://open.bigmodel.cn/api/paas/v4/chat/completions',
    effortExtract: effort(env.GLM_EFFORT_EXTRACT, 'low'),
    effortEdit: effort(env.GLM_EFFORT_EDIT, 'high'),
    callTimeoutMs,
    // 誊录（最多 5 批）+ 交叉比对 + 撰稿 + 一次补稿：给每个环节都留出一次重试的余量
    jobTimeoutMs: int(env.ANALYZE_JOB_TIMEOUT_MS, Math.max(callTimeoutMs * 4, 9 * 60_000), 60_000, 30 * 60_000),
    trustProxy: bool(env.TRUST_PROXY, false),
    rateMax: int(env.ANALYZE_RATE_MAX, 4, 1, 1000),
    concurrency: int(env.ANALYZE_CONCURRENCY, 2, 1, 32),
    mock: bool(env.ANALYZE_MOCK, false),
    fallback: bool(env.ANALYZE_FALLBACK, true),
    maxImages: MAX_IMAGES,
    jobTtlMs: int(env.ANALYZE_JOB_TTL_MS, 15 * 60_000, 60_000, 6 * 60 * 60_000),
  };
}

/**
 * 把可选的 .env 读进环境变量；文件不存在时静默跳过（很多部署平台直接注入环境变量）。
 * 已经存在的环境变量优先，不会被 .env 覆盖。
 */
export function loadDotEnv(root: string): boolean {
  const file = path.join(root, '.env');
  if (!fs.existsSync(file)) return false;
  if (typeof process.loadEnvFile !== 'function') return false;
  try {
    process.loadEnvFile(file);
    return true;
  } catch (e) {
    console.warn(`[env] 读取 ${file} 失败：${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
}
