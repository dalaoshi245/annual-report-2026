/**
 * 文案安全兜底。提示词已经在源头约束了模型，这里是落到工程上的最后一道闸：
 *   1. 去掉 emoji、颜文字与 Markdown 符号——海报由真实文字排版，这些符号只会变成乱码或廉价装饰；
 *   2. 锐评一旦出现心理疾病推断、低俗辱骂、人身攻击，对应句子整句退回高光稿。
 *      「绝不捏造、绝不人身攻击、绝不推断心理疾病」不能只靠提示词的口头承诺；
 *   3. 文案长度软上限：超长句在标点处截断，避免版式为了塞下文字把字号缩得看不清。
 */

const CJK = /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF\u3040-\u30FF]/;

/** emoji 及其修饰符（肤色、变体选择符、零宽连接符、旗帜、键帽） */
const EMOJI = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}\u{FE0F}\u{200D}\u{E0020}-\u{E007F}\u{20E3}]+/gu;
/** 颜文字里连着出现的箭头、几何形状与装饰符号 */
const KAOMOJI = /[\u2190-\u21FF\u25A0-\u25FF\u2600-\u26FF]{2,}/gu;
/** Markdown 强调符与话题标签（# 前面是空白或开头才算标签，避免误伤 C#） */
const MARKUP = /(^|[\s（(，。；：！？])#[\w\u4E00-\u9FFF]+|\*\*|__|``?|~~/g;
/** 行首的列表符号与标题井号 */
const LEADING = /^\s*(?:[-–—•·]|#+|[>*_]{1,3})\s+/gm;

/**
 * 不得出现在锐评里的词：心理疾病与精神障碍的名称、低俗辱骂、针对人的贬损。
 * 命中任意一个，对应句子直接退回高光稿。
 */
const UNSAFE =
  /抑郁症|抑郁倾向|抑郁状态|焦虑症|焦虑障碍|躁郁|双相|人格障碍|精神分裂|精神病|精神失常|自闭症|孤独症|多动症|注意力缺陷|强迫症|恐惧症|惊恐障碍|进食障碍|厌食症|暴食症|创伤后应激|PTSD|心理变态|反社会人格|偏执狂|受虐狂|施虐狂|性无能|阳痿|神经病|疯子|傻逼|傻B|傻比|煞笔|脑残|智障|弱智|脑瘫|白痴|低能|废物|没用的东西|垃圾|去死|不得好死|狗东西|贱人|贱货|婊|妈的|他妈|尼玛|你妈|滚蛋|滚开|脑子进水|丑八怪|死胖子|肥猪|矮矬穷|屌丝|普信|舔狗|渣男|渣女|绿茶|捞女|拜金|妈宝|扶弟魔|剩女|光棍|单身狗|穷鬼/g;

const CLOSERS = /^[，。；：！？、,.;:!?)）」』]/;
const CLAUSE = /[，。；：！？、,.;:!?]/;

/** 清掉 emoji、颜文字、Markdown 与多余空白 */
export function cleanText(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string') return '';
  return v
    .normalize('NFC')
    .replace(EMOJI, '')
    .replace(KAOMOJI, '')
    .replace(MARKUP, '$1')
    .replace(LEADING, '')
    .replace(/([^\s])[ \t]*\n+[ \t]*([^\s])/g, (_, a: string, b: string) => (CJK.test(a) || CJK.test(b) ? `${a}${b}` : `${a} ${b}`))
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

/** 截断到 max 个字符以内：优先断在分句标点处，不留半截话，也不留行尾逗号 */
export function clip(text: string, max: number): string {
  const chars = Array.from(text);
  if (chars.length <= max) return text;
  // 截断处之后刚好是收尾标点：把它带上，读起来是一句完整的话
  if (CLOSERS.test(chars[max] ?? '')) {
    return chars
      .slice(0, max + 1)
      .join('')
      .replace(/[，、；：,;:\s]+$/, '');
  }
  // 退到最近的一个分句标点之后
  for (let i = max - 1; i >= Math.floor(max * 0.5); i--) {
    if (CLAUSE.test(chars[i])) return chars.slice(0, i + 1).join('').replace(/[，、；：,;:]+$/, '');
  }
  return `${chars.slice(0, max).join('')}…`;
}

/** 文案里没加千分位的整数（1,873），与数据卡上的写法保持一致；年份不动 */
export function formatNumbers(text: string): string {
  return text.replace(/(?<![\d.,:\w])\d{4,}(?:\.\d+)?/g, (m) => {
    const [int, frac] = m.split('.');
    const n = Number(int);
    if (n >= 1900 && n <= 2099 && !frac) return m;
    return int.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (frac ? `.${frac}` : '');
  });
}

/** 模型偶尔会把内部编号写进备注（「跨平台洞察 x1」），印在海报上没有意义 */
const INTERNAL_REF = /^(?:跨平台)?洞察\s*x\d+$|^x\d+$/i;

export interface CopyLimits {
  kicker: number;
  title: number;
  sub: number;
  tag: number;
  note: number;
}

export interface PlainCopy {
  kicker: string;
  title: string;
  sub: string;
  tags: string[];
  notes: string[];
}

const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);

/** 把模型给的文案对象整理成干净的五项结构 */
export function cleanCopy(v: unknown, lim: CopyLimits): PlainCopy {
  const o = v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  return {
    kicker: clip(formatNumbers(cleanText(o.kicker ?? o.label)), lim.kicker),
    title: clip(formatNumbers(cleanText(o.title)), lim.title),
    sub: clip(formatNumbers(cleanText(o.sub ?? o.subtitle)), lim.sub),
    tags: listOf(o.tags).map((t) => clip(formatNumbers(cleanText(t)), lim.tag)).filter(Boolean),
    notes: listOf(o.notes)
      .map((n) => clip(formatNumbers(cleanText(n)), lim.note))
      .filter((n) => n && !INTERNAL_REF.test(n)),
  };
}

/** 命中锐评红线时返回命中的词，否则返回 null */
export function unsafeRoast(text: string): string | null {
  const m = UNSAFE.exec(text);
  UNSAFE.lastIndex = 0;
  return m ? m[0] : null;
}
