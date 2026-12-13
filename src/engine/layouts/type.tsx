/**
 * 版式二：解构重复排印 / 瑞士画报波普点阵 / 双面反差对撞
 */
import { Halftone, GridLines, T } from '../prims';
import { Body, Kicker, hasCjk, textHeight, fitTight, type LContext } from '../frame';
import { fitSize } from '../fit';
import type { Family } from '../fonts';
import type { PosterItem } from '../../../shared/types';

/* ---------- 1. 解构重复排印：短语实心 / 空心交替叠印，巨型次数穿插其间 ---------- */
export function RepeatType({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster } = c;
  const st = poster.stat;
  const raw = (poster.echo ?? st?.label ?? hl.title).trim();
  const latin = !hasCjk(raw);
  const family: Family = latin ? 'condensed' : 'sans';
  const weight = latin ? 400 : 900;
  const echo = latin ? raw.toUpperCase() : raw;
  const rowLead = latin ? 1.04 : 1.16;
  const cw = g.cw;
  const gap = u(6);
  const unitW = u(170);

  // 高度预算
  const titleSpec = { family: 'sans', weight: 700, w: cw, max: u(42), min: u(18), lines: 3 } as const;
  const subSpec = { family: 'sans', weight: 500, w: cw, max: u(22), min: u(12), lines: 2 } as const;
  const topH = u(15) * 1.45 + u(8);
  const bottomH = textHeight(hl.title, rs.title, titleSpec) + u(8) + textHeight(hl.sub, rs.sub, subSpec);
  const avail = g.bodyH - topH - bottomH - u(40);

  let echoSize = fitSize({ text: echo, family, weight, w: cw, max: u(150) }).size;
  // 数字按实际字宽占位，单位紧跟其后
  let statW = st ? cw - unitW - u(12) : 0;
  let statSize = st ? fitSize({ text: st.value, family: 'display', weight: 400, w: statW, max: u(250) }).size : 0;
  let statH = statSize * 0.96;
  const fits = (count: number) => (count - 1) * (echoSize * rowLead + gap) + statH <= avail;

  // 在可用高度里尽量多排，3—7 行
  let n = 3;
  while (n < 7 && fits(n + 1)) n++;
  if (!fits(3)) {
    // 连 3 行都放不下：先压缩短语行，再压缩数字
    const room = avail - statH - 2 * gap;
    echoSize = Math.max(u(48), Math.min(echoSize, room / 2 / rowLead));
    if (room < 2 * u(48) * rowLead) {
      statSize = Math.max(u(60), Math.min(statSize, (avail - 2 * (echoSize * rowLead + gap)) / 0.96));
      statH = statSize * 0.96;
    }
    if (st) {
      statW = fitTight({ text: st.value, family: 'display', weight: 400, w: statW, max: statSize }, u(16));
    }
  }
  const statIndex = n >= 4 ? 2 : 1;

  return (
    <Body g={g}>
      <Kicker c={c} i={0} />

      <div style={{ display: 'flex', flexDirection: 'column', gap, width: cw }}>
        {Array.from({ length: n }, (_, i) => {
          if (st && i === statIndex) {
            return (
              <div key={i} className="rt-em" style={{ display: 'flex', alignItems: 'flex-end', gap: u(12) }}>
                <T a={st.value} family="display" weight={400} w={statW} max={statSize} leading={0.96} i={2} />
                <T a={st.unit} family="sans" weight={900} w={cw - statW - u(12)} max={u(60)} min={u(16)} lines={2} i={2} />
              </div>
            );
          }
          const ordinal = i < statIndex ? i : i - 1;
          return (
            <T
              key={i}
              a={echo}
              family={family}
              weight={weight}
              w={cw}
              max={echoSize}
              leading={rowLead}
              color="var(--ink)"
              outline={ordinal % 2 === 1 ? `${u(2.5)}px var(--ink)` : undefined}
              i={3 + i}
            />
          );
        })}
      </div>

      <div>
        <T a={hl.title} b={rs.title} {...titleSpec} color="var(--body)" i={1} />
        <T a={hl.sub} b={rs.sub} {...subSpec} color="var(--muted)" i={2} style={{ marginTop: u(8) }} />
      </div>
    </Body>
  );
}

