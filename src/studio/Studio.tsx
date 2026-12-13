/**
 * 海报编辑与沉浸浏览工作台。
 * 顶部固定控制栏：双面大开关、画幅、隐私护盾、沉浸浏览、数据核对、三种导出。
 */
import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { RATIOS, type Poster, type Ratio, type Topic } from '../../shared/types';
import { LAYOUT_META, TOPIC_LABEL } from '../../shared/constants';
import { useStudio } from '../state/studio';
import { PosterView } from '../engine/PosterView';
import { useLinter, useLinterTally, type LinterResult } from '../engine/linter';
import { pad2 } from '../engine/frame';
import { Scaled } from '../components/Scaled';
import { Dual, Icon, ModeSwitch } from '../components/ui';
import { ExportHost, useExporter } from './exporter';
import { Viewer } from './Viewer';
import { EditModal } from './EditModal';
import { DataDrawer } from './DataDrawer';

export function Studio({ onHome, onUpload }: { onHome: () => void; onUpload: () => void }) {
  return (
    <ExportHost>
      <StudioInner onHome={onHome} onUpload={onUpload} />
    </ExportHost>
  );
}

function StudioInner({ onHome, onUpload }: { onHome: () => void; onUpload: () => void }) {
  const s = useStudio();
  const [viewer, setViewer] = useState<number | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const dispatch = s.dispatch;

  // 全局快捷键：M 切换双面
  useEffect(() => {
    if (viewer !== null || editing) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      if (e.key === 'm' || e.key === 'M') dispatch({ type: 'toggleMode' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewer, editing, dispatch]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // 数据抽屉里点「被 n 张海报引用」→ 滚到对应海报并闪烁提示
  const jumpTo = useCallback((id: string) => {
    setDrawer(false);
    requestAnimationFrame(() => {
      const el = document.getElementById(`poster-${id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setFlash(id);
      window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1800);
    });
  }, []);

  const total = s.visible.length;

  return (
    <div className="studio">
      <TopBar onHome={onHome} onOpenViewer={() => setViewer(0)} onOpenDrawer={() => setDrawer(true)} />

      <main className="studio-main">
        <Heading total={total} onUpload={onUpload} onOpenDrawer={() => setDrawer(true)} />

        {total > 0 ? (
          <div className="grid" key={s.prefs.ratio}>
            {s.visible.map((poster, i) => (
              <PosterCard
                key={poster.id}
                poster={poster}
                index={i}
                total={total}
                flash={flash === poster.id}
                onOpen={() => setViewer(i)}
                onEdit={() => setEditing(poster.id)}
                onAudit={() => setDrawer(true)}
              />
            ))}
          </div>
        ) : (
          <div className="empty">
            <p>所有海报都被隐私护盾或手动隐藏过滤掉了。</p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => dispatch({ type: 'showAll' })}
            >
              恢复显示全部海报
            </button>
          </div>
        )}

        <HiddenTray />
      </main>

      {viewer !== null && s.visible[viewer] && <Viewer index={viewer} onClose={() => setViewer(null)} />}
      {editing && <EditModal id={editing} onClose={() => setEditing(null)} />}
      <DataDrawer open={drawer} onClose={() => setDrawer(false)} onJump={jumpTo} />
    </div>
  );
}

/* ---------- 顶部固定控制栏 ---------- */
function TopBar({ onHome, onOpenViewer, onOpenDrawer }: { onHome: () => void; onOpenViewer: () => void; onOpenDrawer: () => void }) {
  const s = useStudio();
  const ex = useExporter();
  const tally = useLinterTally(s.visible.map((p) => p.id));
  const masked = s.report.meta.maskedCount ?? 0;

  return (
    <header className="topbar">
      <div className="topbar-row">
        <button type="button" className="topbar-home" onClick={onHome}>
          {Icon.back}
          <span>首页</span>
        </button>
        <div className="topbar-brand">
          <span className="mono">个人年度总结</span>
          <strong>2026 双面画册</strong>
        </div>
        <ModeSwitch mode={s.prefs.mode} onChange={(mode) => s.dispatch({ type: 'mode', mode })} />
        <div className="topbar-actions">
          <button type="button" className="btn btn-primary" onClick={onOpenViewer}>
            {Icon.expand}
            沉浸浏览
          </button>
          <button type="button" className="btn" onClick={onOpenDrawer}>
            {Icon.data}
            数据核对
          </button>
          <span className="topbar-sep" aria-hidden="true" />
          <button type="button" className="btn" disabled={ex.busy || !s.visible.length} onClick={ex.exportZip}>
            {Icon.zip}
            全部导出 ZIP
          </button>
          <button type="button" className="btn" disabled={ex.busy || !s.visible.length} onClick={ex.exportLong}>
            {Icon.long}
            生成长图
          </button>
          <button type="button" className="btn" disabled={ex.busy || !s.visible.length} onClick={ex.exportShare}>
            {Icon.share}
            分享卡
          </button>
        </div>
      </div>

      <div className="topbar-row topbar-row-sub">
        <span className="topbar-label mono">画幅</span>
        <div className="seg" role="group" aria-label="画幅比例">
          {(Object.keys(RATIOS) as Ratio[]).map((r) => (
            <button
              key={r}
              type="button"
              className={s.prefs.ratio === r ? 'on' : ''}
              aria-pressed={s.prefs.ratio === r}
              onClick={() => s.dispatch({ type: 'ratio', ratio: r })}
            >
              {r}
              <small>{r === '3:4' ? '1440×1920 · 小红书' : '1080×1920 · 朋友圈'}</small>
            </button>
          ))}
        </div>

        <span className="topbar-label mono">隐私护盾</span>
        {(Object.keys(TOPIC_LABEL) as Topic[]).map((topic) => {
          const on = s.prefs.topics.includes(topic);
          return (
            <button
              key={topic}
              type="button"
              className={`btn btn-sm${on ? ' is-on' : ''}`}
              aria-pressed={on}
              onClick={() => s.dispatch({ type: 'topic', topic })}
            >
              {on ? Icon.check : Icon.hide}
              {TOPIC_LABEL[topic]}
            </button>
          );
        })}
        <span className="chip" title="手机号、身份证号、银行卡号、订单号始终自动打码，不需要手动开启">
          {Icon.lock}
          自动脱敏{masked ? ` · 已处理 ${masked} 处` : ' · 已开启'}
        </span>

        <span className="topbar-status mono">
          {s.visible.length} 张{s.hiddenCount ? ` · 已隐藏 ${s.hiddenCount}` : ''}
          {tally ? ` · 设计检查 ${tally.replace('/', '/')} 通过` : ''}
        </span>
      </div>
    </header>
  );
}

/* ---------- 标题区：年度主题词随模式切换 ---------- */
function Heading({ total, onUpload, onOpenDrawer }: { total: number; onUpload: () => void; onOpenDrawer: () => void }) {
  const s = useStudio();
  const m = s.report.meta;
  return (
    <section className="studio-head">
      <div className="studio-head-main">
        <span className="eyebrow mono">
          {s.sample ? '示例演示模式' : `${s.report.owner} · ${s.report.year}`}
        </span>
        <h1 className="studio-title">
          <Dual a={s.report.theme.hl} b={s.report.theme.rs} mode={s.prefs.mode} />
        </h1>
        <p className="studio-sub">
          {total} 张海报。点海报全屏浏览，或逐张修改、换版式、调整顺序。
          <Dual
            a=" 高光态适合直接发朋友圈与小红书。"
            b=" 锐评态每一句都有数据出处。"
            mode={s.prefs.mode}
          />
        </p>
        {!s.sample && (
          <button type="button" className="studio-meta mono" onClick={onOpenDrawer}>
            {m.platformCount} 个平台 · {m.factCount} 条数据
            {m.maskedCount ? ` · 已自动脱敏 ${m.maskedCount} 处` : ''}
            {m.model ? ` · 模型 ${m.model}` : ''} · 点击核对原始数据
          </button>
        )}
      </div>

      {s.sample && (
        <aside className="sample-banner" role="note">
          <strong>
            {Icon.info}
            示例演示模式
          </strong>
          <span>
            以下 {total} 张海报来自内置样本「科技博主 2026 年度双面样本」，用来完整演示双面切换、换版式与高清导出，不是你的实时分析结果。
          </span>
          <span className="sample-banner-actions">
            <button type="button" className="btn btn-sm" onClick={onOpenDrawer}>
              查看样本数据
            </button>
            <button type="button" className="btn btn-sm btn-primary" onClick={onUpload}>
              {Icon.upload}
              上传我的截图
            </button>
          </span>
        </aside>
      )}
    </section>
  );
}

/* ---------- 海报卡片 ---------- */
function LintBadge({ result }: { result: LinterResult | undefined }) {
  if (!result) return <span className="lint lint-pending mono">排版检查中…</span>;
  if (result.ok) {
    return (
      <span className="lint lint-ok mono">
        {Icon.check}
        设计检查通过
      </span>
    );
  }
  return (
    <span className="lint lint-bad mono" title={result.issues.map((i) => i.msg).join('\n')}>
      {Icon.alert}
      需检查 {result.issues.length} 处
    </span>
  );
}

function PosterCard({ poster, index, total, flash, onOpen, onEdit, onAudit }: {
  poster: Poster; index: number; total: number; flash: boolean; onOpen: () => void; onEdit: () => void; onAudit: () => void;
}) {
  const s = useStudio();
  const ex = useExporter();
  const lint = useLinter(poster.id);
  const { w, h } = RATIOS[s.prefs.ratio];
  const auditIssue = s.report.audit.issues.find((i) => i.posterId === poster.id);

  return (
    <article className={`card${flash ? ' is-flash' : ''}`} id={`poster-${poster.id}`} style={{ '--i': Math.min(index, 10) } as CSSProperties}>
      <button type="button" className="card-poster" onClick={onOpen} aria-label={`全屏浏览第 ${index + 1} 张海报`} title="点击全屏浏览">
        <Scaled w={w} h={h}>
          <PosterView
            poster={poster}
            allSeries={s.report.series}
            mode={s.prefs.mode}
            ratio={s.prefs.ratio}
            ctx={{ index: index + 1, total, owner: s.report.owner, grounded: s.report.audit.grounded[poster.id] ?? poster.factIds.length }}
          />
        </Scaled>
      </button>

      <div className="card-cap">
        <span className="mono card-cap-id" title={LAYOUT_META[poster.layout]?.desc}>
          {pad2(index + 1)} · {poster.layout}
        </span>
        <LintBadge result={lint} />
      </div>

      {auditIssue && (
        <button type="button" className="card-audit" onClick={onAudit}>
          {Icon.alert}
          {auditIssue.tokens.length} 处数字未能在截图里找到：{auditIssue.tokens.slice(0, 4).join('、')} — 去核对
        </button>
      )}

      <div className="card-tools">
        <button type="button" className="btn btn-sm" onClick={onEdit}>
          {Icon.edit}
          编辑
        </button>
        <button type="button" className="btn btn-sm" onClick={() => s.dispatch({ type: 'restyle', id: poster.id })}>
          {Icon.swap}
          换一版
        </button>
        <button
          type="button" className="btn btn-sm btn-icon" aria-label="上移" disabled={index === 0}
          onClick={() => s.dispatch({ type: 'move', id: poster.id, dir: -1 })}
        >
          {Icon.up}
        </button>
        <button
          type="button" className="btn btn-sm btn-icon" aria-label="下移" disabled={index === total - 1}
          onClick={() => s.dispatch({ type: 'move', id: poster.id, dir: 1 })}
        >
          {Icon.down}
        </button>
        <button type="button" className="btn btn-sm" onClick={() => s.dispatch({ type: 'hide', id: poster.id })}>
          {Icon.hide}
          隐藏
        </button>
        <span className="card-tools-sep" aria-hidden="true" />
        <button type="button" className="btn btn-sm" disabled={ex.busy} onClick={() => ex.exportOne(poster, index, 'png')}>
          PNG
        </button>
        <button type="button" className="btn btn-sm" disabled={ex.busy} onClick={() => ex.exportOne(poster, index, 'jpeg')}>
          JPG
        </button>
      </div>
    </article>
  );
}

/* ---------- 已隐藏的海报 ---------- */
function HiddenTray() {
  const s = useStudio();
  const dispatch = s.dispatch;
  const hidden = s.report.posters.filter((p) => !s.visible.some((v) => v.id === p.id));
  if (!hidden.length) return null;
  const byTopic = (p: Poster) => p.topics.some((t) => s.prefs.topics.includes(t));
  // 被隐私护盾过滤的海报：关掉对应的过滤项即可恢复；手动隐藏的直接恢复
  const restore = (p: Poster) =>
    byTopic(p)
      ? p.topics.forEach((t) => s.prefs.topics.includes(t) && dispatch({ type: 'topic', topic: t }))
      : dispatch({ type: 'unhide', id: p.id });

  return (
    <section className="tray" aria-label="已隐藏的海报">
      <div className="tray-head">
        <span className="mono">已隐藏 {hidden.length} 张</span>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => dispatch({ type: 'showAll' })}
        >
          {Icon.show}
          全部恢复
        </button>
      </div>
      <div className="tray-list">
        {hidden.map((p) => (
          <span key={p.id} className="tray-item">
            <span className="tray-title">{p.hl.title}</span>
            {byTopic(p) && <span className="tray-why mono">隐私护盾</span>}
            <button type="button" className="btn btn-sm btn-icon" aria-label="恢复这张海报" onClick={() => restore(p)}>
              {Icon.show}
            </button>
          </span>
        ))}
      </div>
    </section>
  );
}
