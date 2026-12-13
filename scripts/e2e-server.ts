/**
 * 服务端全链路自测（不花任何模型额度）。
 *
 * 起一个桩上游（scripts/mock-upstream.ts）和编译后的服务端（dist-server/index.js，
 * 也就是 npm start 跑的那一份），逐个场景发请求并断言：
 * 请求形状、重试与降级、JSON 清洗、补稿、锐评安全兜底、数据溯源、
 * 各种错误码、取消、并发上限、IP 限流、演示兜底、离线演示、静态托管与安全响应头。
 *
 *   npm run build && npm run test:e2e
 */
import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import type { Report } from '../shared/types';
import { buildSampleReport } from '../shared/sample';
import { parseNumber } from '../shared/normalize';
import { unsafeRoast } from '../server/lib/sanitize';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STUB_PORT = 8790;
const stubBase = `http://127.0.0.1:${STUB_PORT}`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Dict = Record<string, any>;
const results: { name: string; ok: boolean; detail: string }[] = [];

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const eq = (got: unknown, want: unknown, label: string) => {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g !== w) throw new Error(`${label}：期望 ${w}，实际 ${g}`);
};

async function test(name: string, fn: () => Promise<string | void>) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail ?? '' });
    console.log(`  ✓ ${name}${detail ? `   ${detail}` : ''}`);
  } catch (e) {
    const detail = e instanceof Error ? e.message : String(e);
    results.push({ name, ok: false, detail });
    console.log(`  ✗ ${name}\n      ${detail.split('\n').join('\n      ')}`);
  }
}

/* ------------------------------------------------------------ 测试图片 */
const JPEG_1PX =
  '/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), out.length - 4);
  return out;
};
/** 一张真实的小 PNG（纯色），颜色随序号变化，保证每张图的内容哈希都不同 */
function png(i: number, w = 48, h = 36): string {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) {
    row[1 + x * 3] = (i * 61) % 256;
    row[2 + x * 3] = (i * 97 + 40) % 256;
    row[3 + x * 3] = (i * 151 + 90) % 256;
  }
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  const file = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${file.toString('base64')}`;
}
const shot = (i: number): Dict => ({ name: `截图 ${i}.png`, dataUrl: png(i), thumb: `data:image/jpeg;base64,${JPEG_1PX}` });

/* ------------------------------------------------------------ 进程与请求 */
async function waitPort(url: string, ms: number, logs: string[]) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return;
    } catch {
      /* 还没起来 */
    }
    await sleep(100);
  }
  throw new Error(`服务没有及时启动（${url}）：\n${logs.join('')}`);
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  await new Promise<void>((resolve) => {
    const force = setTimeout(() => child.kill('SIGKILL'), 4000);
    child.once('exit', () => {
      clearTimeout(force);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

function spawnNode(args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const logs: string[] = [];
  child.stdout.on('data', (d: Buffer) => logs.push(d.toString()));
  child.stderr.on('data', (d: Buffer) => logs.push(d.toString()));
  return { child, logs, text: () => logs.join('') };
}

const getJson = async (url: string, init: RequestInit = {}) => {
  const res = await fetch(url, init);
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { res, status: res.status, body, headers: res.headers };
};
const stubPost = (p: string, body?: unknown) => getJson(`${stubBase}${p}`, { method: 'POST', body: body ? JSON.stringify(body) : '{}' });

interface Server {
  base: string;
  text: () => string;
  stop: () => Promise<void>;
}
async function startServer(port: number, env: Record<string, string>): Promise<Server> {
  const p = spawnNode(['dist-server/index.js'], { ...process.env, LOAD_DOTENV: '0', ...env, PORT: String(port) });
  await waitPort(`http://127.0.0.1:${port}/api/health`, 10_000, p.logs);
  return { base: `http://127.0.0.1:${port}`, text: p.text, stop: () => stop(p.child) };
}

const post = (url: string, body: unknown, raw = false) =>
  getJson(url, {
    method: 'POST',
    headers: { 'Content-Type': raw ? 'text/plain' : 'application/json' },
    body: raw ? String(body) : JSON.stringify(body),
  });

