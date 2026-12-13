/**
 * 前后端共享的数据契约。
 * 服务端负责产出并归一化 Report，浏览器端只消费归一化后的结构。
 */

export type Mode = 'highlight' | 'roast';
export type Ratio = '3:4' | '9:16';

/** 11 套版式 */
export type LayoutId =
  | 'magazine-cover'
  | 'giant-number'
  | 'repeat-type'
  | 'swiss-diandian'
  | 'klein-minimal'
  | 'cover-route'
  | 'geek-matrix'
  | 'ranking-editorial'
  | 'split-contrast'
  | 'timeline-blocks'
  | 'identity-manifesto';

/** 主题配色（纸、白、曜石黑、朋克米白、朋克黑、朱砂红、荧光绿黑、信号黄、克莱因蓝、暖纸书卷） */
export type PaletteId =
  | 'paper'
  | 'white'
  | 'obsidian'
  | 'cream'
  | 'black'
  | 'red'
  | 'terminal'
  | 'sun'
  | 'blue'
  | 'book';

export type Role = 'cover' | 'slice' | 'easter' | 'peak' | 'share';
export type Chapter = 1 | 2 | 3 | 4 | 5;

export type Category =
  | 'music'
  | 'travel'
  | 'finance'
  | 'health'
  | 'geek'
  | 'creation'
  | 'game'
  | 'reading'
  | 'screen'
  | 'photo'
  | 'life'
  | 'other';

/** 隐私护盾可过滤的话题 */
export type Topic = 'finance' | 'health' | 'family';

export type SeriesKind = 'months' | 'hours' | 'ranking' | 'heatmap' | 'route';

export interface Fact {
  id: string;
  imageId: string;
  platform: string;
  category: Category;
  label: string;
  value: string;
  unit: string;
  /** 可解析出的数值；非数值型事实为 null */
  number: number | null;
  tags: string[];
}

export interface SeriesPoint {
  k: string;
  v: number;
  note?: string;
}

export interface Series {
  id: string;
  imageId: string;
  kind: SeriesKind;
  name: string;
  unit: string;
  points: SeriesPoint[];
}

export type ImageStatus = 'read' | 'duplicate' | 'failed' | 'unread';

export interface SourceImage {
  id: string;
  index: number;
  name: string;
  /** 缩略图（小尺寸 data URL），仅用于溯源抽屉展示 */
  thumb: string;
  platform: string;
  category: Category;
  period: string;
  summary: string;
  status: ImageStatus;
  duplicateOf?: string;
}

export interface PosterStat {
  value: string;
  unit: string;
  label: string;
  factId?: string;
}

export interface PosterItem {
  id: string;
  label: string;
  value: string;
  unit: string;
  factId?: string;
}

/** 单一模式下的文案 */
export interface Copy {
  kicker: string;
  title: string;
  sub: string;
  tags: string[];
  /** 与 items 对齐的逐条点评 */
  notes: string[];
}

/** 一张海报：数据共用，高光 / 锐评两套文案并存，切换模式不重新请求模型 */
export interface Poster {
  id: string;
  role: Role;
  chapter: Chapter;
  category: Category;
  layout: LayoutId;
  palette: PaletteId;
  /** 页脚角标，如「来源 · GitHub & 网易云音乐」 */
  source: string;
  topics: Topic[];
  factIds: string[];
  stat?: PosterStat;
  items?: PosterItem[];
  /**
   * 引用报告中的结构化序列（月度 / 小时 / 榜单 / 热力 / 航线），图表直接渲染原始数据。
   * 首个为主序列；跨平台彩蛋页可以引用多条同 kind 的序列做并置。
   */
  seriesIds: string[];
  /** repeat-type 与 split-contrast 使用的短语 / 连接词 */
  echo?: string;
  hl: Copy;
  rs: Copy;
}

export interface Insight {
  id: string;
  kind: 'contrast' | 'echo';
  title: string;
  platforms: string[];
  factIds: string[];
  hl: string;
  rs: string;
}

export interface AuditIssue {
  posterId: string;
  /** 未能对应到截图原始数据的数字 */
  tokens: string[];
}

export interface ReportMeta {
  sample?: boolean;
  mock?: boolean;
  model?: string;
  durationMs?: number;
  maskedCount: number;
  platformCount: number;
  imageCount: number;
  factCount: number;
  duplicateCount: number;
}

export interface Report {
  id: string;
  year: number;
  /** 页眉署名 */
  owner: string;
  createdAt: string;
  note: string;
  images: SourceImage[];
  facts: Fact[];
  series: Series[];
  insights: Insight[];
  /** 年度双面主题词 */
  theme: { hl: string; rs: string };
  posters: Poster[];
  /** 数字溯源审计：每张海报引用了多少条真实数据、是否有对不上的数字 */
  audit: {
    checked: number;
    /** 每张海报核对通过的数据条数 */
    grounded: Record<string, number>;
    issues: AuditIssue[];
  };
  meta: ReportMeta;
}

/** 画布尺寸：海报按逻辑尺寸排版，导出时 2 倍栅格化 */
export const RATIOS: Record<Ratio, { w: number; h: number; outW: number; outH: number; label: string }> = {
  '3:4': { w: 720, h: 960, outW: 1440, outH: 1920, label: '3:4 · 1440×1920 · 小红书' },
  '9:16': { w: 540, h: 960, outW: 1080, outH: 1920, label: '9:16 · 1080×1920 · 朋友圈' },
};
