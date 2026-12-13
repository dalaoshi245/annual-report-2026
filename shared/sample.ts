/**
 * 内置示例：「科技博主 2026 年度双面样本」
 * 12 张海报，覆盖 9 个平台、40 条数据、14 组序列，以及 3 条跨平台隐藏关联。
 * 这份数据是手工编写的演示样本，不是任何人的真实记录；界面会明确标注「示例演示模式」。
 * 它与真实生成走完全相同的归一化路径，所以换版式、切换双面、导出等行为与真实结果一致。
 */
import type { Category, Report, SeriesKind } from './types';
import { normalizeReport } from './normalize';

export const SAMPLE_ID = 'sample-tech-blogger-2026';
export const SAMPLE_TITLE = '科技博主 2026 年度双面样本';

type FactRow = [id: string, label: string, value: string, unit: string, tags?: string[]];
type Point = [string, number, string?];
type SeriesRow = [id: string, kind: SeriesKind, name: string, unit: string, points: Point[]];

interface SampleImage {
  id: string;
  platform: string;
  category: Category;
  period: string;
  summary: string;
  facts: FactRow[];
  series: SeriesRow[];
}

const MONTHS = Array.from({ length: 12 }, (_, i) => `${i + 1}月`);

// 52 周的贡献等级，再展开成逐日等级（确定性伪随机），得到一张疏密自然的示例热力图
const HEAT_WEEKS = [2, 2, 2, 2, 2, 1, 2, 3, 4, 4, 4, 4, 4, 3, 3, 3, 3, 3, 3, 0, 3, 2, 2, 2, 3, 2, 2, 2, 2, 2, 2, 3, 0, 3, 3, 3, 3, 3, 3, 2, 1, 2, 2, 2, 2, 2, 1, 2, 1, 1, 1, 1];
const HEAT_DAYS: Point[] = HEAT_WEEKS.flatMap((level, w) => {
  let seed = w * 7919 + 13;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  return Array.from({ length: 7 }, (_, d) => {
    const drop = (rnd() < 0.3 ? 1 : 0) + (d >= 5 && rnd() < 0.6 ? 1 : 0);
    const day: Point = [`D${w * 7 + d + 1}`, level === 0 ? 0 : Math.max(1, Math.min(4, level - drop))];
    return day;
  });
});
const HOURS = Array.from({ length: 24 }, (_, i) => String(i));
const monthPoints = (vals: number[]): Point[] => MONTHS.map((m, i) => [m, vals[i]]);
const hourPoints = (vals: number[]): Point[] => HOURS.map((h, i) => [h, vals[i]]);

