/**
 * 智谱 GLM 多模态对话接口的轻量客户端（零依赖，Node 18+ 自带 fetch）。
 *
 * - 兼容官方 https://open.bigmodel.cn/api/paas/v4/chat/completions；
 * - 图片以 Base64 Data URL 放进 image_url（浏览器端已压到长边 1440px、JPEG 0.82，远低于单张 5MB 上限）；
 * - thinking 始终开启，reasoning_effort 只有 low | high | max 三档；
 * - 超时、网络错误、5xx、429 自动重试一次；response_format 被拒绝时自动退回纯文本再解析 JSON；
 * - 所有失败都归类成浏览器能看懂的错误码（AUTH / MODEL / TIMEOUT / UPSTREAM …）。
 */
import { ApiError, NO_KEY_HINT } from './errors';
import type { Effort } from './config';

export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface ChatRequest {
  messages: ChatMessage[];
  effort?: Effort;
  /** 采样温度。不传就用接口默认值；誊录这类要照抄数字的阶段传低一点 */
  temperature?: number;
  /** 是否要求接口直接返回 JSON 对象（默认 true） */
  json?: boolean;
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface ChatResult {
  text: string;
  /** 模型的结束原因：stop 正常结束，length 输出被 max_tokens 截断 */
  finish: string;
  elapsedMs: number;
  attempts: number;
  /** 是否因接口不支持而放弃了 response_format */
  plainFallback: boolean;
  usage?: { promptTokens: number; completionTokens: number };
}

export interface ZhipuClientOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
}

type Logger = (msg: string) => void;
const quiet: Logger = () => {};

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 从模型回复里取出纯文本（content 可能是字符串，也可能是分段数组） */
function pickText(json: any): { text: string; finish: string } {
  const choice = json?.choices?.[0];
  const content = choice?.message?.content;
  let text = '';
  if (typeof content === 'string') text = content;
  else if (Array.isArray(content)) {
    text = content
      .map((p: any) => (p && p.type === 'text' && typeof p.text === 'string' ? p.text : ''))
      .join('');
  }
  return { text, finish: String(choice?.finish_reason ?? '') };
}

/**
 * 从一段可能带噪音的文本里取出 JSON 对象：
 * 依次尝试 原样解析 → 去掉 Markdown 代码块 → 截取最外层花括号 → 去掉多余的尾逗号。
 */
export function extractJson(text: string): unknown | null {
  let s = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!s) return null;
  const tryParse = (v: string): unknown | null => {
    try {
      return JSON.parse(v);
    } catch {
      return null;
    }
  };
  const direct = tryParse(s);
  if (direct !== null) return direct;
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const inner = tryParse(fence[1].trim());
    if (inner !== null) return inner;
  }
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    const body = s.slice(a, b + 1);
    const got = tryParse(body) ?? tryParse(body.replace(/,\s*([}\]])/g, '$1'));
    if (got !== null) return got;
  }
  return null;
}

const retryable = (status: number) => status === 408 || status === 409 || status === 425 || status === 429 || status >= 500;

