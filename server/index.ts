/**
 * 服务端入口（Express 5）。
 *
 * 开发：Vite（5173）把 /api 代理到这里的 8787；
 * 生产：本服务同时提供 /api 与 dist/ 里的前端静态文件（npm run build && npm start）。
 *
 * API（与浏览器端 src/lib/api.ts 一一对应）：
 *   GET    /api/health        是否可用、是否配置了 Key、是否处于离线演示
 *   POST   /api/analyze       发起分析，立即返回任务号（202）
 *   GET    /api/analyze/:id   轮询进度 / 取回结果
 *   DELETE /api/analyze/:id   取消
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { MAX_IMAGES } from '../shared/constants';
import { loadConfig, loadDotEnv } from './lib/config';
import { ApiError, NO_KEY_HINT, toApiError } from './lib/errors';
import { JobStore } from './lib/jobs';
import { hashOf, runAnalysis, runMock, type AnalyzeInput, type InputImage } from './lib/pipeline';
import { cleanText, clip } from './lib/sanitize';
import { createZhipu } from './lib/zhipu';

const ts = () => new Date().toLocaleTimeString('zh-CN', { hour12: false });
const log = (msg: string) => console.log(`[${ts()}] ${msg}`);

// LOAD_DOTENV=0 时完全不读 .env（部署平台直接注入环境变量、自测脚本隔离本机配置时使用）
if (process.env.LOAD_DOTENV !== '0') loadDotEnv(process.cwd());
const cfg = loadConfig();

const llm = createZhipu({ apiKey: cfg.apiKey, baseUrl: cfg.baseUrl, model: cfg.model, timeoutMs: cfg.callTimeoutMs });
const store = new JobStore(cfg.concurrency, cfg.jobTtlMs, log);

/** 上传分析是否完全不调用模型 */
const demoAlways = cfg.mock || (!cfg.apiKey && cfg.fallback);
/** 这台服务能否产出真实分析（首页据此提示「未配置 Key」） */
const configured = !!cfg.apiKey;

const app = express();
app.disable('x-powered-by');
// 只有部署在反向代理后面才信任代理头，否则任何人都能伪造 X-Forwarded-For 绕过限流
app.set('trust proxy', cfg.trustProxy ? 1 : false);

/* ---------------------------------------------------------------- 安全响应头 */
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'no-sniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  // 接口响应里带有用户的截图缩略图与分析结果，任何一层缓存都不该留存
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
});

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' data:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

/* -------------------------------------------------------------------- 限流 */
const rateLimited = (message: string, hint: string) => (_req: Request, res: Response) => {
  res.status(429).json({ error: { code: 'RATE', message, hint } });
};
// 轮询接口本身很轻，但要防止脚本把接口打满
const apiLimiter = rateLimit({
  windowMs: 60_000,
  limit: 600,
  handler: rateLimited('请求有点频繁', '请稍等几秒再试。'),
});
// 发起分析要消耗模型额度：按访客 IP 严格限制（离线演示不花额度，放宽 5 倍）
const analyzeMax = demoAlways ? cfg.rateMax * 5 : cfg.rateMax;
const analyzeLimiter = rateLimit({
  windowMs: 10 * 60_000,
  limit: analyzeMax,
  handler: rateLimited('操作有点频繁', `为了保护接口额度，同一网络每 10 分钟最多发起 ${analyzeMax} 次分析，请稍后再试。`),
});

/* ---------------------------------------------------------------- 请求校验 */
const DATA_URL = /^data:(image\/(?:png|jpeg));base64,([A-Za-z0-9+/=]+)$/;
const THUMB_URL = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
/** 智谱接口单张图片上限 5MB；浏览器端已经压到长边 1440px，正常远低于此 */
const MAX_IMAGE_BYTES = 4_500_000;
const MAX_THUMB_CHARS = 400_000;