const IMAGES: SampleImage[] = [
  {
    id: 'img-music',
    platform: '网易云音乐',
    category: 'music',
    period: '2026 年度听歌报告',
    summary: '年度听歌报告总览页：听歌数、音乐人数、时长，以及年度单曲与播放次数。',
    facts: [
      ['f-music-songs', '年度听歌数', '1056', '首', ['top']],
      ['f-music-artists', '听过的音乐人', '457', '位'],
      ['f-music-mins', '年度听歌时长', '48620', '分钟'],
      ['f-music-song', '年度单曲', 'American Idiot', '· Green Day', ['top']],
      ['f-music-plays', '年度单曲播放次数', '174', '次', ['top']],
      ['f-music-night', '凌晨 0—2 点听歌占比', '31', '%', ['night']],
    ],
    series: [
      [
        's-music-artists',
        'ranking',
        '年度艺人',
        '次播放',
        [
          ['万能青年旅店', 12034],
          ['Green Day', 11872],
          ['窦靖童', 6310],
          ['Radiohead', 5944],
          ['坂本龙一', 3208],
        ],
      ],
      ['s-music-months', 'months', '月度听歌时长', '分钟', monthPoints([3420, 3010, 5660, 4180, 3980, 3310, 3640, 4220, 5120, 4780, 4310, 2990])],
    ],
  },
  {
    id: 'img-github',
    platform: 'GitHub',
    category: 'geek',
    period: '2026 年度贡献',
    summary: '贡献热力图、语言占比与年度统计：提交数、连续天数、凌晨提交的夜晚数。',
    facts: [
      ['f-gh-commits', '年度提交', '2140', '次', ['top']],
      ['f-gh-late', '凌晨 1 点提交的夜晚', '68', '个', ['night']],
      ['f-gh-streak', '最长连续提交', '47', '天', ['streak']],
      ['f-gh-repos', '活跃仓库', '18', '个'],
      ['f-gh-stars', '收到 Star', '1286', '个'],
    ],
    series: [
      ['s-gh-heat', 'heatmap', '日度贡献等级', '级', HEAT_DAYS],
      [
        's-gh-lang',
        'ranking',
        '语言占比',
        '%',
        [
          ['TypeScript', 41],
          ['Python', 27],
          ['Rust', 14],
          ['CSS', 9],
          ['Shell', 6],
          ['其他', 3],
        ],
      ],
      ['s-gh-months', 'months', '月度提交', '次', monthPoints([132, 148, 316, 226, 198, 171, 160, 189, 214, 176, 121, 89])],
      [
        's-gh-hours',
        'hours',
        '提交时段分布',
        '次',
        hourPoints([124, 141, 46, 18, 6, 2, 1, 3, 9, 38, 96, 112, 54, 88, 131, 142, 118, 76, 31, 44, 129, 196, 243, 292]),
      ],
    ],
  },
  {
    id: 'img-bili',
    platform: '哔哩哔哩',
    category: 'creation',
    period: '2026 创作中心年度数据',
    summary: '创作中心年度数据：投稿数、播放量、观看时长，以及深夜时段占比与投稿播放榜。',
    facts: [
      ['f-bili-uploads', '年度投稿', '23', '条', ['top']],
      ['f-bili-views', '总播放量', '312000', '次', ['top']],
      ['f-bili-videos', '观看视频数', '1893', '个'],
      ['f-bili-hours', '年度观看时长', '1224', '小时'],
      ['f-bili-night', '23 点—2 点观看时长', '486', '小时', ['night']],
      ['f-bili-fans', '年度新增粉丝', '3672', '人'],
    ],
    series: [
      [
        's-bili-rank',
        'ranking',
        '年度投稿播放量',
        '次播放',
        [
          ['我把一年的截图排成了一本杂志', 86400],
          ['凌晨一点的终端：我的 2026 开发日常', 52100],
          ['给年度报告写一个排版引擎', 47300],
          ['年度报告模型横评', 39800],
          ['Vlog：在杭州写代码的一周', 28600],
        ],
      ],
      ['s-bili-months', 'months', '月度投稿', '条', monthPoints([1, 2, 4, 3, 2, 2, 1, 2, 2, 1, 2, 1])],
      [
        's-bili-hours',
        'hours',
        '观看时段分布',
        '小时',
        hourPoints([142, 104, 72, 8, 2, 1, 3, 9, 22, 31, 28, 26, 58, 34, 27, 24, 26, 38, 51, 62, 78, 96, 114, 168]),
      ],
    ],
  },
  {
    id: 'img-air',
    platform: '航旅纵横',
    category: 'travel',
    period: '2026 飞行年报',
    summary: '飞行年报：航段数、里程、到访城市，以及各机场起降次数。',
    facts: [
      ['f-air-flights', '年度飞行航段', '18', '段', ['top']],
      ['f-air-miles', '航段里程合计', '28900', 'km'],
      ['f-air-cities', '到访城市', '7', '座'],
      ['f-air-longest', '最长航程', '上海—新加坡', '3810 km'],
    ],
    series: [
      [
        's-air-route',
        'route',
        '机场起降次数',
        '次',
        [
          ['PEK', 14, '北京'],
          ['SZX', 6, '深圳'],
          ['HGH', 6, '杭州'],
          ['SHA', 4, '上海'],
          ['CTU', 2, '成都'],
          ['XMN', 2, '厦门'],
          ['SIN', 2, '新加坡'],
        ],
      ],
      ['s-air-months', 'months', '月度飞行航段', '段', monthPoints([1, 1, 2, 1, 1, 1, 1, 2, 1, 2, 1, 4])],
    ],
  },
  {
    id: 'img-food',
    platform: '美团 / 饿了么',
    category: 'finance',
    period: '2026 年度外卖账单',
    summary: '外卖年度账单：订单数、消费金额、咖啡类订单与下单时段分布。',
    facts: [
      ['f-food-orders', '年度外卖订单', '143', '单', ['top']],
      ['f-food-coffee', '咖啡类订单', '217', '杯', ['top']],
      ['f-food-spend', '年度外卖消费', '8940', '元', ['money']],
      ['f-food-night', '23 点后下单', '61', '单', ['night']],
      ['f-food-store', '年度最常点', '瑞幸咖啡（园区店）', ''],
    ],
    series: [
      [
        's-food-hours',
        'hours',
        '咖啡下单时段',
        '杯',
        hourPoints([5, 3, 1, 0, 0, 0, 2, 6, 14, 24, 19, 9, 7, 13, 17, 12, 8, 4, 3, 5, 8, 10, 11, 36]),
      ],
    ],
  },
  {
    id: 'img-keep',
    platform: 'Keep',
    category: 'health',
    period: '2026 运动年报',
    summary: '运动年报：训练次数、运动时长，以及立下的「早起运动」目标次数。',
    facts: [
      ['f-keep-workouts', '年度训练次数', '9', '次', ['top']],
      ['f-keep-mins', '年度运动时长', '342', '分钟'],
      ['f-keep-goals', '设定「早起运动」目标', '52', '次', ['goal']],
      ['f-keep-streak', '最长连续训练', '3', '天', ['streak']],
    ],
    series: [],
  },
  {
    id: 'img-screen',
    platform: '屏幕使用时间',
    category: 'screen',
    period: '2026 年度',
    summary: '手机屏幕使用时间年度汇总：日均与全年时长、深夜拿起次数、App 使用时长榜。',
    facts: [
      ['f-screen-avg', '日均屏幕时间', '462', '分钟', ['top']],
      ['f-screen-total', '年度屏幕时间', '2810', '小时', ['top']],
      ['f-screen-night', '23 点后拿起手机', '1120', '次', ['night']],
    ],
    series: [
      [
        's-screen-apps',
        'ranking',
        'App 使用时长',
        '小时',
        [
          ['微信', 986],
          ['哔哩哔哩', 612],
          ['Safari', 304],
          ['GitHub', 188],
          ['网易云音乐', 172],
          ['其他', 548],
        ],
      ],
    ],
  },
  {
    id: 'img-steam',
    platform: 'Steam',
    category: 'game',
    period: '2026 年度回顾',
    summary: 'Steam 年度回顾：游戏时长、玩过的游戏数、成就与各游戏时长。',
    facts: [
      ['f-steam-hours', '年度游戏时长', '126', '小时', ['top']],
      ['f-steam-games', '玩过的游戏', '17', '款'],
      ['f-steam-ach', '解锁成就', '38', '个'],
    ],
    series: [
      [
        's-steam-rank',
        'ranking',
        '游戏时长',
        '小时',
        [
          ['艾尔登法环', 61],
          ['博德之门 3', 34],
          ['赛博朋克 2077', 19],
          ['其他', 12],
        ],
      ],
    ],
  },
  {
    id: 'img-read',
    platform: '微信读书',
    category: 'reading',
    period: '2026 年度阅读报告',
    summary: '阅读年度报告：阅读时长、读完的书、加入书架的书与摘录数。',
    facts: [
      ['f-read-mins', '年度阅读时长', '6840', '分钟', ['top']],
      ['f-read-done', '读完的书', '3', '本'],
      ['f-read-shelf', '加入书架的书', '27', '本'],
      ['f-read-notes', '写下摘录', '86', '条'],
    ],
    series: [],
  },
];

