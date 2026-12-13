/**
 * 版式一：特刊封面 / 巨型数字 / 克莱因极简 / 年度身份宣言
 */
import { Barcode, T } from '../prims';
import { Body, Kicker, TagRow, pickSeries, textHeight, type LContext } from '../frame';
import { fitSize } from '../fit';

/* ---------- 1. 特刊封面：刊头 + 封面标题 + 封面导读 + 条码 ---------- */
export function MagazineCover({ c }: { c: LContext }) {
  const { g, u, hl, rs } = c;
  const items = (c.poster.items ?? []).slice(0, 3);
  const stacked = g.narrow;
  const colW = u(178);
  const mastW = stacked ? g.cw : g.cw - colW - u(16);
  const colTitleW = stacked ? g.cw : colW;

  return (
    <Body g={g}>
      <div>
        <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: u(16), flexWrap: stacked ? 'wrap' : 'nowrap' }}>
          <T a="2026" family="display" weight={400} w={mastW} max={u(150)} leading={0.94} color="var(--ink)" i={0} style={{ textIndent: u(-5) }} />
          <div style={{ width: colW, paddingTop: stacked ? u(10) : u(22), flex: 'none' }}>
            <T a="个人年度总结" family="song" weight={900} w={colTitleW} max={u(30)} min={u(16)} color="var(--ink)" i={1} />
            <T a="ANNUAL REVIEW" family="mono" weight={500} w={colTitleW} max={u(12.5)} min={u(9)} tracking={0.1} color="var(--accent-text)" style={{ marginTop: u(4) }} />
          </div>
        </div>
        <div style={{ height: 2.5, background: 'var(--ink)', marginTop: u(10) }} />
      </div>

      <div>
        <Kicker c={c} i={2} />
        <T a={hl.title} b={rs.title} family="song" weight={900} w={g.cw} max={u(96)} min={u(40)} lines={2} color="var(--ink)" i={3} style={{ marginTop: u(8) }} />
      </div>

      <div>
        {items.map((it, i) => (
          <div key={it.id} style={{ display: 'flex', alignItems: 'baseline', gap: u(14), borderTop: '2px solid var(--ink)', padding: `${u(9)} 0 ${u(11)}px` }}>
            <T a={it.value} family="display" weight={400} w={u(176)} max={u(38)} min={u(15)} color="var(--body)" i={4 + i} />
            <T a={it.unit} family="sans" weight={700} w={u(150)} max={u(21)} min={u(12)} color="var(--body)" />
            <T a={it.label} family="mono" weight={500} w={g.cw - u(354)} max={u(14)} min={u(9.5)} align="right" color="var(--muted)" />
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: u(16) }}>
        <T a={hl.sub} b={rs.sub} family="sans" weight={500} w={g.cw - u(136)} max={u(20)} min={u(12)} lines={3} color="var(--body)" i={7} />
        <div style={{ flex: 'none' }}>
          <Barcode w={u(104)} h={u(44)} color="var(--ink)" />
          <T a="¥ 0 · 非卖品" family="mono" weight={500} w={u(104)} max={u(10.5)} min={u(8)} color="var(--muted)" align="right" style={{ marginTop: u(4) }} />
        </div>
      </div>
    </Body>
  );
}

/* ---------- 2. 巨型数字冲击：主数字占满版心宽度，出血幽灵数字做几何裁切 ---------- */
export function GiantNumber({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster } = c;
  const st = poster.stat;
  if (!st) return KleinMinimal({ c });

  const cw = g.cw;
  const unitW = u(190);
  const hasTags = hl.tags.length > 0 || rs.tags.length > 0;
  // 高度预算：先扣除标题、标签、副文案与元信息行，剩下的全部让给数字
  const topH = u(15) * 1.45 + u(10) + textHeight(hl.title, rs.title, { family: 'sans', weight: 700, w: cw, max: u(50), min: u(21), lines: 3 });
  const bottomH = (hasTags ? u(30) + u(10) : 0) + textHeight(hl.sub, rs.sub, { family: 'sans', weight: 500, w: cw, max: u(27), min: u(13), lines: 3 });
  const metaH = u(54) * 1.3 + u(10) + u(24) + u(78);
  const numMax = Math.max(u(96), Math.min(u(330), (g.bodyH - topH - bottomH - metaH) / 0.96));

  return (
    <>
      <T
        a={st.value} family="display" weight={400} w={g.w * 1.7} max={u(560)} leading={1} deco
        color="var(--dim)" style={{ position: 'absolute', right: u(-84), bottom: u(-96), zIndex: 0, pointerEvents: 'none' }}
      />
      <Body g={g} style={{ zIndex: 1 }}>
        <div>
          <Kicker c={c} i={0} />
          <T a={hl.title} b={rs.title} family="sans" weight={700} w={cw} max={u(50)} min={u(21)} lines={3} color="var(--body)" i={1} style={{ marginTop: u(10) }} />
        </div>

        <div>
          <T a={st.value} family="display" weight={400} w={cw} max={numMax} leading={0.96} color="var(--ink)" i={2} />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: u(16), marginTop: u(6) }}>
            <span className="gn-em">
              <T a={st.unit} family="sans" weight={800} w={unitW} max={u(54)} min={u(15)} lines={2} i={3} />
            </span>
            <T a={st.label} family="mono" weight={500} w={cw - unitW - u(16)} max={u(15)} min={u(9.5)} lines={2} align="right" color="var(--muted)" i={3} />
          </div>
          <div className="gn-bar" style={{ height: u(10), marginTop: u(14) }} />
        </div>

        <div>
          {hasTags && <TagRow c={c} size={13} i={4} style={{ marginBottom: u(10) }} />}
          <T a={hl.sub} b={rs.sub} family="sans" weight={500} w={cw} max={u(27)} min={u(13)} lines={3} color="var(--body)" i={5} />
        </div>
      </Body>
    </>
  );
}

