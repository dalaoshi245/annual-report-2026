/**
 * 共享层自检（不需要浏览器，也不需要 API Key）：
 *   npx tsx scripts/selftest.ts
 * 覆盖：脱敏规则、示例数据完整性、数字溯源审计、修正数字后的同步换算。
 */
import { buildSampleReport } from '../shared/sample';
import { maskText, type MaskCounter } from '../shared/mask';
import { normalizeReport, withFactValue, formatValue, parseNumber } from '../shared/normalize';
import { restyleOptions, eligibleLayouts } from '../shared/eligibility';
import { LAYOUT_IDS } from '../shared/constants';
import type { Report } from '../shared/types';

let failed = 0;
const check = (name: string, ok: boolean, detail?: unknown) => {
  if (!ok) failed++;
  console.log(`${ok ? '  ok ' : 'FAIL '} ${name}${!ok && detail !== undefined ? ` → ${JSON.stringify(detail)}` : ''}`);
};

/* ---------- 脱敏 ---------- */
console.log('\n[脱敏]');
const maskCases: [string, string, number][] = [
  ['手机号 13812345678 请备注', '手机号 138****5678 请备注', 1],
  ['联系电话：13800138000', '联系电话 138****8000', 1],
  ['身份证 110101199003071234', '身份证 110101********1234', 1],
  ['银行卡 6222 0212 3456 7890', '银行卡 6222 **** **** 7890', 1],
  ['卡号 6222021234567890123', '卡号 6222****0123', 1],
  ['订单号 2026121108123456', '订单号 2026****3456', 1],
  ['订单号 3850', '订单号 ***', 1],
  ['支付宝交易号 2026121122001234567890', '支付宝交易号 2026****7890', 1],
  ['邮箱 someone@example.com', '邮箱 so***@example.com', 1],
  ['座机 010-12345678', '座机 010****5678', 1],
  ['时间戳 1762777200000', '时间戳 1762****0000', 1],
];
for (const [input, want, n] of maskCases) {
  const c: MaskCounter = { n: 0 };
  const got = maskText(input, c);
  check(input, got === want && c.n === n, { got, count: c.n });
}
const keep: [string, string][] = [
  ['听了 1,056 首歌', '听了 1,056 首歌'],
  ['提交 2,140 次', '提交 2,140 次'],
  ['2026 年度报告', '2026 年度报告'],
  ['航班 CA1832，座位 32A', '航班 CA1832，座位 32A'],
  ['流水 1420 次，里程 13758 步', '流水 1420 次，里程 13758 步'],
  ['占比 31%，时长 48,620 分钟', '占比 31%，时长 48,620 分钟'],
  ['里程 28,900 km，共 18 段', '里程 28,900 km，共 18 段'],
  ['TypeScript 41%', 'TypeScript 41%'],
];
for (const [input, want] of keep) {
  const c: MaskCounter = { n: 0 };
  const got = maskText(input, c);
  check(`不误伤：${input}`, got === want && c.n === 0, { got, count: c.n });
}

/* ---------- 示例数据 ---------- */
console.log('\n[示例数据]');
const report = buildSampleReport();
check('海报数量为 12', report.posters.length === 12, report.posters.length);
check('封面在首位', report.posters[0].role === 'cover' && report.posters[0].layout === 'magazine-cover');
check('分享卡在末位', report.posters.at(-1)?.role === 'share' && report.posters.at(-1)?.layout === 'identity-manifesto');
const layouts = new Set(report.posters.map((p) => p.layout));
check('覆盖全部 11 套版式', layouts.size === LAYOUT_IDS.length, [...layouts]);
check('每张海报都有双面文案', report.posters.every((p) => p.hl.title && p.rs.title && p.hl.title !== p.rs.title));
check('引用的事实都存在', report.posters.every((p) => p.factIds.every((id) => report.facts.some((f) => f.id === id))));
check('引用的序列都存在', report.posters.every((p) => p.seriesIds.every((id) => report.series.some((s) => s.id === id))));
check(
  '选定的版式都满足数据前提',
  report.posters.every((p) => eligibleLayouts(p, p.seriesIds.map((id) => report.series.find((s) => s.id === id)!)).includes(p.layout)),
);
check('每张海报至少能换出 2 版', report.posters.every((p) => restyleOptions(p, []).length >= 2));
check('标注为示例', report.meta.sample === true);
check('平台数 9', report.meta.platformCount === 9, report.meta.platformCount);
check('数据 40 条', report.facts.length === 40, report.facts.length);
check('序列 14 组', report.series.length === 14, report.series.length);
check('审计：零告警', report.audit.issues.length === 0, report.audit.issues);
check('审计：核对过数字', report.audit.checked > 40, report.audit.checked);
check('财务话题可被隐私护盾命中', report.posters.some((p) => p.topics.includes('finance')));
check('健康话题可被隐私护盾命中', report.posters.some((p) => p.topics.includes('health')));

