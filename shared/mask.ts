/**
 * 自动脱敏：手机号、身份证号、银行卡号、订单号、邮箱。
 * 服务端在模型输出后执行一次，浏览器端在归一化时再执行一次（双保险）。
 *
 * 实现要点：全部规则合并成一条主正则，单趟从左到右扫描，
 * 每个片段只会被一条规则命中一次——先脱敏的结果不会被后面的规则再打一遍码。
 */

export interface MaskCounter {
  n: number;
}

type Rule = {
  name: string;
  re: RegExp;
  /** 返回替换文本；返回 null 表示校验不通过，保留原文 */
  fn: (m: RegExpExecArray) => string | null;
};

const masked = (s: string, head: number, tail: number) => {
  const mid = '*'.repeat(Math.max(4, s.length - head - tail));
  return s.slice(0, head) + mid + s.slice(s.length - tail);
};

/** 结构化编号规则（可直接匹配文本，也用于给「关键词后面的值」打码） */
const NUMERIC: Rule[] = [
  {
    name: 'email',
    re: /(?<![\w.+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w.-])/g,
    fn: (m) => {
      const at = m[0].indexOf('@');
      return m[0].slice(0, 2) + '***' + m[0].slice(at);
    },
  },
  {
    // 身份证：6 位地区 + 合法出生日期 + 3 位顺序 + 校验位
    name: 'id',
    re: /(?<![\dA-Za-z])[1-9]\d{5}(?:18|19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?![\dA-Za-z])/g,
    fn: (m) => m[0].slice(0, 6) + '********' + m[0].slice(14),
  },
  {
    name: 'phone',
    re: /(?<![\dA-Za-z])(?:1[3-9]\d{9})(?![\dA-Za-z])/g,
    fn: (m) => m[0].slice(0, 3) + '****' + m[0].slice(7),
  },
  {
    name: 'landline',
    re: /(?<![\dA-Za-z])(?:0\d{2,3}[ -]?\d{7,8})(?![\dA-Za-z])/g,
    fn: (m) => {
      const d = m[0].replace(/\D/g, '');
      return d.slice(0, 3) + '****' + d.slice(-4);
    },
  },
  {
    // 银行卡：16—19 位，四位一组，可用空格或短横分隔，也可以连写
    name: 'bank',
    re: /(?<![\dA-Za-z,.:/-])(?:\d{4}(?:[ -]?\d{4}){3}(?:[ -]?\d{1,3})?)(?![\dA-Za-z:.])/g,
    fn: (m) => {
      const d = m[0].replace(/\D/g, '');
      if (d.length < 16 || d.length > 19) return null;
      return d.slice(0, 4) + ' **** **** ' + d.slice(-4);
    },
  },
  {
    // 订单号等长数字串（12 位及以上）；带千分位 / 小数点的统计数字不受影响
    name: 'long',
    re: /(?<![\d.,:/\-%])[1-9]\d{11,}(?![\d.,:/\-%])/g,
    fn: (m) => m[0].slice(0, 4) + '****' + m[0].slice(-4),
  },
];

const KEYWORD_RE =
  /(?<kw>订单号|订单编号|交易号|交易单号|交易流水号|流水号|取票码|票号|运单号|快递单号|手机号|手机号码|联系电话|联系方式|身份证号|身份证号码|身份证|银行卡号|银行卡|卡号)(?<kwsuf>号码)?\s*[:：#]?\s*(?<kwval>[^\s，,。；;、|（）()【】\[\]{}\\*]{3,32}(?:[ -]\d{3,4}){0,5})/g;

const KEYWORD: Rule = {
  name: 'keyword',
  re: KEYWORD_RE,
  fn: (m) => {
    const v = m.groups?.kwval ?? '';
    if (!v) return null;
    // 值本身是结构化编号时，沿用对应规则得到更易读的结果
    // 连写的长数字优先按订单号处理，带分隔符的才优先按银行卡处理
    const order = /[ -]/.test(v)
      ? NUMERIC
      : [...NUMERIC.filter((r) => r.name !== 'bank'), NUMERIC.find((r) => r.name === 'bank')!];
    let inner = v;
    for (const r of order) inner = inner.replace(r.re, (s) => r.fn([s] as unknown as RegExpExecArray) ?? s);
    const out = inner !== v ? inner : v.length > 6 ? v.slice(0, 2) + '***' + v.slice(-2) : '***';
    return (m.groups?.kw ?? '') + (m.groups?.kwsuf ?? '') + ' ' + out;
  },
};

const ALL: Rule[] = [...NUMERIC, KEYWORD];
const MASTER = new RegExp(ALL.map((r) => `(?<${r.name}>${r.re.source})`).join('|'), 'g');

/** 对一段文本执行全部脱敏规则；命中次数累加到计数器 */
export function maskText(input: string, counter?: MaskCounter): string {
  if (!input) return '';
  let out = '';
  let last = 0;
  for (const m of input.matchAll(MASTER)) {
    const at = m.index ?? 0;
    out += input.slice(last, at);
    last = at + m[0].length;
    const rule = ALL.find((r) => m.groups?.[r.name] !== undefined);
    const res = rule ? rule.fn(m) : null;
    if (res === null) out += m[0];
    else {
      if (counter && res !== m[0]) counter.n += 1;
      out += res;
    }
  }
  return out + input.slice(last);
}