/* ---------- 3. 克莱因蓝纯净极简：纯白画布 + 曜石黑核心色块 + 蓝色轨迹线 ---------- */
function Trajectory({ pts, w, h, u }: { pts: number[]; w: number; h: number; u: (x: number) => number }) {
  const max = Math.max(...pts, 1);
  const n = pts.length;
  const innerH = h - 16;
  const px = (i: number) => 8 + (i / Math.max(1, n - 1)) * (w - 16);
  const py = (v: number) => 8 + innerH - (v / max) * innerH;
  const peak = pts.indexOf(max);
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" style={{ display: 'block', marginTop: u(16) }}>
      <line x1={0} y1={h - 8} x2={w} y2={h - 8} stroke="var(--line)" strokeWidth={1} />
      <path d={d} fill="none" stroke="var(--accent)" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
      {pts.map((v, i) => (
        <circle key={i} cx={px(i)} cy={py(v)} r={i === peak ? 5 : 3} fill="var(--accent)" stroke="var(--bg)" strokeWidth={2} />
      ))}
    </svg>
  );
}

export function KleinMinimal({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, series } = c;
  const st = poster.stat;
  const items = (poster.items ?? []).slice(0, 3);
  const line = pickSeries(series, 'months', 'hours');
  const cw = g.cw;
  const padX = u(28);
  const padY = u(24);
  const labelW = u(150);
  const numW = cw - padX * 2 - labelW - u(12);

  const topH = u(15) * 1.45 + u(12) + textHeight(hl.title, rs.title, { family: 'sans', weight: 600, w: cw, max: u(58), min: u(24), lines: 3 });
  const subSpec = { family: 'sans', weight: 500, w: cw, max: u(25), min: u(12), lines: 3 } as const;
  const bottomH = (items.length ? u(40) + u(6) + u(12.5) * 1.45 * 2 + u(24) : 0) + u(14) + textHeight(hl.sub, rs.sub, subSpec);
  const trackH = line ? u(104) + u(16) + u(24) : 0;
  const blockPad = padY * 2 + u(6) + u(40) * 1.3;
  const numMax = Math.max(u(90), Math.min(u(210), (g.bodyH - topH - bottomH - trackH - blockPad - u(84)) / 0.96));

  const cellGap = u(12);
  const cellW = items.length ? (cw - cellGap * (items.length - 1)) / items.length - u(10) : cw;

  return (
    <Body g={g}>
      <div>
        <Kicker c={c} i={0} />
        <T a={hl.title} b={rs.title} family="sans" weight={600} w={cw} max={u(58)} min={u(24)} lines={3} color="var(--body)" i={1} style={{ marginTop: u(12) }} />
      </div>

      <div>
        <div style={{ background: 'var(--block)', padding: `${padY}px ${padX}px`, color: 'var(--on-block)' }}>
          {st ? (
            <>
              <T a={st.value} family="display" weight={400} w={numW} max={numMax} leading={0.96} color="var(--on-block)" i={2} />
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: u(12), marginTop: u(6) }}>
                <T a={st.unit} family="sans" weight={700} w={numW} max={u(40)} min={u(14)} lines={2} color="var(--on-block-accent)" i={3} />
                <T a={st.label} family="mono" weight={500} w={labelW} max={u(13.5)} min={u(9)} lines={3} align="right" color="var(--on-block-muted)" i={3} />
              </div>
            </>
          ) : (
            <T a={poster.echo ?? hl.title} b={poster.echo ? undefined : rs.title} family="sans" weight={700} w={cw - padX * 2} max={u(60)} min={u(22)} lines={4} color="var(--on-block)" i={2} />
          )}
        </div>
        {line && (
          <>
            <Trajectory pts={line.points.map((p) => p.v)} w={cw} h={u(104)} u={u} />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: u(6) }}>
              <T a={line.points[0].k} family="mono" weight={500} w={u(90)} max={u(12)} min={u(9)} color="var(--muted)" />
              <T a={`${line.name} · ${line.unit}`.replace(/ · $/, '')} family="mono" weight={500} w={cw - u(180)} max={u(12)} min={u(9)} align="center" color="var(--muted)" />
              <T a={line.points[line.points.length - 1].k} family="mono" weight={500} w={u(90)} max={u(12)} min={u(9)} align="right" color="var(--muted)" />
            </div>
          </>
        )}
      </div>

      <div>
        {items.length > 0 && (
          <div style={{ display: 'grid', gridTemplateColumns: `repeat(${items.length}, 1fr)`, columnGap: cellGap, borderTop: '2px solid var(--ink)' }}>
            {items.map((it, i) => (
              <div key={it.id} style={{ padding: `${u(12)}px 0 0`, borderLeft: i ? '1px solid var(--line)' : undefined, paddingLeft: i ? u(12) : 0 }}>
                <T a={it.value} family="display" weight={400} w={cellW - (i ? u(12) : 0)} max={u(40)} min={u(15)} color="var(--body)" i={5 + i} />
                <T a={[it.unit, it.label].filter(Boolean).join(' · ')} family="mono" weight={500} w={cellW - (i ? u(12) : 0)} max={u(12.5)} min={u(9)} lines={2} color="var(--muted)" style={{ marginTop: u(6) }} />
              </div>
            ))}
          </div>
        )}
        <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--body)" i={8} style={{ marginTop: u(14) }} />
      </div>
    </Body>
  );
}