/* ---------- 2. 瑞士画报波普点阵（签名版式） ---------- */
// 规范里指定的固定色：暖灰报刊纸、克莱因蓝、朱砂红、信号黄，纯黑硬描边与零模糊实体硬偏移阴影
const DD = { paper: '#F4F1EA', ink: '#121212', blue: '#1D4ED8', red: '#FF3B1D', yellow: '#FDE047', white: '#FFFFFF' };
const ddBox = { border: '3.5px solid #121212', boxShadow: '8px 8px 0px #121212', boxSizing: 'border-box' } as const;

export function SwissDiandian({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster } = c;
  const st = poster.stat;
  const items = poster.items ?? [];
  // 并置的「另一侧」：第一条不是主数字的条目
  const second = items.find((it) => !st || it.factId !== st.factId);
  const rows = items.filter((it) => it !== second && (!st || it.factId !== st.factId)).slice(0, 2);
  const showRows = items.length >= 3 && rows.length > 0;

  const bw = g.cw - u(10); // 右侧给硬阴影留位
  const padX = u(20);
  const padY = u(18);
  const redW = Math.round(bw * 0.34);
  const blueW = bw - redW - u(24);
  const frame = 3.5 * 2; // 描边占掉的宽度，box-sizing: border-box
  // 各盒子的真实内宽：文字宽度一律从这里算，保证不压到描边
  const blueIn = blueW - frame - padX * 2;
  const redIn = redW - frame - u(28);
  const paperIn = bw - frame - padX * 2;

  const titleSpec = { family: 'sans', weight: 900, w: bw - u(26), max: u(52), min: u(22), lines: 3 } as const;
  const subSpec = { family: 'sans', weight: 600, w: bw - u(24), max: u(25), min: u(13), lines: 3 } as const;
  const fixed =
    u(15) * 1.45 + u(14) + u(24) + padY * 2 + u(10) + u(14) * 1.45 + (showRows ? rows.length * (u(34) + u(28)) : 0) +
    u(14) + u(28) + 3.5 * 2 + u(40) * 3;
  const avail = g.bodyH - fixed - textHeight(hl.title, rs.title, titleSpec) - textHeight(hl.sub, rs.sub, subSpec);
  const numMax = Math.max(u(80), Math.min(u(132), avail / 0.96));
  // 蓝盒子：数字按实际字宽占位，单位紧跟其后
  const numSpec = { text: st?.value ?? '', family: 'display', weight: 400, w: Math.max(u(40), blueIn - u(150)), max: numMax } as const;
  const numW = st && numSpec.w > 0 ? fitTight(numSpec, u(14)) : 0;
  const unitW = Math.max(u(60), blueIn - numW - u(10));

  return (
    <>
      <GridLines w={g.w} h={g.h} step={24} color="rgba(18,18,18,0.09)" />
      <Halftone w={g.w} h={g.h} step={36} dot={2.2} color="rgba(18,18,18,0.18)" />
      <Halftone w={u(260)} h={u(260)} x={g.w - u(150)} y={u(126)} step={20} dot={5.2} color={DD.blue} />

      <Body g={g} style={{ zIndex: 1 }}>
        <div>
          <div style={{ ...ddBox, display: 'inline-block', background: DD.yellow }}>
            <T
              a={hl.kicker} b={rs.kicker} family="mono" weight={600} w={bw - u(32)} max={u(15)} min={u(10)} lines={2} tracking={0.04}
              color={DD.ink} colorB={DD.ink} bg={DD.yellow} bgB={DD.yellow} i={0} style={{ padding: `${u(7)}px ${u(12)}px` }}
            />
          </div>
          <div style={{ ...ddBox, background: DD.paper, marginTop: u(24), padding: `${padY}px ${padX}px` }}>
            <T a={hl.title} b={rs.title} {...titleSpec} w={paperIn} color={DD.ink} i={1} />
          </div>
        </div>

        <div style={{ display: 'flex', gap: u(24), alignItems: 'stretch' }}>
          <div style={{ ...ddBox, width: blueW, background: DD.blue, padding: `${padY}px ${padX}px` }}>
            {st ? (
              <>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: u(10) }}>
                  <T a={st.value} family="display" weight={400} w={numSpec.w} max={numMax} leading={0.96} color={DD.white} i={2} />
                  <T a={st.unit} family="sans" weight={800} w={unitW} max={u(40)} min={u(14)} lines={2} color={DD.white} i={2} />
                </div>
                <T a={st.label} family="mono" weight={600} w={blueIn - u(8)} max={u(14)} min={u(9.5)} lines={2} color={DD.white} style={{ marginTop: u(10) }} />
              </>
            ) : (
              <T a={poster.echo ?? hl.title} b={poster.echo ? undefined : rs.title} family="sans" weight={900} w={blueIn} max={u(60)} min={u(20)} lines={4} color={DD.white} i={2} />
            )}
          </div>

          <div style={{ ...ddBox, width: redW, background: DD.red, padding: `${padY}px ${u(14)}px`, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
            {second ? (
              <>
                <T a={second.value} family="display" weight={400} w={redIn} max={numMax * 0.82} leading={0.96} color={DD.ink} i={3} />
                <T a={second.unit} family="sans" weight={800} w={redIn} max={u(20)} min={u(12)} lines={3} color={DD.ink} style={{ marginTop: u(8) }} />
                <T a={second.label} family="mono" weight={700} w={redIn} max={u(15)} min={u(10)} lines={4} color={DD.ink} i={3} style={{ marginTop: u(8) }} />
              </>
            ) : (
              <T
                a={hl.tags[0] ?? '双面画册'} b={rs.tags[0] ?? '双面画册'} family="mono" weight={700} w={redIn} max={u(17)} min={u(11)} lines={5}
                color={DD.ink} colorB={DD.ink} i={3}
              />
            )}
          </div>
        </div>

        {showRows && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: u(18) }}>
            {rows.map((row: PosterItem, i: number) => (
              <div key={row.id} style={{ ...ddBox, background: DD.paper, padding: `${u(10)}px ${padX}px`, display: 'flex', alignItems: 'baseline', gap: u(12) }}>
                <T a={row.label} family="mono" weight={600} w={bw - frame - padX * 2 - u(24) - u(150) - u(56)} max={u(14)} min={u(10)} lines={2} color={DD.ink} i={4 + i} />
                <T a={row.value} family="display" weight={400} w={u(150)} max={u(34)} min={u(15)} align="right" color={DD.ink} i={4 + i} style={{ marginLeft: 'auto' }} />
                <T a={row.unit} family="sans" weight={700} w={u(56)} max={u(16)} min={u(10)} color={DD.ink} />
              </div>
            ))}
          </div>
        )}

        <div style={{ ...ddBox, background: DD.paper, padding: `${u(14)}px ${padX}px ${u(16)}px` }}>
          <T a={hl.sub} b={rs.sub} {...subSpec} w={paperIn} color={DD.ink} i={6} />
        </div>
      </Body>
    </>
  );
}

