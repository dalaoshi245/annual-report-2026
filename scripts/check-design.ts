/**
 * 设计系统静态校验（不需要浏览器）：每套配色的语义色位是否满足各自的对比度约束。
 *   npx tsx scripts/check-design.ts
 */
import { PALETTE, TEXT_MIN, contrast, verifyPalettes } from '../src/engine/palettes';
import { PALETTE_IDS } from '../shared/constants';

const bad = verifyPalettes();
const rows = PALETTE_IDS.map((id) => {
  const p = PALETTE[id];
  return `${id.padEnd(10)} body/bg ${contrast(p.body, p.bg).toFixed(1).padStart(5)}  ink/bg ${contrast(p.ink, p.bg).toFixed(1).padStart(5)}  onBlock/block ${contrast(p.onBlock, p.block).toFixed(1).padStart(5)}  onAccent/accent ${contrast(p.onAccent, p.accent).toFixed(1).padStart(5)}  onHot/hot ${contrast(p.onHot, p.hot).toFixed(1).padStart(5)}`;
});
console.log(`配色 ${PALETTE_IDS.length} 套，正文色位要求 ≥ ${TEXT_MIN}，大字号 ≥ 3\n\n${rows.join('\n')}`);
if (bad.length) {
  console.error(`\n${bad.length} 项未达标：\n  ${bad.join('\n  ')}`);
  process.exit(1);
}
console.log('\n全部色位达标');