/* ---------- 4. 年度身份宣言：身份标签 + 核心数据 + 身份标签胶囊 ---------- */
export function IdentityManifesto({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster } = c;
  const items = (poster.items ?? []).slice(0, 6);
  const cw = g.cw;
  const titleBase = { family: 'song', weight: 900, w: cw, min: u(30) } as const;
  const sizeA = hl.title ? fitSize({ ...titleBase, text: hl.title, max: u(124), lines: 1 }).size : 0;
  const sizeB = rs.title ? fitSize({ ...titleBase, text: rs.title, max: u(124), lines: 1 }).size : 0;
  // 两面都能单行放下时用单行大字；否则退到两行
  const oneLine = Math.min(sizeA || sizeB, sizeB || sizeA) >= u(52);
  const labelW = u(100);
  const pad = u(14);
  // 每格的内宽（grid 为 border-box，列间与外侧各有一条 2px 表线）
  const cellW = cw / 2 - pad * 2 - 3;

  return (
    <Body g={g}>
      <div>
        <Kicker c={c} i={0} />
        <T
          a={hl.title} b={rs.title} family="song" weight={900} w={cw}
          max={oneLine ? u(124) : u(96)} min={u(30)} lines={oneLine ? 1 : 2}
          color="var(--ink)" i={1} style={{ marginTop: u(8) }}
        />
        <div style={{ background: 'var(--block)', color: 'var(--on-block)', padding: `${u(12)}px ${u(16)}px`, marginTop: u(16) }}>
          <T a={hl.sub} b={rs.sub} family="sans" weight={600} w={cw - u(32)} max={u(22)} min={u(12)} lines={2} color="var(--on-block)" i={2} />
        </div>
      </div>

      {items.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderTop: '2px solid var(--ink)', borderLeft: '2px solid var(--ink)' }}>
          {items.map((it, i) => (
            <div key={it.id} style={{ padding: `${pad}px ${pad}px ${u(12)}px`, borderRight: '2px solid var(--ink)', borderBottom: '2px solid var(--ink)' }}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: u(8) }}>
                <T a={it.value} family="display" weight={400} w={cellW - labelW - u(8)} max={u(46)} min={u(14)} color="var(--body)" i={3 + i} />
                <T a={it.label} family="sans" weight={700} w={labelW} max={u(19)} min={u(11)} lines={2} color="var(--body)" />
              </div>
              <T a={it.unit} family="mono" weight={500} w={cellW} max={u(12.5)} min={u(9)} color="var(--muted)" style={{ marginTop: u(6) }} />
            </div>
          ))}
        </div>
      )}

      <div>
        <TagRow c={c} size={13.5} i={9} />
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: u(12), marginTop: u(14) }}>
          <T a="2026 双面画册 · 每个数字都来自我自己的截图" family="mono" weight={500} w={cw - u(124)} max={u(12)} min={u(8.5)} color="var(--muted)" />
          <Barcode w={u(104)} h={u(34)} color="var(--ink)" />
        </div>
      </div>
    </Body>
  );
}