/* ---------- 3. 双面反差对撞：斜切双色块并置两组数据，专为跨平台彩蛋设计 ---------- */
type SideData = { label: string; value: string; unit: string };

export function SplitContrast({ c }: { c: LContext }) {
  const { g, u, hl, rs, poster, pal } = c;
  const st = poster.stat;
  const items = poster.items ?? [];
  const A: SideData | undefined = items[0] ?? (st ? { label: st.label, value: st.value, unit: st.unit } : undefined);
  const B: SideData | undefined = items[1];
  const echo = (poster.echo ?? hl.kicker).trim();

  const horizontal = g.narrow;
  const W = g.w;
  const zTop = g.top - u(14);
  const zH = Math.round(g.bodyH * (horizontal ? 0.52 : 0.6));
  const splitA = horizontal
    ? `0,0 ${W},0 ${W},${(zH * 0.46).toFixed(1)} 0,${(zH * 0.58).toFixed(1)}`
    : `0,0 ${(W * 0.6).toFixed(1)},0 ${(W * 0.42).toFixed(1)},${zH} 0,${zH}`;
  const splitB = horizontal
    ? `0,${(zH * 0.58).toFixed(1)} ${W},${(zH * 0.46).toFixed(1)} ${W},${zH} 0,${zH}`
    : `${(W * 0.6).toFixed(1)},0 ${W},0 ${W},${zH} ${(W * 0.42).toFixed(1)},${zH}`;

  const stripTop = zTop + zH + u(22);
  const stripH = g.footTop - 22 - stripTop;
  const safeW = horizontal ? g.cw : u(236);
  const valMax = horizontal ? u(132) : u(150);
  const tagW = u(150);

  const sideText = (it: SideData | undefined, cls: string, pos: object, bg: string, bgB: string | undefined, labelColor?: string) => (
    <div className={cls} style={{ position: 'absolute', width: safeW, ...pos }}>
      {it ? (
        <>
          <T a={it.label} family="mono" weight={600} w={safeW} max={u(14)} min={u(10)} lines={2} tracking={0.04} bg={bg} bgB={bgB} color={labelColor} />
          <T a={it.value} family="display" weight={400} w={safeW} max={valMax} leading={0.96} bg={bg} bgB={bgB} style={{ marginTop: u(8) }} />
          <T a={it.unit} family="sans" weight={700} w={safeW} max={u(24)} min={u(12)} lines={3} bg={bg} bgB={bgB} style={{ marginTop: u(8) }} />
        </>
      ) : (
        <T a={echo} family="sans" weight={900} w={safeW} max={u(64)} min={u(24)} lines={3} bg={bg} bgB={bgB} />
      )}
    </div>
  );

  return (
    <>
      <svg
        width={W} height={zH} viewBox={`0 0 ${W} ${zH}`} aria-hidden="true"
        style={{ position: 'absolute', left: 0, top: zTop, display: 'block' }}
      >
        <polygon points={splitA} className="sc-a" />
        <polygon points={splitB} className="sc-b" />
      </svg>

      {horizontal ? (
        <>
          {sideText(A, 'sc-txt', { left: g.p, top: zTop + u(22) }, pal.block, undefined, 'var(--on-block-muted)')}
          {sideText(B, 'sc-txt on-b', { left: g.p, top: zTop + zH * 0.58 + u(14) }, pal.accent, pal.hot)}
        </>
      ) : (
        <>
          {sideText(A, 'sc-txt', { left: g.p, top: zTop + u(30) }, pal.block, undefined, 'var(--on-block-muted)')}
          {sideText(B, 'sc-txt on-b', { left: W - g.p - safeW, top: zTop + u(30) }, pal.accent, pal.hot)}
        </>
      )}

      <div
        className="sc-tag" data-box="solid"
        style={{
          position: 'absolute', left: horizontal ? W * 0.5 : W * 0.51, top: zTop + zH * (horizontal ? 0.52 : 0.5),
          transform: 'translate(-50%, -50%) rotate(-6deg)', width: tagW, padding: `${u(7)}px 0`,
        }}
      >
        <T a={echo} family="mono" weight={700} w={tagW - u(8)} max={u(14)} min={u(10)} align="center" color="var(--body)" />
      </div>

      <Body g={{ ...g, top: stripTop, bodyH: stripH }}>
        <Kicker c={c} i={0} />
        <T a={hl.title} b={rs.title} family="sans" weight={700} w={g.cw} max={u(50)} min={u(22)} lines={3} color="var(--body)" i={1} style={{ marginTop: u(10) }} />
        <T a={hl.sub} b={rs.sub} family="sans" weight={500} w={g.cw} max={u(24)} min={u(12)} lines={2} color="var(--muted)" i={2} />
      </Body>
    </>
  );
}
