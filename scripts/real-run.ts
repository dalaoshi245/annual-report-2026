/**
 * 用真实截图跑一次完整分析（会消耗模型额度），实时打印进度与结果摘要。
 *
 *   npm start                                  # 另开一个终端先把服务跑起来
 *   npm run test:real -- a.png b.png c.jpg
 *
 * 可选环境变量：API_BASE（默认 http://127.0.0.1:8787）、OWNER（署名）、NOTE（补充说明）
 * 结果会另存一份 JSON 到 tmp/real-run/，方便逐字核对文案与数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Category, Report } from '../shared/types';
import { CATEGORY_LABEL, ROLE_LABEL } from '../shared/constants';
import { unsafeRoast } from '../server/lib/sanitize';

type Dict = Record<string, any>;
const base = (process.env.API_BASE ?? 'http://127.0.0.1:8787').replace(/\/$/, '');
const files = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!files.length) {
  console.error('用法：npm run test:real -- <图片路径…>（JPG / PNG，1—20 张）');
  process.exit(1);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kb = (n: number) => `${Math.max(1, Math.round(n / 1024))}KB`;

/** 按文件头判断类型：只认 JPG 与 PNG（智谱接口也只收这两种） */
function toDataUrl(file: string): string {
  const buf = fs.readFileSync(file);
  const isPng = buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  if (!isPng && !isJpg) throw new Error(`${file} 不是 JPG / PNG。请先转成这两种格式（网页里上传会自动转换）`);
  return `data:${isPng ? 'image/png' : 'image/jpeg'};base64,${buf.toString('base64')}`;
}

const line = (s = '') => process.stdout.write(s);

async function main() {
  const images = files.map((file) => ({ name: path.basename(file), dataUrl: toDataUrl(file) }));
  const health = (await (await fetch(`${base}/api/health`)).json()) as Dict;
  console.log(`\n服务 ${base} · 模型 ${health.model} · ${health.mock ? '离线演示（不会调用模型）' : '真实分析'}\n`);
  console.log(`上传 ${images.length} 张截图，共 ${kb(images.reduce((n, im) => n + im.dataUrl.length * 0.75, 0))}`);

  const res = await fetch(`${base}/api/analyze`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ images, note: process.env.NOTE ?? '', owner: process.env.OWNER ?? '' }),
  });
  const started = (await res.json()) as Dict;
  if (!res.ok) {
    console.error(`\n发起失败（${res.status}）${started?.error?.code ?? ''}：${started?.error?.message ?? ''}\n${started?.error?.hint ?? ''}`);
    process.exit(1);
  }

  const t0 = Date.now();
  let last = '';
  let job: Dict;
  for (;;) {
    await sleep(1000);
    job = (await (await fetch(`${base}/api/analyze/${started.id}`)).json()) as Dict;
    const text = `${Math.round(job.progress * 100).toString().padStart(3)}%  ${job.stepText}${job.stage === 'read' ? `（${job.read.done}/${job.read.total}）` : ''}`;
    if (text !== last) {
      line(`\r\x1b[K[${Math.round((Date.now() - t0) / 1000)}s] ${text}`);
      last = text;
    }
    if (job.status !== 'running') break;
  }
  line('\n');
  const secs = Math.round((Date.now() - t0) / 1000);
  if (job.status === 'error') {
    console.error(`\n分析失败（${job.error?.code}）：${job.error?.message}\n${job.error?.hint ?? ''}\n`);
    process.exit(1);
  }

  const r: Report = job.result;
  const out = path.resolve('tmp/real-run', `report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(r, null, 2));

  console.log(`\n完成，用时 ${secs}s · ${r.posters.length} 张海报 · ${r.meta.factCount} 条数据 · ${r.series.length} 组序列 · ${r.insights.length} 条洞察`);
  console.log(`脱敏 ${r.meta.maskedCount} 处 · 重复 ${r.meta.duplicateCount} 张 · 数字溯源问题 ${r.audit.issues.length} 处 · 模型 ${r.meta.model ?? '-'}\n`);

  console.log('── 截图识别');
  for (const im of r.images) {
    const dup = im.duplicateOf ? ` → 与 ${im.duplicateOf} 重复` : '';
    console.log(`  ${String(im.index).padStart(2)}. [${im.status}${dup}] ${im.platform || '—'} · ${CATEGORY_LABEL[im.category as Category] ?? im.category}  ${im.period ?? ''}`);
    if (im.summary) console.log(`      ${im.summary}`);
  }

  console.log(`\n── 年度主题\n  高光：${r.theme.hl}\n  锐评：${r.theme.rs}`);

  if (r.insights.length) {
    console.log('\n── 跨平台洞察');
    for (const x of r.insights) console.log(`  · ${x.title}（${x.factIds.join(' + ')}）\n      高光：${x.hl}\n      锐评：${x.rs}`);
  }

  console.log('\n── 海报');
  r.posters.forEach((p, i) => {
    const data = [p.stat ? `主数字 ${p.stat.value}${p.stat.unit}` : '', p.items?.length ? `${p.items.length} 条对照` : '', p.seriesIds.length ? `序列 ${p.seriesIds.join(',')}` : '']
      .filter(Boolean)
      .join(' · ');
    console.log(`  ${String(i + 1).padStart(2)}. [${ROLE_LABEL[p.role]}] ${p.layout} · ${p.palette} · 来源 ${p.source}${data ? ` · ${data}` : ''}`);
    console.log(`      高光：${p.hl.title}`);
    console.log(`            ${p.hl.sub}`);
    console.log(`      锐评：${p.rs.title}`);
    console.log(`            ${p.rs.sub}`);
    const bad = [p.rs.title, p.rs.sub, ...p.rs.tags, ...p.rs.notes].filter((t) => unsafeRoast(t));
    if (bad.length) console.log(`      !! 锐评里有越界词：${bad.join(' | ')}`);
  });

  if (r.audit.issues.length) {
    console.log('\n── 对不上原始数据的数字');
    for (const it of r.audit.issues) console.log(`  · ${it.posterId}：${it.tokens.join('、')}`);
  }
  console.log(`\n完整结果：${out}\n`);
}

main().catch((e: unknown) => {
  console.error(`\n没能跑完：${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
