/**
 * 海报编辑弹窗：左栏实时预览，右栏按「高光 / 锐评」两个页签分别修改文案；
 * 核心数字与列表是两种模式共用的数据。改了带来源的数字，会同步修正来源数据并更新所有引用它的海报。
 */
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import type { Copy, Mode, PosterItem, PosterStat } from '../../shared/types';
import { RATIOS } from '../../shared/types';
import { useStudio } from '../state/studio';
import { PosterView } from '../engine/PosterView';
import { clearLinter } from '../engine/linter';
import { Scaled } from '../components/Scaled';
import { Icon, ModeSwitch } from '../components/ui';

interface Draft {
  hl: Copy;
  rs: Copy;
  stat?: PosterStat;
  items: PosterItem[];
  echo: string;
  tagsA: string;
  tagsB: string;
  notesA: string;
  notesB: string;
}

const splitTags = (t: string) =>
  t
    .split(/[/／,，、]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .slice(0, 6)
    .map((x) => x.slice(0, 18));
const splitNotes = (t: string) =>
  t
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean);
const joinTags = (t: string[]) => t.join(' / ');

function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="field">
      <span className="field-label mono">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function EditModal({ id, onClose }: { id: string; onClose: () => void }) {
  const s = useStudio();
  const poster = s.report.posters.find((p) => p.id === id);
  const [tab, setTab] = useState<Mode>(s.prefs.mode);
  const [draft, setDraft] = useState<Draft | null>(() =>
    poster
      ? {
          hl: { ...poster.hl },
          rs: { ...poster.rs },
          stat: poster.stat ? { ...poster.stat } : undefined,
          items: (poster.items ?? []).map((it) => ({ ...it })),
          echo: poster.echo ?? '',
          tagsA: joinTags(poster.hl.tags),
          tagsB: joinTags(poster.rs.tags),
          notesA: poster.hl.notes.join('\n'),
          notesB: poster.rs.notes.join('\n'),
        }
      : null,
  );

  useEffect(() => () => clearLinter(`${id}:edit`), [id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  const factById = useMemo(() => new Map(s.report.facts.map((f) => [f.id, f])), [s.report.facts]);

  if (!poster || !draft) return null;
  const d = draft;
  const patch = (p: Partial<Draft>) => setDraft((prev) => (prev ? { ...prev, ...p } : prev));
  const setCopy = (m: Mode, key: 'kicker' | 'title' | 'sub', v: string) => {
    const side = m === 'highlight' ? 'hl' : 'rs';
    setDraft((prev) => (prev ? { ...prev, [side]: { ...prev[side], [key]: v } } : prev));
  };
  const setStat = (key: keyof PosterStat, v: string) =>
    setDraft((prev) => (prev && prev.stat ? { ...prev, stat: { ...prev.stat, [key]: v } } : prev));
  const setItem = (i: number, key: 'label' | 'value' | 'unit', v: string) =>
    setDraft((prev) =>
      prev ? { ...prev, items: prev.items.map((it, j) => (j === i ? { ...it, [key]: v } : it)) } : prev,
    );

  const c = tab === 'highlight' ? d.hl : d.rs;
  const statFact = d.stat?.factId ? factById.get(d.stat.factId) : undefined;
  const statChanged = !!statFact && d.stat?.value.trim() !== statFact.value;
  const previewId = `${id}:edit`;
  const preview = {
    ...poster,
    id: previewId,
    hl: { ...d.hl, tags: splitTags(d.tagsA), notes: splitNotes(d.notesA) },
    rs: { ...d.rs, tags: splitTags(d.tagsB), notes: splitNotes(d.notesB) },
    stat: d.stat,
    items: d.items,
    echo: d.echo.trim() || undefined,
  };
  const { w, h } = RATIOS[s.prefs.ratio];
  const idx = s.visible.findIndex((p) => p.id === id);

  const save = (e: FormEvent) => {
    e.preventDefault();
    const hl = { kicker: d.hl.kicker.trim(), title: d.hl.title.trim(), sub: d.hl.sub.trim(), tags: splitTags(d.tagsA), notes: splitNotes(d.notesA) };
    const rs = { kicker: d.rs.kicker.trim(), title: d.rs.title.trim(), sub: d.rs.sub.trim(), tags: splitTags(d.tagsB), notes: splitNotes(d.notesB) };
    if (!hl.title || !rs.title) return;
    s.dispatch({
      type: 'patch',
      id,
      hl,
      rs,
      stat: d.stat?.value.trim() ? { ...d.stat, value: d.stat.value.trim() } : undefined,
      items: d.items.filter((it) => it.label.trim()),
      echo: d.echo.trim() || undefined,
    });
    onClose();
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form className="modal" role="dialog" aria-modal="true" aria-label="编辑海报" onSubmit={save}>
        <header className="modal-head">
          <strong>编辑海报</strong>
          <span className="mono modal-page">第 {idx + 1 < 1 ? '—' : idx + 1} 张 · {poster.layout}</span>
          <ModeSwitch compact mode={tab} onChange={setTab} />
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            {Icon.close}
          </button>
        </header>

        <div className="modal-body">
          <div className="modal-preview">
            <Scaled w={w} h={h}>
              <PosterView
                poster={preview}
                allSeries={s.report.series}
                mode={tab}
                ratio={s.prefs.ratio}
                ctx={{ index: Math.max(1, idx + 1), total: s.visible.length || 1, owner: s.report.owner, grounded: s.report.audit.grounded[id] ?? poster.factIds.length }}
              />
            </Scaled>
            <span className="mono modal-preview-note">实时预览 · 左右切换页签分别编辑两套文案</span>
          </div>

          <div className="modal-form">
            <Field label="小标题">
              <input value={c.kicker} maxLength={40} onChange={(e) => setCopy(tab, 'kicker', e.target.value)} />
            </Field>
            <Field label="主文案（1—3 句短句）">
              <textarea rows={2} value={c.title} onChange={(e) => setCopy(tab, 'title', e.target.value)} />
            </Field>
            <Field label="副文案">
              <textarea rows={2} value={c.sub} onChange={(e) => setCopy(tab, 'sub', e.target.value)} />
            </Field>
            <Field label="标签（用 / 分隔）">
              <input
                value={tab === 'highlight' ? d.tagsA : d.tagsB}
                onChange={(e) => patch(tab === 'highlight' ? { tagsA: e.target.value } : { tagsB: e.target.value })}
              />
            </Field>
            <Field label="逐条点评（每行一条，对应下方列表的顺序）">
              <textarea
                rows={2}
                value={tab === 'highlight' ? d.notesA : d.notesB}
                onChange={(e) => patch(tab === 'highlight' ? { notesA: e.target.value } : { notesB: e.target.value })}
              />
            </Field>

            <fieldset className="modal-shared">
              <legend>共用数据 · 两种模式通用</legend>
              {d.stat && (
                <div className="modal-stat">
                  <Field label="核心数字">
                    <input
                      inputMode="decimal"
                      value={d.stat.value}
                      onChange={(e) => setStat('value', e.target.value)}
                    />
                  </Field>
                  <Field label="单位">
                    <input value={d.stat.unit} maxLength={12} onChange={(e) => setStat('unit', e.target.value)} />
                  </Field>
                  <Field label="数字说明">
                    <input value={d.stat.label} maxLength={40} onChange={(e) => setStat('label', e.target.value)} />
                  </Field>
                </div>
              )}
              <Field label={poster.layout === 'repeat-type' || poster.layout === 'split-contrast' ? '重复短语 / 连接词' : '短语（重复排印、反差对撞版式使用）'}>
                <input value={d.echo} maxLength={24} onChange={(e) => patch({ echo: e.target.value })} />
              </Field>

              <div className="modal-items">
                <span className="field-label mono">数据条目</span>
                {d.items.map((it, i) => {
                  const fact = it.factId ? factById.get(it.factId) : undefined;
                  return (
                    <div className="modal-item" key={i}>
                      <input value={it.label} placeholder="名称" onChange={(e) => setItem(i, 'label', e.target.value)} />
                      <input
                        inputMode="decimal"
                        value={it.value}
                        placeholder="数值"
                        aria-label="数值"
                        onChange={(e) => setItem(i, 'value', e.target.value)}
                      />
                      <input value={it.unit} placeholder="单位" aria-label="单位" onChange={(e) => setItem(i, 'unit', e.target.value)} />
                      <button type="button" className="btn btn-sm btn-icon" aria-label="删除这一条" onClick={() => patch({ items: d.items.filter((_, j) => j !== i) })}>
                        {Icon.trash}
                      </button>
                      {fact && <span className="modal-item-src mono">来自截图：{fact.label} = {fact.value} {fact.unit}</span>}
                    </div>
                  );
                })}
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={d.items.length >= 8}
                  onClick={() => patch({ items: [...d.items, { id: `n${Date.now()}`, label: '', value: '', unit: '' }] })}
                >
                  {Icon.plus}
                  添加一条
                </button>
              </div>
            </fieldset>
          </div>
        </div>

        <footer className="modal-foot">
          <span className="modal-hint">
            {statChanged ? (
              <>
                {Icon.alert}
                这个数字来自截图识别结果，保存后会同步修正来源数据，并更新所有引用它的海报。
              </>
            ) : (
              '两套文案各改各的，数据只有一份。'
            )}
          </span>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={!d.hl.title.trim() || !d.rs.title.trim()}>
            保存修改
          </button>
        </footer>
      </form>
    </div>
  );
}