function readImages(body: unknown): InputImage[] {
  const list = body && typeof body === 'object' ? (body as { images?: unknown }).images : undefined;
  if (!Array.isArray(list) || !list.length) throw new ApiError('BAD_REQUEST', '请至少上传一张截图', 400);
  if (list.length > cfg.maxImages) throw new ApiError('BAD_REQUEST', `一次最多上传 ${cfg.maxImages} 张截图`, 400);
  return list.map((raw, i) => {
    const o = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const dataUrl = typeof o.dataUrl === 'string' ? o.dataUrl : '';
    const m = DATA_URL.exec(dataUrl);
    if (!m) throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张图片无法读取（只接受 JPG / PNG）`, 400);
    const payload = m[2];
    const bytes = Math.floor((payload.length * 3) / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0);
    if (bytes < 64) throw new ApiError('BAD_REQUEST', `第 ${i + 1} 张图片是空的`, 400);
    if (bytes > MAX_IMAGE_BYTES) {
      throw new ApiError('TOO_LARGE', `第 ${i + 1} 张图片超过 5MB`, 413, '请换一张更小的截图，或裁掉无关部分后再上传。');
    }
    const thumb = typeof o.thumb === 'string' && o.thumb.length < MAX_THUMB_CHARS && THUMB_URL.test(o.thumb) ? o.thumb : '';
    return {
      index: i + 1,
      name: clip(cleanText(o.name), 60) || `截图 ${i + 1}`,
      dataUrl,
      thumb,
      mime: m[1] === 'image/png' ? 'image/png' : 'image/jpeg',
      bytes,
      hash: hashOf(dataUrl),
    };
  });
}

/* -------------------------------------------------------------------- 接口 */
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, configured, model: cfg.model, mock: demoAlways, maxImages: cfg.maxImages });
});

app.use('/api', apiLimiter);

app.post('/api/analyze', analyzeLimiter, express.json({ limit: '64mb', type: 'application/json' }), (req, res) => {
  if (!configured && !cfg.fallback) throw new ApiError('NO_API_KEY', '这台服务还没有配置智谱 API Key', 503, NO_KEY_HINT);
  const images = readImages(req.body);
  // 并发已满时直接告诉用户，不让请求排队干等
  if (store.isFull) throw new ApiError('BUSY', '服务器正忙', 503, '当前排队的分析较多，请等一两分钟再试。');
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const job = store.create({ read: { done: 0, total: images.length }, mock: demoAlways });
  const input: AnalyzeInput = {
    id: job.id,
    images,
    note: clip(cleanText(body.note), 300),
    owner: clip(cleanText(body.owner), 24),
    model: cfg.model,
  };
  const kb = Math.round(images.reduce((n, im) => n + im.bytes, 0) / 1024);
  log(`开始分析 ${job.id.slice(0, 8)}：${images.length} 张截图，共 ${kb}KB${demoAlways ? '（离线演示）' : ''}`);

  // Key 配错了（AUTH / MODEL）时如实报错，不偷偷换成示例数据：站长需要知道该去修 Key
  store.start(job, cfg.jobTimeoutMs, (ctx) => (demoAlways ? runMock(input, ctx) : runAnalysis(llm, cfg, input, ctx)));
  res.status(202).json({ id: job.id });
});

app.get('/api/analyze/:id', (req, res) => {
  const job = store.snapshot(req.params.id);
  if (!job) throw new ApiError('NOT_FOUND', '这个分析任务不存在或已过期', 404, '请重新发起分析。');
  res.json(job);
});

app.delete('/api/analyze/:id', (req, res) => {
  if (!store.cancel(req.params.id)) throw new ApiError('NOT_FOUND', '这个分析任务不存在或已过期', 404);
  res.json({ ok: true });
});

app.use('/api', (_req, _res, next) => next(new ApiError('NOT_FOUND', '接口不存在', 404)));

/* ------------------------------------------------------- 生产：托管前端静态文件 */
const indexHtml = path.join(cfg.distDir, 'index.html');
const hasWeb = fs.existsSync(indexHtml);
if (hasWeb) {
  app.use(
    express.static(cfg.distDir, {
      index: false,
      dotfiles: 'deny',
      setHeaders(res, filePath) {
        // 带内容哈希的资源可以永久缓存；入口文件每次都要重新确认
        res.setHeader('Cache-Control', path.basename(path.dirname(filePath)) === 'assets' ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    }),
  );
  // 单页应用：除 /api、真实存在的文件、点开头的文件和带扩展名的路径外，其余都回到 index.html
  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!req.accepts('html') || path.extname(req.path) || /\/\./.test(req.path)) return next();
    res.setHeader('Content-Security-Policy', CSP);
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtml);
  });
  // 其余路径（带扩展名却不存在、点开头的文件等）如实返回 404，不回退成首页
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    res.status(404).type('text/plain; charset=utf-8').send('404 · 这个页面不存在');
  });
} else {
  app.get('/', (_req, res) =>
    res
      .type('text/plain; charset=utf-8')
      .send('个人年度总结 · 2026 双面画册 —— API 正在运行。\n前端页面请用 `npm run dev`（Vite 5173）访问，或先执行 `npm run build` 再重启本服务。\n'),
  );
}

/* ---------------------------------------------------------------- 统一错误处理 */
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  const e = err as { type?: string; status?: number; message?: string } | null;
  if (e?.type === 'entity.too.large' || e?.status === 413) {
    res.status(413).json({ error: { code: 'TOO_LARGE', message: '上传的图片总大小超过了上限', hint: `一次最多 ${MAX_IMAGES} 张；请减少图片数量后重试。` } });
    return;
  }
  if (e?.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'BAD_REQUEST', message: '请求内容不是合法的 JSON' } });
    return;
  }
  const api = toApiError(err);
  if (api.code === 'UNKNOWN') log(`未处理的服务端错误：${api.message}`);
  else if (api.status >= 500) log(`请求失败：${api.code} ${api.message}`);
  res.status(api.status >= 400 && api.status < 600 ? api.status : 500).json({
    error: {
      code: api.code,
      message: api.code === 'UNKNOWN' ? '服务端出现未预期的错误，请稍后重试' : api.message,
      ...(api.hint ? { hint: api.hint } : {}),
    },
  });
});

/* ---------------------------------------------------------------------- 启动 */
const server = app.listen(cfg.port, process.env.HOST ?? '::', () => {
  console.log('');
  console.log('  个人年度总结 · 2026 双面画册');
  console.log(`  服务地址   http://localhost${cfg.port === 80 ? '' : `:${cfg.port}`}`);
  console.log(`  前端       ${hasWeb ? '已托管 dist/（生产模式）' : '未找到 dist/，当前只提供 API（开发请用 npm run dev）'}`);
  console.log(`  智谱模型   ${cfg.model}`);
  if (cfg.mock) {
    console.log(`  运行模式   离线演示（ANALYZE_MOCK=1）：不调用模型，上传分析返回内置示例数据${cfg.apiKey ? '。已配置的 Key 不会被使用' : ''}`);
  } else if (demoAlways) {
    console.log('  API Key    未配置。已启用演示兜底：上传分析不调用模型，返回内置示例数据');
    console.log('             配置方法：在 .env 里设置 ZHIPU_API_KEY 后重启（设 ANALYZE_FALLBACK=0 可改为直接拒绝）');
  } else {
    console.log('  API Key    已从环境变量 ZHIPU_API_KEY 读取');
  }
  console.log(`  限流       每 IP 10 分钟 ${analyzeMax} 次分析 · 同时运行 ${cfg.concurrency} 个任务${cfg.trustProxy ? ' · 信任反向代理' : ''}`);
  console.log('');
});

let closing = false;
const shutdown = (signal: string) => {
  if (closing) return;
  closing = true;
  log(`收到 ${signal}，正在关闭…`);
  store.close();
  server.close(() => process.exit(0));
  // 端口迟迟关不掉（多半是还有长连接）时强制退出
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (e) => log(`未处理的 Promise 异常：${e instanceof Error ? e.message : String(e)}`));