async function waitJob(base: string, id: string, ms = 90_000): Promise<Dict> {
  const until = Date.now() + ms;
  let last: Dict = {};
  while (Date.now() < until) {
    last = (await getJson(`${base}/api/analyze/${id}`)).body;
    if (last?.status !== 'running') return last;
    await sleep(120);
  }
  throw new Error(`任务没有在 ${ms / 1000}s 内结束：${JSON.stringify(last).slice(0, 300)}`);
}

interface Run {
  started: { status: number; body: Dict };
  job: Dict | null;
  calls: Dict[];
  ms: number;
}
let srv: Server;

/** 换 flavor → 清空调用记录 → 上传 n 张截图 → 等任务结束 */
async function scenario(flavor: string, n: number, opts: { failIndex?: number; delay?: number; note?: string; owner?: string; images?: Dict[] } = {}): Promise<Run> {
  await stubPost('/__flavor', { flavor, failIndex: opts.failIndex, delay: opts.delay });
  await stubPost('/__reset');
  const t0 = Date.now();
  const started = await post(`${srv.base}/api/analyze`, {
    images: opts.images ?? Array.from({ length: n }, (_, i) => shot(i + 1)),
    note: opts.note ?? '',
    owner: opts.owner ?? '阿测',
  });
  if (started.status !== 202) return { started, job: null, calls: [], ms: 0 };
  const job = await waitJob(srv.base, started.body.id);
  const calls = (await getJson(`${stubBase}/__calls`)).body.calls as Dict[];
  return { started, job, calls, ms: Date.now() - t0 };
}

const reportOf = (run: Run): Report => {
  assert(run.job?.status === 'done', `任务应当成功，实际：${JSON.stringify(run.job ?? run.started.body).slice(0, 300)}`);
  return run.job.result as Report;
};
const stages = (calls: Dict[]) => calls.map((c) => c.stage);
const roastText = (r: Report) =>
  r.posters.flatMap((p) => [p.rs.kicker, p.rs.title, p.rs.sub, ...p.rs.tags, ...p.rs.notes, ...r.insights.map((x) => x.rs)]);

/** 封面在最前、分享卡在最后、每张海报的数据引用都成立、数字与原始数据完全一致 */
function checkGrounding(r: Report) {
  assert(r.posters.length >= 8 && r.posters.length <= 16, `海报张数应在 8—16，实际 ${r.posters.length}`);
  eq(r.posters[0].role, 'cover', '第一张应当是封面');
  eq(r.posters[r.posters.length - 1].role, 'share', '最后一张应当是分享卡');
  const facts = new Map(r.facts.map((f) => [f.id, f]));
  const series = new Set(r.series.map((s) => s.id));
  for (const p of r.posters) {
    for (const id of p.factIds) assert(facts.has(id), `${p.id} 引用了不存在的数据 ${id}`);
    for (const id of p.seriesIds) assert(series.has(id), `${p.id} 引用了不存在的序列 ${id}`);
    for (const it of [p.stat, ...(p.items ?? [])].filter(Boolean) as { value: string; unit: string; factId?: string; label?: string }[]) {
      if (!it.factId || !facts.has(it.factId)) continue;
      const f = facts.get(it.factId)!;
      // 归一化会把 2140 排成 2,140，所以按数值比较；单位必须逐字一致
      assert(parseNumber(it.value) === parseNumber(f.value) && it.unit === f.unit, `${p.id} 的「${it.label}」写作 ${it.value} ${it.unit}，原始数据是 ${f.value} ${f.unit}`);
    }
  }
  assert(r.audit.issues.length === 0, `有对不上原始数据的数字：${JSON.stringify(r.audit.issues)}`);
}