export function createZhipu(opts: ZhipuClientOptions) {
  if (!opts.baseUrl.startsWith('https://') && !/^https?:\/\/(localhost|127\.0\.0\.1)([:/]|$)/.test(opts.baseUrl)) {
    console.warn('[zhipu] ZHIPU_BASE_URL 不是 https，API Key 可能被明文传输');
  }

  // 上游拒绝过一次 response_format 就记住：之后的每次调用都不再先吃一轮 400
  let formatSupported = true;
  // 个别网关不认 temperature：被拒一次之后就不传了
  let temperatureSupported = true;

  async function chat(req: ChatRequest, log: Logger = quiet): Promise<ChatResult> {
    if (!opts.apiKey) {
      throw new ApiError('NO_API_KEY', '这台服务还没有配置智谱 API Key', 503, NO_KEY_HINT);
    }
    const started = Date.now();
    let useFormat = req.json !== false && formatSupported;
    let maxTokens = req.maxTokens ?? 8192;
    let attempts = 0;
    let plainFallback = false;
    let last: { text: string; finish: string; usage?: ChatResult['usage'] } | null = null;

    for (;;) {
      attempts++;
      const payload: Record<string, unknown> = {
        model: opts.model,
        messages: req.messages,
        thinking: { type: 'enabled' },
        ...(req.effort ? { reasoning_effort: req.effort } : {}),
        ...(req.temperature !== undefined && temperatureSupported ? { temperature: req.temperature } : {}),
        max_tokens: maxTokens,
        ...(useFormat ? { response_format: { type: 'json_object' } } : {}),
      };
      const timeout = AbortSignal.timeout(opts.timeoutMs);
      const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;

      let status = 0;
      let json: any = null;
      try {
        const res = await fetch(opts.baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${opts.apiKey}` },
          body: JSON.stringify(payload),
          signal,
        });
        status = res.status;
        try {
          json = await res.json();
        } catch {
          json = null;
        }
      } catch (e) {
        if (req.signal?.aborted) throw new ApiError('CANCELLED', '已取消', 0);
        // 超时不重试：一次调用已经等了很久，再等一次只会让用户更久看不到结果
        if (timeout.aborted) {
          throw new ApiError('TIMEOUT', '模型响应超时', 504, '模型可能正忙，请稍后重试。');
        }
        log(`网络错误：${e instanceof Error ? e.message : String(e)}`);
        if (attempts < 2) {
          await sleep(500);
          continue;
        }
        throw new ApiError('UPSTREAM', '无法连接模型服务', 502, '请稍后重试；如果持续出现，请站长检查服务器网络与 ZHIPU_BASE_URL 配置。');
      }

      if (status >= 200 && status < 300) {
        const picked = pickText(json);
        const u = json?.usage;
        last = {
          ...picked,
          usage: u ? { promptTokens: Number(u.prompt_tokens) || 0, completionTokens: Number(u.completion_tokens) || 0 } : undefined,
        };
        break;
      }

      const upstream = String(json?.error?.message ?? json?.message ?? '').slice(0, 300);
      // 个别网关不支持 response_format：自动退回纯文本，本次不计入重试次数
      if (status === 400 && useFormat && /response_format/i.test(upstream)) {
        log('接口不支持 response_format，改为纯文本返回后再解析');
        formatSupported = false;
        useFormat = false;
        plainFallback = true;
        attempts--;
        continue;
      }
      if (status === 400 && req.temperature !== undefined && temperatureSupported && /temperature|top_p/i.test(upstream)) {
        log('接口不接受 temperature，去掉后重发');
        temperatureSupported = false;
        attempts--;
        continue;
      }
      if (status === 401 || status === 403) {
        throw new ApiError('AUTH', '智谱 API Key 无效或已过期', 502, '请站长检查服务端的 ZHIPU_API_KEY。');
      }
      if (status === 404 || (status === 400 && /model/i.test(upstream))) {
        throw new ApiError('MODEL', `模型不可用（${opts.model}）`, 502, '请站长在服务端 .env 里把 GLM_MODEL 设为一个可用的多模态模型。');
      }
      if (status === 413) {
        throw new ApiError('TOO_LARGE', '图片体积超过了模型接口的上限', 413, '请减少单张图片的大小或数量后重试。');
      }
      log(`HTTP ${status}：${upstream || '模型服务没有返回说明'}`);
      if (retryable(status) && attempts < 2) {
        await sleep(400 * attempts + 200);
        continue;
      }
      if (status === 429) {
        throw new ApiError('UPSTREAM', '模型服务限流', 503, '接口并发或额度已达上限，请一两分钟后再试。');
      }
      throw new ApiError(
        'UPSTREAM',
        status >= 500 ? '模型服务暂时没有响应' : '模型服务拒绝了这次请求',
        502,
        status >= 500 ? '请稍后重试；如果持续出现，请站长检查接口额度。' : `请站长查看服务端日志（模型：${opts.model}）。`,
      );
    }

    const out: ChatResult = {
      text: last?.text ?? '',
      finish: last?.finish ?? '',
      elapsedMs: Date.now() - started,
      attempts,
      plainFallback,
      ...(last?.usage ? { usage: last.usage } : {}),
    };
    log(
      `完成：${Math.round(out.elapsedMs)}ms，${out.text.length} 字，finish=${out.finish || '?'}${out.usage ? `，tokens ${out.usage.promptTokens}+${out.usage.completionTokens}` : ''}${out.attempts > 1 ? `，重试 ${out.attempts - 1} 次` : ''}${plainFallback ? '，已退回纯文本' : ''}`,
    );
    return out;
  }

  /** 调用并解析成 JSON；输出被截断时加倍 max_tokens 重试一次 */
  async function chatJson<T>(req: ChatRequest, log: Logger = quiet): Promise<{ data: T; raw: ChatResult }> {
    const maxTokens = req.maxTokens ?? 8192;
    const first = await chat(req, log);
    const parsed = extractJson(first.text);
    if (parsed !== null && typeof parsed === 'object') {
      return { data: parsed as T, raw: first };
    }
    // 空回复或解析失败：多半是输出被截断或夹了解释性文字，加大额度再要一次
    if (maxTokens < 32768) {
      log('回复不是完整 JSON，加大 max_tokens 重试一次');
      const second = await chat({ ...req, maxTokens: Math.min(32768, maxTokens * 2) }, log);
      const again = extractJson(second.text);
      if (again !== null && typeof again === 'object') {
        return { data: again as T, raw: { ...second, attempts: first.attempts + second.attempts } };
      }
    }
    throw new ApiError('UPSTREAM', '模型没有返回可解析的结果', 502, '请稍后重试；换了截图内容通常就能恢复。');
  }

  return { chat, chatJson };
}

export type Zhipu = ReturnType<typeof createZhipu>;