/* ---------- 示例「截图」缩略图：运行时合成的中性示意卡，不是任何真实 App 的界面 ---------- */
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sampleThumb(img: SampleImage, no: number): string {
  const rows = img.facts
    .filter((f) => /^\d/.test(f[2]))
    .slice(0, 3)
    .map(
      (f, i) => `
  <text x="40" y="${172 + i * 70}" font-family="Helvetica Neue,PingFang SC,Microsoft YaHei,sans-serif" font-size="46" font-weight="800" fill="#121212">${esc(f[2])}<tspan font-size="20" font-weight="500" fill="#5E594F" dx="10">${esc(f[3])}</tspan></text>
  <text x="600" y="${170 + i * 70}" text-anchor="end" font-family="Helvetica Neue,PingFang SC,Microsoft YaHei,sans-serif" font-size="20" fill="#5E594F">${esc(f[1])}</text>`,
    )
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">
  <rect width="640" height="400" fill="#F4F1EA"/>
  <rect width="640" height="76" fill="#121212"/>
  <text x="40" y="50" font-family="Helvetica Neue,PingFang SC,Microsoft YaHei,sans-serif" font-size="26" font-weight="600" fill="#F4F1EA">${esc(img.platform)}</text>
  <text x="600" y="49" text-anchor="end" font-family="Menlo,Consolas,monospace" font-size="16" fill="#A3A9B5">${esc(img.period)}</text>${rows}
  <line x1="40" y1="366" x2="600" y2="366" stroke="#121212" stroke-opacity="0.2"/>
  <text x="40" y="388" font-family="Menlo,Consolas,monospace" font-size="14" fill="#8A857A">IMG_0${no}</text>
  <text x="600" y="388" text-anchor="end" font-family="Menlo,Consolas,monospace" font-size="14" fill="#C4210A">示例合成截图 · 仅用于演示</text>
</svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function buildSampleReport(): Report {
  const images = IMAGES.map((img, i) => ({
    id: img.id,
    index: i + 1,
    name: `${img.platform} · ${img.period}.png`,
    thumb: sampleThumb(img, i + 1),
    platform: img.platform,
    category: img.category,
    period: img.period,
    summary: img.summary,
    status: 'read',
  }));
  const facts = IMAGES.flatMap((img) =>
    img.facts.map(([id, label, value, unit, tags]) => ({ id, imageId: img.id, label, value, unit, tags })),
  );
  const series = IMAGES.flatMap((img) =>
    img.series.map(([id, kind, name, unit, points]) => ({
      id,
      imageId: img.id,
      kind,
      name,
      unit,
      points: points.map(([k, v, note]) => ({ k, v, note })),
    })),
  );

  return normalizeReport(
    {
      owner: '科技博主',
      theme: { highlight: '白日构建，深夜循环。', roast: '咖啡驱动的夜间编译器。' },
      images,
      facts,
      series,
      insights: [
        {
          id: 'x1',
          kind: 'contrast',
          title: 'GitHub 深夜提交 × 网易云深夜听歌',
          platforms: ['GitHub', '网易云音乐'],
          factIds: ['f-gh-late', 'f-music-plays', 'f-music-night'],
          hl: '68 个凌晨一点的提交，背景音是同一首歌。',
          rs: '代码在凌晨一点发芽，耳机里是 American Idiot。',
        },
        {
          id: 'x2',
          kind: 'echo',
          title: '咖啡下单峰值时段 × B 站观看峰值时段',
          platforms: ['美团 / 饿了么', '哔哩哔哩'],
          factIds: ['f-food-night', 'f-bili-night'],
          hl: '两边的数据都停在 23 点。',
          rs: '咖啡负责续命，B 站负责下饭。',
        },
        {
          id: 'x3',
          kind: 'contrast',
          title: 'GitHub 提交量 × Keep 训练量',
          platforms: ['GitHub', 'Keep'],
          factIds: ['f-gh-commits', 'f-keep-workouts'],
          hl: '提交记录按月看是山峰。',
          rs: '提交记录按月看是山峰，运动记录按年看是盆栽。',
        },
      ],
      posters: [
        {
          role: 'cover',
          chapter: 1,
          category: 'other',
          layout: 'magazine-cover',
          palette: 'paper',
          source: 'GitHub & 网易云音乐 & 航旅纵横',
          factIds: ['f-gh-commits', 'f-music-songs', 'f-air-flights', 'f-food-coffee', 'f-screen-total'],
          items: [
            { label: 'GitHub', value: '2140', unit: '次提交', factId: 'f-gh-commits' },
            { label: '网易云音乐', value: '1056', unit: '首歌', factId: 'f-music-songs' },
            { label: '航旅纵横', value: '18', unit: '段航线', factId: 'f-air-flights' },
          ],
          hl: {
            kicker: '个人年度总结 · 跨平台特刊',
            title: '白日构建，深夜循环。',
            sub: '科技博主的 2026：2,140 次提交，1,056 首歌，18 段航线，217 杯咖啡。',
            tags: ['GitHub', '网易云音乐', '哔哩哔哩', '航旅纵横', 'Keep', 'Steam'],
          },
          rs: {
            kicker: '人间清醒版 · 跨平台审计',
            title: '咖啡驱动的夜间编译器。',
            sub: '一年 2,810 小时屏幕时间换来的锐评，每一句都有出处。',
            tags: ['有据可查', '不留情面', '不编数据'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'music',
          layout: 'giant-number',
          palette: 'obsidian',
          source: '网易云音乐',
          factIds: ['f-music-songs', 'f-music-plays', 'f-music-mins', 'f-music-artists'],
          stat: { value: '1056', unit: '首', label: '年度听歌数', factId: 'f-music-songs' },
          hl: {
            kicker: '音乐 · 网易云音乐',
            title: '1,056 首歌里，有一首，你听了 174 次。',
            sub: '全年 48,620 分钟，457 位音乐人。',
            tags: ['年度报告', '听歌'],
          },
          rs: {
            kicker: '音乐 · 网易云音乐',
            title: '1,056 首歌，真正在听的其实就一首。',
            sub: '剩下那些，主要负责撑起「听过 457 位音乐人」的排面。',
            tags: ['曲库很丰富', '耳朵很专一'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'music',
          layout: 'repeat-type',
          palette: 'red',
          source: '网易云音乐',
          seriesIds: ['s-music-artists'],
          factIds: ['f-music-plays', 'f-music-song'],
          stat: { value: '174', unit: '次', label: '《American Idiot》· Green Day', factId: 'f-music-plays' },
          echo: 'AMERICAN IDIOT',
          hl: {
            kicker: '年度单曲 · 网易云音乐',
            title: '有些歌不是用来听的，是用来住的。',
            sub: '《American Idiot》· Green Day · 单曲循环 174 次',
            tags: ['年度单曲'],
          },
          rs: {
            kicker: '年度精神包浆现场',
            title: '单曲循环 174 遍《American Idiot》，建议网易云给你颁个「年度精神包浆奖」。',
            sub: 'Green Day 自己都没听自己这么多遍。',
            tags: ['精神包浆奖', '强烈推荐'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'geek',
          layout: 'geek-matrix',
          palette: 'terminal',
          source: 'GitHub',
          seriesIds: ['s-gh-heat', 's-gh-lang', 's-gh-hours'],
          factIds: ['f-gh-commits', 'f-gh-late', 'f-gh-streak', 'f-gh-repos', 'f-gh-stars'],
          stat: { value: '2140', unit: '次提交', label: 'GitHub 年度贡献', factId: 'f-gh-commits' },
          items: [
            { label: '凌晨一点提交的夜晚', value: '68', unit: '个', factId: 'f-gh-late' },
            { label: '最长连续提交', value: '47', unit: '天', factId: 'f-gh-streak' },
            { label: '活跃仓库', value: '18', unit: '个', factId: 'f-gh-repos' },
            { label: '收到 Star', value: '1286', unit: '个', factId: 'f-gh-stars' },
          ],
          hl: {
            kicker: '极客 · GitHub',
            title: '2,140 次提交背后，有 68 个凌晨一点的夜晚。',
            sub: '最长连续 47 天，TypeScript 写了 41%。',
            tags: ['TypeScript 41%', 'Python 27%', 'Rust 14%'],
          },
          rs: {
            kicker: '极客 · GitHub',
            title: 'GitHub 绿得像呼伦贝尔大草原。',
            sub: '其中 68 个格子，是凌晨一点种下的。',
            tags: ['凌晨 1 点常驻嘉宾', '47 天连击'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'creation',
          layout: 'ranking-editorial',
          palette: 'white',
          source: '哔哩哔哩',
          seriesIds: ['s-bili-rank'],
          factIds: ['f-bili-uploads', 'f-bili-views', 'f-bili-videos', 'f-bili-hours', 'f-bili-fans'],
          hl: {
            kicker: '创作 · 哔哩哔哩',
            title: '23 条投稿，312,000 次播放。',
            sub: '其中 86,400 次，停在同一个视频里。',
            notes: ['封面改到深夜的那一条', '最像你日常的一条', '排版引擎的诞生记', '数据党的胜利', '在杭州的一周'],
          },
          rs: {
            kicker: '创作 · 哔哩哔哩',
            title: '23 条投稿里，一条顶了全年的量。',
            sub: '其余投稿加起来，没一条跑赢它。',
            notes: ['标题党的巅峰之作', '凌晨一点剪片的回报', '没想到最多人看的是教程', '模型党的狂欢', '旅游区 UP 主体验卡'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'travel',
          layout: 'cover-route',
          palette: 'book',
          source: '航旅纵横',
          seriesIds: ['s-air-route', 's-air-months'],
          factIds: ['f-air-flights', 'f-air-miles', 'f-air-cities', 'f-air-longest'],
          stat: { value: '18', unit: '段航线', label: '航旅纵横 · 2026 飞行年报', factId: 'f-air-flights' },
          items: [
            { label: '航段里程合计', value: '28900', unit: 'km', factId: 'f-air-miles' },
            { label: '到访城市', value: '7', unit: '座', factId: 'f-air-cities' },
            { label: '最长航程', value: '上海—新加坡', unit: '', factId: 'f-air-longest' },
          ],
          hl: {
            kicker: '出行 · 航旅纵横',
            title: '18 段航线，7 座城市。',
            sub: '28,900 公里，最远的一次是上海—新加坡。',
            tags: ['飞行年报'],
          },
          rs: {
            kicker: '出行 · 航旅纵横',
            title: '一年飞了 18 段，安检排队比你写代码还熟。',
            sub: '深圳去了又去，登机牌都快集齐一套了。',
            tags: ['机场常客', '靠窗座选手'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'finance',
          layout: 'giant-number',
          palette: 'cream',
          source: '美团 / 饿了么',
          topics: ['finance'],
          seriesIds: ['s-food-hours'],
          factIds: ['f-food-coffee', 'f-food-orders', 'f-food-spend', 'f-food-night'],
          stat: { value: '217', unit: '杯', label: '咖啡类订单', factId: 'f-food-coffee' },
          items: [
            { label: '年度外卖订单', value: '143', unit: '单', factId: 'f-food-orders' },
            { label: '年度外卖消费', value: '8940', unit: '元', factId: 'f-food-spend' },
            { label: '23 点后下单', value: '61', unit: '单', factId: 'f-food-night' },
          ],
          hl: {
            kicker: '生活 · 外卖账单',
            title: '217 杯咖啡，143 单外卖。',
            sub: '最忙的是 23 点那一小时，一口气点了 36 杯。',
            tags: ['年度账单', '咖啡'],
          },
          rs: {
            kicker: '生活 · 外卖账单',
            title: '咖啡 217 杯，外卖 143 单——你不是在喝咖啡，是在给咖啡机交房租。',
            sub: '其中 61 单发生在 23 点以后，理由大概是「再卷一会儿」。',
            tags: ['液体工资', '深夜食堂'],
          },
        },
        {
          role: 'slice',
          chapter: 2,
          category: 'health',
          layout: 'klein-minimal',
          palette: 'white',
          source: 'Keep',
          topics: ['health'],
          factIds: ['f-keep-workouts', 'f-keep-mins', 'f-keep-goals', 'f-keep-streak'],
          stat: { value: '9', unit: '次训练', label: 'Keep 年度运动记录', factId: 'f-keep-workouts' },
          items: [
            { label: '年度运动时长', value: '342', unit: '分钟', factId: 'f-keep-mins' },
            { label: '设定「早起运动」目标', value: '52', unit: '次', factId: 'f-keep-goals' },
            { label: '最长连续训练', value: '3', unit: '天', factId: 'f-keep-streak' },
          ],
          hl: {
            kicker: '运动 · Keep',
            title: '9 次训练，每一次都算数。',
            sub: '全年 342 分钟。「早起运动」这个目标，你立了 52 次。',
            tags: ['运动年报'],
          },
          rs: {
            kicker: '运动 · Keep',
            title: 'Keep 运动记录干净得像刚出厂的新手机。',
            sub: '目标立了 52 次，Keep 只记住了 9 次。',
            tags: ['Flag 立得很好', '下次一定'],
          },
        },
        {
          role: 'easter',
          chapter: 3,
          category: 'geek',
          layout: 'swiss-diandian',
          palette: 'paper',
          source: 'GitHub & 网易云音乐',
          factIds: ['f-gh-late', 'f-music-plays', 'f-music-night'],
          stat: { value: '68', unit: '个凌晨', label: 'GitHub 深夜提交的夜晚', factId: 'f-gh-late' },
          items: [
            { label: 'GitHub', value: '68', unit: '个凌晨一点的夜晚', factId: 'f-gh-late' },
            { label: '网易云音乐', value: '174', unit: '次同一首歌', factId: 'f-music-plays' },
          ],
          echo: '同一个凌晨',
          hl: {
            kicker: '跨平台彩蛋 · GitHub × 网易云音乐',
            title: '68 个凌晨一点的提交，背景音是同一首歌。',
            sub: 'GitHub 的深夜提交，与网易云凌晨听歌占比 31% 高度重合。',
            notes: ['夜里的绿格子', '夜里的红心歌单'],
          },
          rs: {
            kicker: '跨平台审计 · GitHub × 网易云音乐',
            title: '代码在凌晨一点发芽，耳机里是 American Idiot。',
            sub: '别问，问就是「灵感需要仪式感」。',
            notes: ['68 次夜间施工', '174 遍精神燃料'],
          },
        },
        {
          role: 'easter',
          chapter: 3,
          category: 'other',
          layout: 'split-contrast',
          palette: 'black',
          source: '美团 / 饿了么 & 哔哩哔哩',
          seriesIds: ['s-food-hours', 's-bili-hours'],
          factIds: ['f-food-night', 'f-bili-night'],
          echo: '23:00',
          items: [
            { label: '美团 / 饿了么', value: '36', unit: '杯 · 23 点那一小时' },
            { label: '哔哩哔哩', value: '168', unit: '小时 · 23 点那一小时' },
          ],
          hl: {
            kicker: '跨平台彩蛋 · 美团外卖 × 哔哩哔哩',
            title: '咖啡下单最多的那个小时，也是你 B 站看得最久的小时。',
            sub: '两边的数据都停在 23 点。',
            notes: ['咖啡峰值', '观看峰值'],
          },
          rs: {
            kicker: '跨平台审计 · 美团外卖 × 哔哩哔哩',
            title: '白天没空看视频，于是用深夜 486 小时补了回来。',
            sub: '咖啡负责续命，B 站负责下饭。',
            notes: ['续命', '下饭'],
          },
        },
        {
          role: 'peak',
          chapter: 4,
          category: 'geek',
          layout: 'timeline-blocks',
          palette: 'book',
          source: 'GitHub & 网易云音乐 & Keep',
          seriesIds: ['s-gh-months', 's-music-months'],
          factIds: ['f-gh-commits', 'f-music-mins', 'f-music-plays', 'f-gh-streak', 'f-food-night', 'f-screen-total', 'f-keep-workouts'],
          stat: { value: '316', unit: '次提交', label: '3 月 · 全年最高产的一个月' },
          items: [
            { label: '年度单曲循环', value: '174', unit: '次', factId: 'f-music-plays' },
            { label: '最长连续提交', value: '47', unit: '天', factId: 'f-gh-streak' },
            { label: '23 点后外卖', value: '61', unit: '单', factId: 'f-food-night' },
            { label: '屏幕时间', value: '2810', unit: '小时', factId: 'f-screen-total' },
          ],
          hl: {
            kicker: '年度之最 · 月度节奏',
            title: '最高产的一个月，你提交了 316 次。',
            sub: '3 月，也是听得最久的一个月：5,660 分钟。',
            tags: ['年度之最'],
          },
          rs: {
            kicker: '年度之最 · 月度节奏',
            title: '3 月一口气提交了 316 次，Keep 全年只有 9 次。',
            sub: '提交记录按月看是山峰，运动记录按年看是盆栽。',
            tags: ['年度之最', '清醒一点'],
          },
        },
        {
          role: 'share',
          chapter: 5,
          category: 'other',
          layout: 'identity-manifesto',
          palette: 'white',
          source: 'GitHub & 网易云音乐 & 哔哩哔哩 & 航旅纵横 & 美团 / 饿了么 & 屏幕使用时间',
          factIds: [
            'f-gh-commits',
            'f-music-songs',
            'f-bili-uploads',
            'f-air-flights',
            'f-food-coffee',
            'f-screen-total',
          ],
          items: [
            { label: '次提交', value: '2140', unit: 'GitHub', factId: 'f-gh-commits' },
            { label: '首歌', value: '1056', unit: '网易云音乐', factId: 'f-music-songs' },
            { label: '条投稿', value: '23', unit: '哔哩哔哩', factId: 'f-bili-uploads' },
            { label: '段航线', value: '18', unit: '航旅纵横', factId: 'f-air-flights' },
            { label: '杯咖啡', value: '217', unit: '美团 / 饿了么', factId: 'f-food-coffee' },
            { label: '小时屏幕', value: '2810', unit: '屏幕使用时间', factId: 'f-screen-total' },
          ],
          hl: {
            kicker: '年度身份 · 2026',
            title: '凌晨构建者',
            sub: '年度主题词：白日构建，深夜循环。',
            tags: ['深夜编译型创作者', '单曲循环十级学者', '机场常旅客', '咖啡续命选手'],
          },
          rs: {
            kicker: '年度身份 · 2026 · 人间清醒版',
            title: '咖啡驱动的夜间编译器',
            sub: '年度主题词：代码在凌晨发芽。',
            tags: ['呼伦贝尔大草原园丁', '年度精神包浆奖得主', 'Keep 新机保管员', '深夜下饭区常驻'],
          },
        },
      ],
    },
    { sample: true, id: SAMPLE_ID, owner: '科技博主' },
  );
}
