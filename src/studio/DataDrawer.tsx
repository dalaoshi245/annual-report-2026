/**
 * 原始数据核对 / 溯源抽屉。
 * 按截图分组列出识别出的每一条数据，数值可直接修正；
 * 修正后会同步到所有引用它的海报。底部是数字溯源审计的结果。
 */
import { useEffect, useMemo, useState } from 'react';
import type { Fact, Series } from '../../shared/types';
import { CATEGORY_LABEL } from '../../shared/constants';
import { useStudio } from '../state/studio';
import { Icon } from '../components/ui';

const STATUS_TEXT = {
  duplicate: '重复截图，分析时已自动跳过',
  failed: '这张截图没能读取出来，可以重新上传',
  unread: '未读取',
} as const;

export function DataDrawer({ open, onClose, onJump }: { open: boolean; onClose: () => void; onJump: (posterId: string) => void }) {
  const s = useStudio();
  const report = s.report;
  const [edits, setEdits] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.modal')) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const factById = useMemo(() => new Map(report.facts.map((f) => [f.id, f])), [report.facts]);
  const factsByImage = useMemo(() => {
    const m = new Map<string, Fact[]>();
    for (const f of report.facts) {
      if (!m.has(f.imageId)) m.set(f.imageId, []);
      m.get(f.imageId)!.push(f);
    }
    return m;
  }, [report.facts]);
  const seriesByImage = useMemo(() => {
    const m = new Map<string, Series[]>();
    for (const x of report.series) {
      if (!m.has(x.imageId)) m.set(x.imageId, []);
      m.get(x.imageId)!.push(x);
    }
    return m;
  }, [report.series]);
  // 每条数据被哪些海报引用
  const usedBy = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of report.posters) {
      const ids = new Set([...p.factIds, ...(p.stat?.factId ? [p.stat.factId] : []), ...(p.items ?? []).map((it) => it.factId).filter((x): x is string => !!x)]);
      for (const id of ids) {
        if (!m.has(id)) m.set(id, []);
        m.get(id)!.push(p.id);
      }
    }
    return m;
  }, [report.posters]);

  const commit = (id: string) => {
    const v = edits[id];
    setEdits((e) => {
      const next = { ...e };
      delete next[id];
      return next;
    });
    const f = factById.get(id);
    if (!f || v === undefined) return;
    if (v.trim() && v.trim() !== f.value) s.dispatch({ type: 'fact', id, value: v });
  };

  const audit = report.audit;
  const issuePosters = audit.issues
    .map((i) => ({ issue: i, poster: report.posters.find((p) => p.id === i.posterId) }))
    .filter((x) => !!x.poster);

  return (
    <>
      <div className={`drawer-backdrop${open ? ' is-open' : ''}`} onClick={onClose} aria-hidden="true" />
      <aside className={`drawer${open ? ' is-open' : ''}`} aria-label="原始数据核对" aria-hidden={!open}>
        <header className="drawer-head">
          <div>
            <strong>原始数据核对</strong>
            <span className="mono drawer-sum">
              {report.meta.imageCount} 张截图 · {report.facts.length} 条数据 · {report.meta.platformCount} 个平台
              {report.meta.duplicateCount ? ` · ${report.meta.duplicateCount} 张重复已跳过` : ''}
              {report.meta.maskedCount ? ` · 已自动脱敏 ${report.meta.maskedCount} 处` : ''}
            </span>
          </div>
          <button type="button" className="btn btn-sm btn-icon" onClick={onClose} aria-label="关闭">
            {Icon.close}
          </button>
        </header>

        {s.sample && (
          <p className="drawer-note">
            {Icon.info}
            当前是内置示例数据，缩略图为合成的示意卡，不是任何人的真实截图。
          </p>
        )}

        <div className="drawer-scroll">
          <section className={`dcard ${audit.issues.length ? 'is-bad' : 'is-ok'}`}>
            <strong className="dcard-title">
              {audit.issues.length ? Icon.alert : Icon.check}
              数字溯源审计
            </strong>
            <p>
              已逐个核对文案里的 {audit.checked} 个数字，
              {audit.issues.length
                ? `其中 ${audit.issues.length} 张海报有对不上截图的数字。没有替你改写，请核对后手动修正。`
                : '全部能在你上传的截图里找到出处。'}
            </p>
            {issuePosters.map(({ issue, poster }) => (
              <button key={issue.posterId} type="button" className="dcard-link" onClick={() => onJump(issue.posterId)}>
                <span className="mono">第 {report.posters.indexOf(poster!) + 1} 张</span>
                <span className="dcard-link-title">{poster!.hl.title}</span>
                <span className="dcard-tokens mono">{issue.tokens.join('、')}</span>
              </button>
            ))}
          </section>

          {report.images.map((im) => {
            const facts = factsByImage.get(im.id) ?? [];
            const list = seriesByImage.get(im.id) ?? [];
            return (
              <section className="dimg" key={im.id}>
                <div className="dimg-head">
                  <img src={im.thumb} alt="" className="dimg-thumb" />
                  <div className="dimg-meta">
                    <strong>{im.platform}</strong>
                    <span className="mono">
                      {im.name} · {CATEGORY_LABEL[im.category]}
                      {im.period ? ` · ${im.period}` : ''}
                    </span>
                    {im.summary && <span className="dimg-summary">{im.summary}</span>}
                  </div>
                </div>

                {im.status !== 'read' || !facts.length ? (
                  <p className="dimg-status">{im.status !== 'read' ? STATUS_TEXT[im.status as keyof typeof STATUS_TEXT] : '没有从这张图里读到结构化数据'}</p>
                ) : (
                  <ul className="dfacts">
                    {facts.map((f) => {
                      const used = usedBy.get(f.id) ?? [];
                      return (
                        <li key={f.id}>
                          <span className="dfact-label" title={f.label}>
                            {f.label}
                          </span>
                          <span className="dfact-input">
                            <input
                              value={edits[f.id] ?? f.value}
                              aria-label={`${f.label} 的数值`}
                              onChange={(e) => setEdits((ed) => ({ ...ed, [f.id]: e.target.value }))}
                              onBlur={() => commit(f.id)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                            />
                            <span className="dfact-unit">{f.unit}</span>
                          </span>
                          {used.length > 0 && (
                            <button type="button" className="dused" onClick={() => onJump(used[0])} title={used.map((id) => report.posters.find((p) => p.id === id)?.hl.title).join('\n')}>
                              被 {used.length} 张海报引用
                            </button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}

                {list.length > 0 && (
                  <details className="dseries">
                    <summary className="mono">{list.length} 组结构化数据（图表直接渲染这些原始数值）</summary>
                    {list.map((x) => (
                      <div key={x.id} className="dseries-item">
                        <span className="mono dseries-name">
                          {x.name} · {x.points.length} 个点
                        </span>
                        <div className="dseries-pts mono">
                          {x.points.slice(0, 24).map((p, i) => (
                            <span key={i}>
                              {p.k} {p.v}
                              {x.unit ? ` ${x.unit}` : ''}
                            </span>
                          ))}
                          {x.points.length > 24 && <span>… 共 {x.points.length} 个</span>}
                        </div>
                      </div>
                    ))}
                  </details>
                )}
              </section>
            );
          })}
        </div>
      </aside>
    </>
  );
}