// 样本内部一致性：序列求和应等于对应的汇总事实
const sum = (id: string) => report.series.find((s) => s.id === id)!.points.reduce((a, p) => a + p.v, 0);
const factNum = (id: string) => report.facts.find((f) => f.id === id)!.number;
for (const [sid, fid] of [
  ['s-music-months', 'f-music-mins'],
  ['s-gh-months', 'f-gh-commits'],
  ['s-gh-hours', 'f-gh-commits'],
  ['s-bili-hours', 'f-bili-hours'],
  ['s-bili-months', 'f-bili-uploads'],
  ['s-food-hours', 'f-food-coffee'],
  ['s-air-months', 'f-air-flights'],
  ['s-screen-apps', 'f-screen-total'],
  ['s-steam-rank', 'f-steam-hours'],
  ['s-gh-lang', null],
] as Array<[string, string | null]>) {
  if (fid) check(`序列求和一致：${sid} = ${fid}`, sum(sid) === factNum(fid), [sum(sid), factNum(fid)]);
  else check(`序列求和为 100%：${sid}`, sum(sid) === 100, sum(sid));
}

/* ---------- 溯源审计 ---------- */
console.log('\n[数字溯源审计]');
const messy = normalizeReport({
  images: [{ id: 'i1', platform: 'X', category: 'music', status: 'read' }],
  facts: [{ id: 'f1', imageId: 'i1', label: '听歌数', value: '1056', unit: '首' }],
  posters: [{ role: 'cover', factIds: ['f1'], hl: { title: '你听了 1,056 首' }, rs: { title: '你其实只听了 999 首' } }],
});
check('凭空出现的数字会被标出', messy.audit.issues.length === 1 && messy.audit.issues[0].tokens.includes('999'), messy.audit.issues);
check('千分位写法视为同一数字', !messy.audit.issues[0].tokens.includes('1,056'));

/* ---------- 修正数字 ---------- */
console.log('\n[修正数字后同步]');
let r2: Report = JSON.parse(JSON.stringify(report));
const before = r2.posters.find((p) => p.layout === 'geek-matrix')!;
r2 = withFactValue(r2, 'f-gh-commits', '2231');
const after = r2.posters.find((p) => p.id === before.id)!;
check('事实已更新', r2.facts.find((f) => f.id === 'f-gh-commits')!.value === '2,231');
check('巨型数字已更新', after.stat?.value === '2,231', after.stat?.value);
check('高光稿里的旧值已替换', after.hl.title.includes('2,231') && !after.hl.title.includes('2,140'), after.hl.title);
check('封面导读已更新', r2.posters[0].items?.[0].value === '2,231');
check('未引用该事实的海报不受影响', r2.posters.find((p) => p.layout === 'cover-route')!.hl.title === report.posters.find((p) => p.layout === 'cover-route')!.hl.title);
check('修正后审计仍然干净', r2.audit.issues.length === 0, r2.audit.issues);

/* ---------- 杂项 ---------- */
console.log('\n[格式化]');
check('formatValue(1056)', formatValue('1056') === '1,056', formatValue('1056'));
check('formatValue(2026) 年份不加逗号', formatValue('2026') === '2026');
check('formatValue(31%)', formatValue('31%') === '31%');
check('formatValue(非数值)', formatValue('American Idiot') === 'American Idiot');
check('parseNumber("¥8,940")', parseNumber('¥8,940') === 8940);
check('parseNumber("上海—新加坡") 为 null', parseNumber('上海—新加坡') === null);

console.log(failed ? `\n${failed} 项未通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
