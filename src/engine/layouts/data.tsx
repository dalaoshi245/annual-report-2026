/**
 * 版式三：航线城市坐标 / 极客代码矩阵 / 杂志榜单长条 / 月度色块节奏轴
 */
import { Fragment, type ReactNode } from 'react';
import { T } from '../prims';
import { Body, Kicker, hasCjk, fitTight, pad2, pickSeries, textHeight, type LContext } from '../frame';
import { fmtNumber, parseNumber } from '../../../shared/normalize';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const isNumeric = (s: string) => /^[\d.,]+$/.test(s);

/* ---------- 1. 航线城市坐标：登机牌网格 + S 形航线主径 + 机场三字码 ---------- */
type Node = { k: string; v: number; note?: string; x: number; y: number };

export function CoverRoute({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, series } = c;
  const route = pickSeries(series, 'route');
  const st = poster.stat;
  const cells = [
    ...(st ? [{ id: 'stat', label: st.label, value: st.value, unit: st.unit }] : []),
    ...(poster.items ?? []).slice(0, st ? 2 : 3),
  ];

  const W = g.cw;
  const stripH = u(96);
  const titleSpec = { family: 'song', weight: 900, w: W, max: u(76), min: u(32), lines: 2 } as const;
  const subSpec = { family: 'sans', weight: 500, w: W, max: u(22), min: u(12), lines: 2 } as const;
  const bottomH = u(15) * 1.45 + u(8) + textHeight(hl.title, rs.title, titleSpec) + u(8) + textHeight(hl.sub, rs.sub, subSpec);
  const mapTop = g.top + stripH + u(18);
  const mapH = Math.max(u(190), g.bodyH - stripH - u(18) - bottomH - u(36));
  const bottomTop = mapTop + mapH + u(24);
  const stripGeo = { ...g, top: bottomTop, bodyH: g.footTop - 22 - bottomTop };

  /* ----- 航线几何 ----- */
  const P0 = [0.26 * W, 0.08 * mapH];
  const C1 = [1.04 * W, 0.1 * mapH];
  const C2 = [0.2 * W, 0.86 * mapH];
  const P3 = [0.86 * W, 0.92 * mapH];
  const bez = (t: number): [number, number] => {
    const mt = 1 - t;
    return [
      mt * mt * mt * P0[0] + 3 * mt * mt * t * C1[0] + 3 * mt * t * t * C2[0] + t * t * t * P3[0],
      mt * mt * mt * P0[1] + 3 * mt * mt * t * C1[1] + 3 * mt * t * t * C2[1] + t * t * t * P3[1],
    ];
  };
  const STEPS = 160;
  const path: [number, number][] = Array.from({ length: STEPS + 1 }, (_, i) => bez(i / STEPS));
  const cum: number[] = [0];
  for (let i = 1; i < path.length; i++) cum.push(cum[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const total = cum[cum.length - 1];
  const atLen = (len: number): [number, number] => {
    let i = 1;
    while (i < cum.length - 1 && cum[i] < len) i++;
    const f = (len - cum[i - 1]) / Math.max(1e-6, cum[i] - cum[i - 1]);
    return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * f, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * f];
  };

  const stops = (route?.points ?? []).slice(0, 8);
  // 节点沿航线均匀分布，但任意两个节点至少拉开一段弧长，避免标注挤在一起
  const minGap = u(44);
  const nodes: Node[] = [];
  let lastLen = -Infinity;
  stops.forEach((s, i) => {
    const len = Math.min(total * 0.97, Math.max(total * ((i + 0.6) / (stops.length + 0.2)), lastLen + minGap));
    lastLen = len;
    const [x, y] = atLen(len);
    nodes.push({ k: s.k, v: s.v, note: s.note, x, y });
  });

  // 从起降最多的机场出发，向前几个机场画航线弧
  const arcs: ReactNode[] = [];
  const arcPts: [number, number][][] = [];
  for (let k = 1; k < Math.min(4, nodes.length); k++) {
    const a = nodes[0];
    const b = nodes[k];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // 控制点朝左上方拱起（主径向右鼓，航线弧走外侧，两者不会贴在一起）
    let px = -dy / len;
    let py = dx / len;
    if (px + py > 0) {
      px = -px;
      py = -py;
    }
    const bow = len * 0.22;
    const cx = (a.x + b.x) / 2 + px * bow;
    const cy = (a.y + b.y) / 2 + py * bow;
    arcs.push(<path key={k} className="rt-arc" d={`M${a.x.toFixed(1)} ${a.y.toFixed(1)}Q${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`} />);
    arcPts.push([[a.x, a.y], [cx, cy], [b.x, b.y]]);
  }

  /* ----- 站点标注：左右交替，冲突时换边，再冲突时上下错开 ----- */
  const labelW = u(112);
  const labelH = u(15) * 1.45 + u(11) * 1.45;
  type LBox = { x: number; y: number; w: number; h: number };
  const placed: LBox[] = [];
  const hit = (a: LBox, b: LBox) =>
    Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > -u(8) && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > -u(6);
  // 障碍：别的标注、节点圆点、主径与航线弧——标注都不压上去
  const over = (a: LBox, b: LBox) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;
  const pad = (b: LBox, m: number): LBox => ({ x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 });
  const dots: LBox[] = nodes.map((n) => ({ x: n.x - u(6), y: n.y - u(6), w: u(12), h: u(12) }));
  const lines: LBox[] = [];
  for (let d = u(14); d < total - u(6); d += u(8)) {
    const [x, y] = atLen(d);
    lines.push({ x: x - u(8), y: y - u(8), w: u(16), h: u(16) });
  }
  for (const [[ax, ay], [cx, cy], [bx, by]] of arcPts) {
    for (let t = 0.08; t < 1; t += 0.08) {
      const mt = 1 - t;
      const x = mt * mt * ax + 2 * mt * t * cx + t * t * bx;
      const y = mt * mt * ay + 2 * mt * t * cy + t * t * by;
      lines.push({ x: x - u(3), y: y - u(3), w: u(6), h: u(6) });
    }
  }
  const blocked = (box: LBox, own: number) =>
    placed.some((p) => hit(p, box)) ||
    dots.some((d, j) => j !== own && over(pad(d, u(5)), box)) ||
    lines.some((l) => over(pad(l, u(4)), box));
  // 先左右交替贴着节点放；冲突时保持这一侧、上下错开再试；都放不下才退到就近位置
  const labels = nodes.map((node, i) => {
    const order = i % 2 === 0 ? [1, -1] : [-1, 1];
    let chosen: LBox | null = null;
    for (let step = 0; step < 10 && !chosen; step++) {
      const dy = step === 0 ? 0 : (step % 2 ? 1 : -1) * Math.ceil(step / 2) * labelH * 0.62;
      for (const side of order) {
        const x = side > 0 ? node.x + u(14) : node.x - u(14) - labelW;
        const y = node.y - labelH / 2 + dy;
        if (x < 0 || x + labelW > W || y < 0 || y + labelH > mapH) continue;
        const box = { x, y, w: labelW, h: labelH };
        if (blocked(box, i)) continue;
        chosen = box;
        break;
      }
    }
    chosen ??= {
      x: clamp(order[0] > 0 ? node.x + u(14) : node.x - u(14) - labelW, 0, W - labelW),
      y: clamp(node.y - labelH / 2, 0, mapH - labelH),
      w: labelW,
      h: labelH,
    };
    placed.push(chosen);
    return { node, box: chosen };
  });

  const cellGap = u(14);
  const cellW = (W - cellGap * (cells.length - 1)) / Math.max(1, cells.length);
  /** 数字按实际字宽占位，单位紧跟其后 */
  const numW = (it: { value: string }, i: number) =>
    fitTight({ text: it.value, family: 'display', weight: 400, w: cellW - (i ? cellGap : 0) - u(70), max: u(38) }, u(14));

  return (
    <>
      {/* 登机牌信息条 */}
      {cells.length > 0 && (
        <div
          className="pv-body"
          style={{ left: g.p, top: g.top, width: W, height: stripH, display: 'flex', flexDirection: 'row', justifyContent: 'flex-start', borderTop: '2px dashed var(--line)', borderBottom: '2px dashed var(--line)' }}
        >
          {cells.map((it, i) => (
            <div
              key={it.id}
              style={{
                flex: '1 1 0', minWidth: 0, padding: `${u(13)}px ${u(10)}px 0 ${i ? cellGap : 0}px`,
                borderLeft: i ? '2px dashed var(--line)' : undefined, display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
              }}
            >
              <T a={it.label} family="mono" weight={500} w={cellW - (i ? cellGap : 0) - u(10)} max={u(12.5)} min={u(9)} color="var(--muted)" />
              <div style={{ display: 'flex', alignItems: 'baseline', gap: u(6) }}>
                {isNumeric(it.value) ? (
                  <T a={it.value} family="display" weight={400} w={cellW - (i ? cellGap : 0) - u(70)} max={u(38)} min={u(14)} color="var(--body)" i={1 + i} />
                ) : (
                  <T a={it.value} family="sans" weight={700} w={cellW - (i ? cellGap : 0) - u(10)} max={u(22)} min={u(12)} lines={2} color="var(--body)" i={1 + i} style={{ marginBottom: u(8) }} />
                )}
                {isNumeric(it.value) && (
                  <T a={it.unit} family="sans" weight={700} w={cellW - (i ? cellGap : 0) - numW(it, i) - u(6)} max={u(17)} min={u(10)} lines={2} color="var(--body)" />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 航线图 */}
      <div style={{ position: 'absolute', left: g.p, top: mapTop, width: W, height: mapH }}>
        <T
          a="2026" family="display" weight={400} w={W} max={u(250)} leading={1} deco
          color="var(--dim)" style={{ position: 'absolute', left: u(-8), top: u(24) }}
        />
        <svg width={W} height={mapH} viewBox={`0 0 ${W} ${mapH}`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, display: 'block' }}>
          <path d={path.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')} fill="none" stroke="var(--line)" strokeWidth={u(14)} strokeLinecap="round" strokeLinejoin="round" />
          <path d={path.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')} fill="none" stroke="var(--ink)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
          {arcs}
          {nodes.map((node, i) => (
            <circle key={i} className={i === 0 ? 'rt-hub' : 'rt-node'} cx={node.x} cy={node.y} r={i === 0 ? u(7) : u(5)} />
          ))}
        </svg>
        {labels.map(({ node, box }, i) => (
          <div
            key={i}
            data-fit
            style={{ position: 'absolute', left: box.x - u(5), top: box.y - u(2), width: labelW + u(10), padding: `${u(2)}px ${u(5)}px`, background: 'var(--bg)' }}
          >
            <T a={node.k} family="mono" weight={700} w={labelW} max={u(15)} min={u(10)} tracking={0.04} color="var(--ink)" i={4 + i} />
            <T a={node.note ? `${node.note} · ${node.v} ${route?.unit ?? ''}`.trim() : `${node.v} ${route?.unit ?? ''}`.trim()} family="mono" weight={500} w={labelW} max={u(11)} min={u(8.5)} color="var(--muted)" />
          </div>
        ))}
        {route && (
          <T
            a={`${route.name} · ${route.unit}`.replace(/ · $/, '')}
            family="mono" weight={500} w={W * 0.55} max={u(12)} min={u(9)} color="var(--muted)"
            style={{ position: 'absolute', left: 0, bottom: 0 }}
          />
        )}
      </div>

      <Body g={stripGeo}>
        <Kicker c={c} i={0} />
        <T a={hl.title} b={rs.title} {...titleSpec} color="var(--ink)" i={1} style={{ marginTop: u(8) }} />
        <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--body)" i={2} style={{ marginTop: u(8) }} />
      </Body>
    </>
  );
}

/* ---------- 2. 极客代码矩阵：贡献热力 + 时段刻度 + 等宽字数据表 ---------- */
function HeatGrid({ pts, w, u }: { pts: { v: number }[]; w: number; u: (x: number) => number }) {
  const gap = 3;
  const daily = pts.length >= 100;
  // 逐日等级 → 7 行网格；逐周等级 → 每周一根 7 格高的柱（高度即等级）
  const cells: { col: number; row: number; level: number }[] = [];
  pts.forEach((p, i) => {
    const level = clamp(Math.round(p.v), 0, 4);
    if (daily) cells.push({ col: Math.floor(i / 7), row: i % 7, level });
    else for (let r = 7 - level; r < 7; r++) cells.push({ col: i, row: r, level });
  });
  const cols = Math.max(1, ...cells.map((c) => c.col + 1));
  const cell = Math.max(3, Math.floor((w - (cols - 1) * gap) / cols));
  const step = cell + gap;
  const gridW = cols * step - gap;
  const gridH = 7 * step - gap;
  const months = cols >= 50;
  return (
    <div style={{ marginTop: u(14) }}>
      <svg width={w} height={gridH} viewBox={`0 0 ${w} ${gridH}`} aria-hidden="true" style={{ display: 'block' }}>
        {cells.map((c, i) => (
          <rect key={i} x={c.col * step} y={c.row * step} width={cell} height={cell} rx={1} fill={`var(--heat-${c.level})`} />
        ))}
      </svg>
      {months && (
        <div style={{ position: 'relative', height: u(18), marginTop: u(4), width: gridW }}>
          {Array.from({ length: 12 }, (_, m) => (
            <span
              key={m}
              data-tone data-box="text"
              style={{
                position: 'absolute', left: Math.floor((m * cols) / 12) * step,
                fontFamily: 'var(--f-mono)', fontSize: u(11), lineHeight: `${u(18)}px`, color: 'var(--muted)', whiteSpace: 'nowrap',
              }}
            >
              {m + 1}月
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function HourBars({ pts, w, h, u }: { pts: { k: string; v: number }[]; w: number; h: number; u: (x: number) => number }) {
  const n = pts.length;
  if (!n) return null;
  const gap = 2;
  const step = (w - (n - 1) * gap) / n;
  const max = Math.max(...pts.map((p) => p.v), 1);
  const peak = Math.max(0, pts.findIndex((p) => p.v === max));
  const labelH = u(18);
  const peakH = Math.max(2, (pts[peak].v / max) * (h - 2));
  const centerX = (i: number) => (i + 0.5) * step - gap / 2;
  return (
    <div style={{ position: 'relative', marginTop: u(20) }}>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ display: 'block' }}>
        <line x1={0} y1={h - 0.5} x2={w} y2={h - 0.5} stroke="var(--line)" strokeWidth={1} />
        {pts.map((p, i) => {
          const bh = Math.max(p.v > 0 ? 2 : 0, (p.v / max) * (h - 2));
          return <rect key={i} className={i === peak ? 'gm-peak' : 'gm-bar'} x={i * step} y={h - bh} width={step - gap} height={bh} />;
        })}
      </svg>
      <span
        className="gm-peak-label" data-tone data-box="text"
        style={{
          position: 'absolute', top: h - peakH - u(22), left: clamp(centerX(peak), u(44), w - u(44)), transform: 'translateX(-50%)',
          fontFamily: 'var(--f-mono)', fontWeight: 600, fontSize: u(12), lineHeight: `${u(16)}px`, whiteSpace: 'nowrap',
        }}
      >
        {pts[peak].k.padStart(2, '0')} 时 · 峰值
      </span>
      <div style={{ position: 'relative', height: labelH, marginTop: u(5) }}>
        {pts.map((p, i) =>
          i % 6 === 0 || i === n - 1 ? (
            <span
              key={i} data-tone data-box="text"
              style={{
                position: 'absolute', left: clamp(centerX(i), u(12), w - u(12)), transform: 'translateX(-50%)',
                fontFamily: 'var(--f-mono)', fontSize: u(11), lineHeight: `${labelH}px`, color: 'var(--muted)', whiteSpace: 'nowrap',
              }}
            >
              {p.k.padStart(2, '0')}
            </span>
          ) : null,
        )}
      </div>
    </div>
  );
}

export function GeekMatrix({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, series } = c;
  const st = poster.stat;
  const items = (poster.items ?? []).slice(0, 4);
  const cw = g.cw;

  const titleSpec = { family: 'sans', weight: 700, w: cw, max: u(46), min: u(20), lines: 3 } as const;
  const subSpec = { family: 'sans', weight: 500, w: cw, max: u(22), min: u(12), lines: 2 } as const;
  const topH = u(15) * 1.45 + u(8) + u(10) + textHeight(hl.title, rs.title, titleSpec);
  const bottomH = textHeight(hl.sub, rs.sub, subSpec);
  const statH = u(170) * 0.96 + u(14) + u(40);

  let heat = pickSeries(series, 'heatmap');
  let hours = pickSeries(series, 'hours');
  const cell = Math.max(3, Math.floor((cw - 51 * 3) / 52));
  const cost = (withHeat: boolean, withHours: boolean) =>
    topH + bottomH + statH + u(72) + (withHeat ? 7 * (cell + 3) + u(36) : 0) + (withHours ? u(84) + u(46) : 0);
  // 放不下时先舍弃时段条，再舍弃热力图
  if (heat && hours && cost(true, true) > g.bodyH) hours = undefined;
  if (heat && hours && cost(false, true) > g.bodyH) heat = undefined;

  const unitW = u(96);
  const tableLabelW = Math.round(cw * 0.42) - u(96) - u(10);

  return (
    <Body g={g}>
      <div style={{ borderTop: `3px solid var(--accent)`, paddingTop: u(10) }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: u(12) }}>
          <Kicker c={c} i={0} w={cw - u(150)} />
          <T a={`~/2026 · ${pad2(c.poster.chapter)}`} family="mono" weight={500} w={u(140)} max={u(12.5)} min={u(9)} align="right" color="var(--muted)" />
        </div>
        <T a={hl.title} b={rs.title} {...titleSpec} color="var(--body)" i={1} style={{ marginTop: u(10) }} />
      </div>

      {(heat || hours) && (
        <div>
          {heat && <HeatGrid pts={heat.points} w={cw} u={u} />}
          {hours && <HourBars pts={hours.points} w={cw} h={u(84)} u={u} />}
        </div>
      )}

      {st && (
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: u(20), borderTop: '1px solid var(--line)', paddingTop: u(14) }}>
          <div style={{ flex: '1 1 58%', minWidth: 0 }}>
            <div className="gm-em" style={{ display: 'flex', alignItems: 'baseline', gap: u(10) }}>
              <T a={st.value} family="display" weight={400} w={cw * 0.58 - unitW - u(24)} max={u(170)} leading={0.96} i={3} />
              <T a={st.unit} family="mono" weight={600} w={unitW} max={u(18)} min={u(11)} lines={2} i={3} />
            </div>
            <T a={st.label} family="mono" weight={500} w={cw * 0.58 - u(20)} max={u(12.5)} min={u(9)} lines={2} color="var(--muted)" style={{ marginTop: u(6) }} />
          </div>
          {items.length > 0 && (
            <div style={{ flex: '1 1 42%', display: 'grid', gridTemplateColumns: `1fr ${u(96)}px`, columnGap: u(10), rowGap: u(5) }}>
              {items.map((it, i) => (
                <Fragment key={it.id}>
                  <T a={it.label} family="mono" weight={500} w={tableLabelW} max={u(13)} min={u(9)} color="var(--muted)" />
                  <T a={`${it.value} ${it.unit}`.trim()} family="mono" weight={600} w={u(96)} max={u(13)} min={u(9)} align="right" color="var(--body)" i={4 + i} />
                </Fragment>
              ))}
            </div>
          )}
        </div>
      )}

      <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--body)" i={8} />
    </Body>
  );
}

/* ---------- 3. 杂志榜单长条：高对比色块条带排行 ---------- */
export function RankingEditorial({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, series } = c;
  const rank = pickSeries(series, 'ranking');
  const rows = rank
    ? rank.points.slice(0, 6).map((p, i) => ({ id: `${rank.id}-${i}`, label: p.k, value: fmtNumber(p.v), unit: rank.unit }))
    : (poster.items ?? []).slice(0, 6);
  const n = rows.length;
  const cw = g.cw;

  const titleSpec = { family: 'sans', weight: 700, w: cw, max: u(52), min: u(20), lines: 2 } as const;
  const subSpec = { family: 'sans', weight: 500, w: cw, max: u(24), min: u(12), lines: 2 } as const;
  const hasNotes = hl.notes.length > 0 || rs.notes.length > 0;
  const topH = u(15) * 1.45 + u(8) + textHeight(hl.title, rs.title, titleSpec);
  const bottomH = textHeight(hl.sub, rs.sub, subSpec);
  const noteH = hasNotes ? u(13) * 1.45 + u(12) : u(10);
  // 行高随可用空间伸缩，榜单多则条带矮，榜单少则条带厚
  const rowH = n ? Math.max(u(34), Math.min(u(68), (g.bodyH - topH - bottomH - u(84) - n * noteH) / n)) : 0;
  const noW = u(44);
  const valW = u(176);
  const pad = u(14);
  const labelW = cw - noW - valW - pad * 2;

  return (
    <Body g={g}>
      <div>
        <Kicker c={c} i={0} />
        <T a={hl.title} b={rs.title} {...titleSpec} color="var(--body)" i={1} style={{ marginTop: u(8) }} />
      </div>

      <div>
        {rows.map((row, i) => {
          const latin = !hasCjk(row.label);
          return (
            <div key={row.id}>
              <div
                className={i < 5 ? (i % 2 === 0 ? 'rk-bar rk-bar-a' : 'rk-bar rk-bar-b') : 'rk-bar rk-bar-c'}
                style={{ display: 'grid', gridTemplateColumns: `${noW}px 1fr ${valW}px`, alignItems: 'center', height: rowH, padding: `0 ${pad}px` }}
              >
                <T a={pad2(i + 1)} family="mono" weight={600} w={noW} max={u(14)} min={u(9)} />
                <T
                  a={row.label} family={latin ? 'condensed' : 'sans'} weight={latin ? 400 : 900} w={labelW}
                  max={latin ? rowH * 0.8 : rowH * 0.62} min={u(12)} upper={latin} i={3 + i}
                />
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end' }}>
                  <T a={row.value} family="display" weight={400} w={valW} max={rowH * 0.52} min={u(12)} align="right" i={3 + i} />
                  {row.unit && <T a={row.unit} family="mono" weight={500} w={valW} max={u(11.5)} min={u(8.5)} align="right" />}
                </div>
              </div>
              {hasNotes && (
                <T
                  a={hl.notes[i] ?? ''} b={rs.notes[i] ?? ''} family="mono" weight={500} w={cw - pad * 2} max={u(13)} min={u(9)}
                  color="var(--muted)" i={9} style={{ padding: `${u(3)}px ${pad}px ${u(7)}px` }}
                />
              )}
            </div>
          );
        })}
      </div>

      <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--muted)" i={2} />
    </Body>
  );
}

/* ---------- 4. 月度色块节奏轴：模块化色块构成时间节奏，可叠加第二条序列做跨平台呼应 ---------- */
export function TimelineBlocks({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, series } = c;
  const primary = pickSeries(series, 'months', 'hours');
  const secondary = primary ? series.find((s) => s !== primary && s.kind === primary.kind) : undefined;
  const items = (poster.items ?? []).slice(0, 4);
  // 没有可用序列时退化为按条目数值排布
  const pts = primary ? primary.points : items.map((it) => ({ k: it.label, v: parseNumber(it.value) ?? 0 }));
  const n = pts.length;
  const isHours = primary?.kind === 'hours';
  const cw = g.cw;

  const titleSpec = { family: 'sans', weight: 700, w: cw, max: u(48), min: u(20), lines: 3 } as const;
  const subSpec = { family: 'sans', weight: 500, w: cw, max: u(22), min: u(12), lines: 2 } as const;
  const topH = u(15) * 1.45 + u(8) + textHeight(hl.title, rs.title, titleSpec);
  const itemsH = items.length ? u(30) + u(4) + u(12.5) * 1.45 + u(14) : 0;
  const bottomH = itemsH + textHeight(hl.sub, rs.sub, subSpec);
  const legendH = secondary ? u(24) : 0;
  const chartH = Math.max(u(220), Math.min(u(430), g.bodyH - topH - bottomH - legendH - u(84)));

  const axisH = u(24);
  const baseY = chartH - axisH;
  const colW = cw / Math.max(1, n);
  const blockW = Math.min(colW - u(8), isHours ? u(18) : u(46));
  const unitH = isHours ? u(11) : u(15);
  const unitGap = u(4);
  const maxBlocks = Math.max(4, Math.floor((baseY - u(44)) / (unitH + unitGap)));
  const maxV = Math.max(...pts.map((p) => p.v), 1);
  const counts = pts.map((p) => (p.v > 0 ? clamp(Math.round((p.v / maxV) * maxBlocks), 1, maxBlocks) : 0));
  const peak = counts.indexOf(Math.max(...counts));
  const secPts = secondary?.points ?? [];
  const secMax = Math.max(...secPts.map((p) => p.v), 1);
  const towerH = maxBlocks * (unitH + unitGap) - unitGap;
  const centerX = (i: number) => i * colW + colW / 2;
  const peakW = u(190);

  const itemCols = g.narrow ? 2 : Math.max(1, items.length);
  const itemGap = u(14);
  const itemW = (cw - itemGap * (itemCols - 1)) / itemCols - (g.narrow ? 0 : u(10));

  return (
    <Body g={g}>
      <div>
        <Kicker c={c} i={0} />
        <T a={hl.title} b={rs.title} {...titleSpec} color="var(--body)" i={1} style={{ marginTop: u(8) }} />
      </div>

      {n > 0 && (
        <div style={{ position: 'relative', height: chartH }}>
          <svg width={cw} height={chartH} viewBox={`0 0 ${cw} ${chartH}`} aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, display: 'block' }}>
            <line x1={0} y1={baseY + 0.5} x2={cw} y2={baseY + 0.5} stroke="var(--ink)" strokeWidth={2} />
            {pts.map((_, i) =>
              Array.from({ length: counts[i] }, (_, j) => (
                <rect
                  key={`${i}-${j}`}
                  className={i === peak ? 'tl-peak' : 'tl-bar'}
                  x={centerX(i) - blockW / 2}
                  y={baseY - (j + 1) * (unitH + unitGap) + unitGap}
                  width={blockW}
                  height={unitH}
                  rx={1.5}
                />
              )),
            )}
            {secondary && secPts.length > 1 && (
              <>
                <path
                  d={secPts.map((p, i) => `${i ? 'L' : 'M'}${centerX(Math.min(i, n - 1)).toFixed(1)} ${(baseY - (p.v / secMax) * towerH).toFixed(1)}`).join('')}
                  fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round"
                />
                {secPts.map((p, i) => (
                  <circle key={i} cx={centerX(Math.min(i, n - 1))} cy={baseY - (p.v / secMax) * towerH} r={u(4)} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
                ))}
              </>
            )}
          </svg>
          {/* 峰值标注 */}
          <span
            className="tl-em" data-tone data-box="text"
            style={{
              position: 'absolute', left: clamp(centerX(peak) - peakW / 2, 0, cw - peakW),
              top: baseY - counts[peak] * (unitH + unitGap) - u(34), width: peakW,
              fontFamily: 'var(--f-display)', fontSize: u(24), lineHeight: `${u(26)}px`, whiteSpace: 'nowrap', textAlign: 'center',
            }}
          >
            {fmtNumber(pts[peak].v)}
            <span style={{ fontFamily: 'var(--f-mono)', fontSize: u(12), marginLeft: u(6) }}>{primary?.unit ?? ''}</span>
          </span>
          {/* 时间轴刻度 */}
          <div style={{ position: 'absolute', left: 0, top: baseY + u(6), width: cw, display: 'flex' }}>
            {pts.map((p, i) => (
              <span
                key={i} data-tone data-box="text"
                style={{
                  flex: '1 1 0', textAlign: 'center', fontFamily: 'var(--f-mono)', fontSize: u(11), lineHeight: `${u(16)}px`,
                  color: i === peak ? 'var(--body)' : 'var(--muted)', whiteSpace: 'nowrap',
                  fontWeight: i === peak ? 700 : 500,
                }}
              >
                {isHours ? (i % 3 === 0 || i === n - 1 ? p.k.padStart(2, '0') : '') : p.k}
              </span>
            ))}
          </div>
        </div>
      )}

      <div>
        {secondary && (
          <div style={{ display: 'flex', gap: u(20), alignItems: 'center', marginBottom: u(14) }}>
            <span data-tone data-box="text" className="tl-legend" style={{ fontFamily: 'var(--f-mono)', fontSize: u(12), lineHeight: `${u(20)}px`, whiteSpace: 'nowrap' }}>
              ■ {primary?.name}
            </span>
            <span data-tone data-box="text" className="tl-legend" style={{ fontFamily: 'var(--f-mono)', fontSize: u(12), lineHeight: `${u(20)}px`, whiteSpace: 'nowrap', color: 'var(--accent-text)' }}>
              ● {secondary.name}
            </span>
          </div>
        )}
        {items.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${itemCols}, 1fr)`, columnGap: itemGap, rowGap: u(10), borderTop: '2px solid var(--ink)', paddingTop: u(10) }}>
            {items.map((it, i) => (
              <div key={it.id} style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: u(6) }}>
                  <T a={it.value} family="display" weight={400} w={Math.max(u(40), itemW - u(44))} max={u(30)} min={u(13)} color="var(--body)" i={5 + i} />
                  <T a={it.unit} family="sans" weight={700} w={u(40)} max={u(15)} min={u(10)} lines={2} color="var(--body)" />
                </div>
                <T a={it.label} family="mono" weight={500} w={itemW} max={u(12.5)} min={u(9)} lines={2} color="var(--muted)" />
              </div>
            ))}
          </div>
        )}
        <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--muted)" i={9} style={{ marginTop: u(10) }} />
      </div>
    </Body>
  );
}