/* ---------------------------------------------------------------- 主流程 */
async function main() {
  assert(fs.existsSync(path.join(root, 'dist-server/index.js')), '没有找到 dist-server/index.js，请先执行 npm run build');

  const stub = spawnNode(['--import', 'tsx', 'scripts/mock-upstream.ts', '--port', String(STUB_PORT)], process.env);
  try {
    await waitPort(`${stubBase}/__calls`, 15_000, stub.logs);
    console.log('\n桩上游已启动\n');

    /* ============================ 实例一：接桩上游，正常配置 ============================ */
    srv = await startServer(8791, {
      ZHIPU_API_KEY: 'stub-key',
      ZHIPU_BASE_URL: `${stubBase}/v1/chat/completions`,
      ANALYZE_RATE_MAX: '1000',
      GLM_TIMEOUT_MS: '10_000',
      ANALYZE_JOB_TIMEOUT_MS: '90_000',
    });
    console.log('── 接口与请求形状');

    await test('健康检查如实反映配置', async () => {
      const { status, body, headers } = await getJson(`${srv.base}/api/health`);
      eq(status, 200, '状态码');
      const { ok, configured, mock, model, maxImages, ...rest } = body;
      eq([ok, configured, mock, model, maxImages], [true, true, false, 'glm-5.4', 20], '返回内容');
      eq(Object.keys(rest), [], '不应返回多余字段');
      eq(headers.get('cache-control'), 'no-store', '接口不缓存');
      eq(headers.get('x-content-type-options'), 'no-sniff', 'nosniff');
      assert(!headers.get('x-powered-by'), '不应暴露框架信息');
      assert(!JSON.stringify(body).includes('stub-key'), '任何接口都不能带出 API Key');
      return 'configured=true · mock=false';
    });

    let okRun: Run | null = null;
    await test('6 张截图完整跑通：请求形状符合智谱多模态接口', async () => {
      okRun = await scenario('ok', 6, { note: '今年换了城市', owner: '阿测' });
      const r = reportOf(okRun);
      assert(okRun.job?.mock !== true, '真实分析不应带 mock 标记');
      eq(r.meta.model, 'glm-5.4', '模型名');
      eq([r.owner, r.note], ['阿测', '今年换了城市'], '署名与补充说明应当原样进入报告');
      eq(r.images.length, 6, '截图数');
      assert(r.images.every((im) => im.status === 'read' && im.thumb.startsWith('data:image/jpeg')), '每张截图都应读到，并保留缩略图');
      assert(!r.facts.some((f) => f.label.includes('不存在的截图')), '指向不存在截图的数据应当被丢弃');
      assert(!r.series.some((s) => s.kind === ('pie' as never)), '类型不合法的序列应当被丢弃');
      eq(r.insights.map((x) => x.id), ['x1'], '引用了不存在数据的洞察应当被丢弃');
      checkGrounding(r);

      const ext = okRun.calls.filter((c) => c.stage === 'extract');
      eq(ext.map((c) => c.indices), [[1, 2, 3, 4], [5, 6]], '每批最多 4 张');
      for (const c of ext) {
        eq(c.images, c.indices.length, '图片数量');
        eq(c.imageMimes, ['image/png'], '图片应以 Base64 Data URL 放进 image_url');
        assert(c.imageBytes > 100 * c.images, '图片内容应当真的发给了上游');
        eq([c.model, c.thinking, c.effort, c.temperature, c.hasFormat, c.maxTokens], ['glm-5.4', 'enabled', 'low', 0.2, true, 8192], '誊录阶段参数');
      }
      const write = okRun.calls.filter((c) => c.stage === 'write');
      eq(write.length, 1, '撰稿调用次数');
      eq([write[0].effort, write[0].temperature, write[0].maxTokens], ['high', undefined, 16384], '撰稿阶段参数（采样用接口默认值）');
      eq(stages(okRun.calls).filter((s) => s === 'topup').length, 0, '张数够时不应补稿');
      // 真实模型出现过的三种小毛病，都在服务端被顺手收拾干净
      assert(r.posters.some((p) => p.hl.title.includes('2,140')), '文案里的整数应当统一成 2,140 这样的写法');
      assert(!r.posters.some((p) => [...p.hl.notes, ...p.rs.notes].some((n) => /洞察\s*x\d/i.test(n))), '内部编号不应出现在海报备注里');
      assert(r.posters.some((p) => p.hl.sub.includes('凌晨0到3点')), '时间区间应原样保留');
      return `${r.posters.length} 张海报 · ${r.meta.factCount} 条数据 · ${okRun.calls.length} 次模型调用 · ${okRun.ms}ms`;
    });

    await test('同一张截图传两遍只读一次，并标记为重复', async () => {
      const [a, b, c] = [shot(1), shot(2), shot(3)];
      const run = await scenario('ok', 0, { images: [a, b, a, b, c] });
      const r = reportOf(run);
      eq(r.images.map((im) => im.status), ['read', 'read', 'duplicate', 'duplicate', 'read'], '重复截图的状态');
      eq(run.calls.filter((x) => x.stage === 'extract').map((x) => x.indices), [[1, 2, 5]], '重复的截图不应再发给模型');
      eq(r.meta.duplicateCount, 2, '重复计数');
    });

    await test('只传一张也能出结果', async () => {
      const r = reportOf(await scenario('ok', 1));
      assert(r.posters.length >= 1, '至少一张海报');
      return `${r.posters.length} 张海报`;
    });

    console.log('\n── 上游的各种脾气（重试与降级）');

    await test('回复裹在 Markdown 代码块里：能取出 JSON', async () => `${reportOf(await scenario('fence', 5)).posters.length} 张海报`);

    await test('上游不支持 response_format：退回纯文本后重发', async () => {
      const run = await scenario('nofmt', 5);
      reportOf(run);
      // 两批截图并发读取，各自会先吃一轮 400；之后的每次调用都不应再带 response_format
      const rejected = run.calls.filter((c) => c.status === 400);
      assert(rejected.length >= 1 && rejected.every((c) => c.hasFormat && c.stage === 'extract'), '只有最先发出的读取请求会带着 response_format 被拒');
      const ok = run.calls.filter((c) => c.status === 200);
      assert(ok.length >= 4 && ok.every((c) => !c.hasFormat), '之后所有成功的调用都不应再带 response_format');
      assert(srv.text().includes('接口不支持 response_format'), '服务端日志应记录这次降级');
      return `被拒 ${rejected.length} 次后全部改为纯文本`;
    });

    await test('上游偶发 500 / 断开连接：自动重试后成功', async () => {
      const run = await scenario('flaky', 6);
      reportOf(run);
      const failed = run.calls.filter((c) => c.status !== 200);
      eq(failed.map((c) => c.status).sort(), [0, 500], '桩上游应制造一次断开与一次 500');
      return `${run.calls.length} 次调用`;
    });

    await test('撰稿输出被截断：加倍 max_tokens 重新取一次', async () => {
      const write = (await scenario('truncated', 5)).calls.filter((c) => c.stage === 'write');
      eq(write.map((c) => c.maxTokens), [16384, 32768], '第二次应把 max_tokens 翻倍');
    });

    await test('主稿张数不足：自动补稿到 8 张以上', async () => {
      const run = await scenario('short', 6);
      const r = reportOf(run);
      const top = run.calls.find((c) => c.stage === 'topup');
      assert(top, '应当调用一次补稿');
      assert(r.posters.length >= 8, `补稿后应不少于 8 张，实际 ${r.posters.length}`);
      checkGrounding(r);
      return `补了 ${top ? 3 : 0} 张，共 ${r.posters.length} 张`;
    });

    await test('誊录回复能解析但没有任何数据：自动重读一次', async () => {
      const run = await scenario('blank', 3);
      const r = reportOf(run);
      assert(r.images.every((im) => im.status === 'read'), '重读后每张截图都应读到');
      eq(run.calls.filter((c) => c.stage === 'extract').length, 2, '应当正好重读一次');
      return `${r.facts.length} 条数据`;
    });

    await test('整批截图读取失败：跳过这批，其余照常出结果', async () => {
      const r = reportOf(await scenario('deadbatch', 6, { failIndex: 2 }));
      eq(r.images.map((im) => im.status), ['failed', 'failed', 'failed', 'failed', 'read', 'read'], '前 4 张应当被跳过');
      assert(srv.text().includes('已跳过'), '日志应说明跳过了几张');
      return `${r.posters.length} 张海报`;
    });

    console.log('\n── 锐评红线');

    await test('越界的锐评与洞察全部被拦下', async () => {
      const run = await scenario('unsafe', 6);
      const r = reportOf(run);
      const all = roastText(r);
      assert(all.every((t) => !unsafeRoast(t)), `仍有越界文案：${all.filter((t) => unsafeRoast(t)).join(' | ')}`);
      assert(!JSON.stringify(r).includes('抑郁症'), '不应出现心理疾病字样');
      assert(srv.text().includes('越过了红线'), '日志应记录拦截');
      return '3 句锐评退回高光稿 · 1 条洞察丢弃';
    });

    console.log('\n── 错误码');

    const expectError = async (name: string, flavor: string, code: string) =>
      test(name, async () => {
        const run = await scenario(flavor, 3);
        eq(run.job?.status, 'error', '任务状态');
        eq(run.job?.error?.code, code, '错误码');
        assert(run.job?.error?.message && run.job.error.message.length > 4, '应带有用户能看懂的说明');
      });
    await expectError('Key 无效 → AUTH', 'auth', 'AUTH');
    await expectError('上游限流 → UPSTREAM', 'ratelimit', 'UPSTREAM');
    await expectError('上游返回的不是 JSON → UPSTREAM', 'garbage', 'UPSTREAM');
    await expectError('截图里读不出年度数据 → EMPTY', 'empty', 'EMPTY');

    console.log('\n── 进度、取消与并发');

    await test('四个阶段的文案逐字正确，进度只增不减', async () => {
      await stubPost('/__flavor', { flavor: 'slow', delay: 450 });
      await stubPost('/__reset');
      const { body } = await post(`${srv.base}/api/analyze`, { images: Array.from({ length: 5 }, (_, i) => shot(i + 1)), note: '', owner: '' });
      const seen = new Set<string>();
      let last = -1;
      let lastStep = 0;
      let lastRead = 0;
      for (;;) {
        const job = (await getJson(`${srv.base}/api/analyze/${body.id}`)).body;
        seen.add(job.stepText);
        assert(job.progress >= last - 1e-9, `进度不应回退：${last} → ${job.progress}`);
        assert(job.step >= lastStep && job.read.done >= lastRead, '阶段与已读张数不应回退');
        last = job.progress;
        lastStep = job.step;
        lastRead = job.read.done;
        if (job.status !== 'running') break;
        await sleep(60);
      }
      eq([...seen].sort(), ['正在读取截图中的数字与时间轴…', '正在交叉比对跨平台隐藏暗线…', '正在撰写主编高光稿与 AI 锐评稿…', '正在执行瑞士网格排版与防溢出检查…'].sort(), '四个阶段的文案');
      eq(last, 1, '结束时进度为 1');
    });

    await test('分析途中取消', async () => {
      await stubPost('/__flavor', { flavor: 'slow', delay: 4000 });
      await stubPost('/__reset');
      const { body } = await post(`${srv.base}/api/analyze`, { images: [shot(1)], note: '', owner: '' });
      await sleep(300);
      const del = await getJson(`${srv.base}/api/analyze/${body.id}`, { method: 'DELETE' });
      eq([del.status, del.body], [200, { ok: true }], '取消接口');
      const job = await waitJob(srv.base, body.id);
      eq([job.status, job.error?.code], ['error', 'CANCELLED'], '任务应以 CANCELLED 结束');
      const after = await new Promise((r) => setTimeout(r, 8500)).then(async () => (await getJson(`${srv.base}/api/analyze/${body.id}`)).body);
      eq(after.status, 'error', '取消后即使上游稍后返回，任务也不应变成 done');
    });

    console.log('\n── 入参校验');

    const bad = async (name: string, body: unknown, status: number, code: string, raw = false) =>
      test(name, async () => {
        const r = await post(`${srv.base}/api/analyze`, body, raw);
        eq([r.status, r.body?.error?.code], [status, code], '状态码与错误码');
      });
    await bad('一张图都没有 → 400', { images: [], note: '', owner: '' }, 400, 'BAD_REQUEST');
    await bad('超过 20 张 → 400', { images: Array.from({ length: 21 }, (_, i) => shot(i)), note: '', owner: '' }, 400, 'BAD_REQUEST');
    await bad('WEBP 不是智谱支持的格式 → 400', { images: [{ name: 'a', dataUrl: `data:image/webp;base64,${JPEG_1PX}` }], note: '', owner: '' }, 400, 'BAD_REQUEST');
    await bad('伪装成图片的 SVG → 400', { images: [{ name: 'a', dataUrl: 'data:image/svg+xml;base64,PHN2Zy8+' }], note: '', owner: '' }, 400, 'BAD_REQUEST');
    await bad('单张超过 5MB → 413', { images: [{ name: 'big', dataUrl: `data:image/png;base64,${'A'.repeat(6_100_000)}` }], note: '', owner: '' }, 413, 'TOO_LARGE');
    await bad('请求体不是 JSON → 400', '这不是 JSON', 400, 'BAD_REQUEST', true);

    await test('不存在的接口与任务 → 404 JSON', async () => {
      const a = await getJson(`${srv.base}/api/nothing`);
      eq([a.status, a.body?.error?.code], [404, 'NOT_FOUND'], '未知接口');
      const b = await getJson(`${srv.base}/api/analyze/not-a-job`);
      eq([b.status, b.body?.error?.code], [404, 'NOT_FOUND'], '未知任务');
      const c = await getJson(`${srv.base}/api/analyze/not-a-job`, { method: 'DELETE' });
      eq(c.status, 404, '取消未知任务');
    });

    await test('生产静态托管：首页、哈希资源、SPA 回退、安全响应头', async () => {
      const home = await getJson(`${srv.base}/`, { headers: { Accept: 'text/html' } });
      eq(home.status, 200, '首页状态码');
      assert((home.headers.get('content-type') ?? '').includes('text/html'), '首页应是 HTML');
      assert((home.headers.get('content-security-policy') ?? '').includes("default-src 'self'"), '应带 CSP');
      eq(home.headers.get('cache-control'), 'no-cache', '入口文件不缓存');
      // 外置盘上会有 macOS 的 ._ 文件，静态服务对它们一律拒绝，这里只取真实资源
      const assets = fs.existsSync(path.join(root, 'dist/assets'))
        ? fs.readdirSync(path.join(root, 'dist/assets')).filter((f) => !f.startsWith('.'))
        : [];
      assert(assets.length > 0, 'dist/assets 里应有构建产物');
      const asset = await getJson(`${srv.base}/assets/${assets[0]}`);
      eq(asset.status, 200, '资源状态码');
      assert((asset.headers.get('cache-control') ?? '').includes('immutable'), '哈希资源应永久缓存');
      const spa = await getJson(`${srv.base}/studio/anything`, { headers: { Accept: 'text/html' } });
      eq(spa.status, 200, '单页应用回退');
      const dot = await getJson(`${srv.base}/.env`, { headers: { Accept: 'text/html' } });
      eq(dot.status, 404, '点开头的文件不应被回退成首页');
      return `${assets.length} 个资源文件`;
    });

    await srv.stop();

    /* ============================ 实例二：没配 Key，关闭演示兜底 ============================ */
    console.log('\n── 没有配置 Key（ANALYZE_FALLBACK=0）');
    srv = await startServer(8792, { ZHIPU_API_KEY: '', ANALYZE_FALLBACK: '0', ANALYZE_RATE_MAX: '2' });
    await test('健康检查如实说明未配置', async () => {
      const { body } = await getJson(`${srv.base}/api/health`);
      eq([body.configured, body.mock], [false, false], 'configured / mock');
    });
    await test('上传分析 → 503 NO_API_KEY，并给出配置方法', async () => {
      const r = await post(`${srv.base}/api/analyze`, { images: [shot(1)], note: '', owner: '' });
      eq([r.status, r.body?.error?.code], [503, 'NO_API_KEY'], '状态码与错误码');
      assert(String(r.body?.error?.hint).includes('ZHIPU_API_KEY'), '提示里应说明配置方法');
    });
    await test('同一 IP 超过次数 → 429 RATE', async () => {
      const r = await post(`${srv.base}/api/analyze`, { images: [shot(1)], note: '', owner: '' });
      eq(r.status, 503, '第 2 次仍进入处理');
      const third = await post(`${srv.base}/api/analyze`, { images: [shot(1)], note: '', owner: '' });
      eq([third.status, third.body?.error?.code], [429, 'RATE'], '第 3 次应被限流');
      assert(String(third.body?.error?.hint).includes('2 次'), '提示里应写明上限');
      const health = await getJson(`${srv.base}/api/health`);
      eq(health.status, 200, '限流不影响健康检查');
    });
    await srv.stop();

    /* ============================ 实例三：没配 Key，开演示兜底 ============================ */
    console.log('\n── 没有配置 Key，启用演示兜底（默认）');
    srv = await startServer(8792, { ZHIPU_API_KEY: '' });
    await test('上传分析改为离线演示，结果带 mock 标记', async () => {
      const { body } = await getJson(`${srv.base}/api/health`);
      eq([body.configured, body.mock], [false, true], 'configured / mock');
      await stubPost('/__reset');
      const run = await scenario('ok', 3);
      const job = run.job ?? {};
      eq(job.status, 'done', '任务状态');
      eq(job.mock, true, '进度里应带 mock 标记');
      eq([...new Set((job.seen ?? []).map((x: Dict) => x.platform))], ['演示 · 未读取'], '不应把样本的平台名安到用户的截图上');
      const r = job.result as Report;
      eq([r.meta.mock, r.meta.model, r.posters.length], [true, 'mock', 12], '结果应是内置样本');
      assert(r.note.startsWith('（离线演示模式'), '备注里应说明是演示数据');
      // 结果就是那一份内置样本：海报、数据、缩略图都原样，不掺入用户上传的截图
      const sample = buildSampleReport();
      eq(r.posters.map((p) => p.id), sample.posters.map((p) => p.id), '海报应与内置样本完全一致');
      eq(r.images.map((im) => im.thumb), sample.images.map((im) => im.thumb), '样本缩略图');
      const calls = (await getJson(`${stubBase}/__calls`)).body.calls;
      eq(calls.length, 0, '演示模式不应调用任何模型');
      return `${run.ms}ms`;
    });
    await srv.stop();

    /* ============================ 实例四：ANALYZE_MOCK=1 ============================ */
    console.log('\n── 强制离线演示（ANALYZE_MOCK=1）');
    srv = await startServer(8792, { ZHIPU_API_KEY: 'stub-key', ANALYZE_MOCK: '1', ZHIPU_BASE_URL: `${stubBase}/v1/chat/completions` });
    await test('配了 Key 也不调用模型', async () => {
      const { body } = await getJson(`${srv.base}/api/health`);
      eq([body.configured, body.mock], [true, true], 'configured / mock');
      await stubPost('/__reset');
      const run = await scenario('ok', 2);
      eq(run.job?.result?.meta?.mock, true, '结果带 mock 标记');
      eq((await getJson(`${stubBase}/__calls`)).body.calls.length, 0, '不应调用模型');
    });
    await srv.stop();

    /* ============================ 实例五：并发上限 1 ============================ */
    console.log('\n── 并发上限（ANALYZE_CONCURRENCY=1）');
    srv = await startServer(8792, {
      ZHIPU_API_KEY: 'stub-key',
      ZHIPU_BASE_URL: `${stubBase}/v1/chat/completions`,
      ANALYZE_CONCURRENCY: '1',
      GLM_TIMEOUT_MS: '10_000',
    });
    await test('正忙时第二个请求得到 503 BUSY，而不是排队干等', async () => {
      await stubPost('/__flavor', { flavor: 'slow', delay: 2500 });
      await stubPost('/__reset');
      const first = await post(`${srv.base}/api/analyze`, { images: [shot(1)], note: '', owner: '' });
      eq(first.status, 202, '第一个任务应被接受');
      const second = await post(`${srv.base}/api/analyze`, { images: [shot(2)], note: '', owner: '' });
      eq([second.status, second.body?.error?.code], [503, 'BUSY'], '第二个任务应被拒绝');
      await waitJob(srv.base, first.body.id);
      const third = await post(`${srv.base}/api/analyze`, { images: [shot(3)], note: '', owner: '' });
      eq(third.status, 202, '第一个结束后应恢复接受');
      await waitJob(srv.base, third.body.id);
    });
    await srv.stop();
    srv = null as unknown as Server;
  } finally {
    await stop(stub.child);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${failed.length ? '✗' : '✓'} 服务端全链路自测：${results.length - failed.length}/${results.length} 通过\n`);
  if (failed.length) {
    for (const f of failed) console.log(`  ✗ ${f.name}\n      ${f.detail}`);
    process.exitCode = 1;
  }
}

main().catch((e: unknown) => {
  console.error('\n自测没能跑完：', e instanceof Error ? e.stack ?? e.message : e);
  process.exitCode = 1;
});
