import type { Category, Chapter, LayoutId, PaletteId, Role, SeriesKind, Topic } from './types';

export const REPORT_YEAR = 2026;

export const LAYOUTS: { id: LayoutId; name: string; desc: string }[] = [
  { id: 'magazine-cover', name: '特刊封面版', desc: '刊头 + 封面标题 + 封面导读' },
  { id: 'giant-number', name: '巨型数字冲击版', desc: '核心数字占据画面主体' },
  { id: 'repeat-type', name: '解构重复排印版', desc: '短语连续叠印，次数穿插' },
  { id: 'swiss-diandian', name: '瑞士画报波普点阵版', desc: '硬描边 + 实体硬阴影 + 半调点阵' },
  { id: 'klein-minimal', name: '克莱因蓝纯净极简版', desc: '纯白画布 + 曜石黑 + 蓝色轨迹' },
  { id: 'cover-route', name: '航线城市坐标版', desc: '机场三字码 + 航线弧 + 登机牌网格' },
  { id: 'geek-matrix', name: '极客代码矩阵版', desc: '贡献热力 + 等宽字 + 时间戳刻度' },
  { id: 'ranking-editorial', name: '杂志榜单长条版', desc: '高对比色块条带排行' },
  { id: 'split-contrast', name: '双面反差对撞版', desc: '斜切双色块并置两组数据' },
  { id: 'timeline-blocks', name: '月度色块节奏轴版', desc: '模块化色块构成时间节奏' },
  { id: 'identity-manifesto', name: '年度身份宣言版', desc: '年度身份 + 核心数据 + 标签' },
];

export const LAYOUT_IDS = LAYOUTS.map((l) => l.id);
export const LAYOUT_META = Object.fromEntries(LAYOUTS.map((l) => [l.id, l])) as Record<
  LayoutId,
  (typeof LAYOUTS)[number]
>;

export const PALETTES: { id: PaletteId; name: string }[] = [
  { id: 'paper', name: '暖纸波普' },
  { id: 'white', name: '纯白克莱因' },
  { id: 'obsidian', name: '曜石黑' },
  { id: 'cream', name: '朋克米白' },
  { id: 'black', name: '朋克黑' },
  { id: 'red', name: '朱砂红' },
  { id: 'terminal', name: '荧光绿黑' },
  { id: 'sun', name: '信号黄' },
  { id: 'blue', name: '克莱因蓝' },
  { id: 'book', name: '暖纸书卷' },
];

export const PALETTE_IDS = PALETTES.map((p) => p.id);
export const PALETTE_NAME = Object.fromEntries(PALETTES.map((p) => [p.id, p.name])) as Record<PaletteId, string>;

export const CHAPTERS: Record<Chapter, string> = {
  1: '第一章 · 年度开场封面',
  2: '第二章 · 年度生活与创作切片',
  3: '第三章 · 跨平台隐藏彩蛋',
  4: '第四章 · 年度之最与代表瞬间',
  5: '第五章 · 年度收尾与身份分享',
};

export const ROLE_LABEL: Record<Role, string> = {
  cover: '封面',
  slice: '切片',
  easter: '彩蛋',
  peak: '年度之最',
  share: '分享卡',
};

export const CATEGORY_LABEL: Record<Category, string> = {
  music: '音乐',
  travel: '出行',
  finance: '消费',
  health: '运动健康',
  geek: '极客代码',
  creation: '创作',
  game: '游戏',
  reading: '阅读',
  screen: '屏幕时间',
  photo: '相册',
  life: '生活',
  other: '其他',
};

export const CATEGORY_IDS = Object.keys(CATEGORY_LABEL) as Category[];

export const TOPIC_LABEL: Record<Topic, string> = {
  finance: '隐藏财务',
  health: '隐藏健康',
  family: '隐藏家庭/隐私',
};

export const SERIES_KINDS: SeriesKind[] = ['months', 'hours', 'ranking', 'heatmap', 'route'];

export const SERIES_UNIT: Record<SeriesKind, string> = {
  months: 'month',
  hours: 'hour',
  ranking: 'rank',
  heatmap: 'level',
  route: 'trip',
};

/** 用户上传的 1—20 张；单次视觉调用最多读取的张数 */
export const MIN_IMAGES = 1;
export const MAX_IMAGES = 20;
export const VISION_BATCH = 4;

export const MIN_POSTERS = 8;
export const MAX_POSTERS = 16;
