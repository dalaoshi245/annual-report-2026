/**
 * 工作台状态仓库。
 * 报告（数据 + 海报）与界面偏好（模式、画幅、隐私过滤、手动隐藏）放在一起，
 * 所有编辑都走 reducer，便于「修正一个数字 → 同步到所有引用它的海报」这类联动。
 */
import { createContext, useContext, useMemo, useReducer, type ReactNode } from 'react';
import type { Copy, Mode, Poster, PosterItem, PosterStat, Ratio, Report, Topic } from '../../shared/types';
import { restyleOptions } from '../../shared/eligibility';
import { auditReport, withFactValue } from '../../shared/normalize';

export interface Prefs {
  mode: Mode;
  ratio: Ratio;
  /** 隐私护盾：被过滤的话题 */
  topics: Topic[];
  /** 用户手动隐藏的海报 */
  hidden: string[];
}

export interface StudioState {
  report: Report;
  prefs: Prefs;
  sample: boolean;
  /** 每张海报点过几次「换一版」，用于在候选里循环 */
  styleCounts: Record<string, number>;
}

export type Action =
  | { type: 'mode'; mode: Mode }
  | { type: 'toggleMode' }
  | { type: 'ratio'; ratio: Ratio }
  | { type: 'topic'; topic: Topic }
  | { type: 'hide'; id: string }
  | { type: 'unhide'; id: string }
  | { type: 'showAll' }
  | { type: 'move'; id: string; dir: -1 | 1 }
  | { type: 'restyle'; id: string }
  | { type: 'fact'; id: string; value: string }
  | { type: 'patch'; id: string; hl?: Copy; rs?: Copy; stat?: PosterStat; items?: PosterItem[]; echo?: string };

export const visiblePosters = (s: Pick<StudioState, 'report' | 'prefs'>): Poster[] =>
  s.report.posters.filter((p) => !s.prefs.hidden.includes(p.id) && !p.topics.some((t) => s.prefs.topics.includes(t)));

export const seriesOf = (report: Report, poster: Poster) =>
  poster.seriesIds.map((id) => report.series.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s);

function reaudit(report: Report): Report {
  return { ...report, audit: auditReport(report) };
}

function reducer(state: StudioState, action: Action): StudioState {
  switch (action.type) {
    case 'mode':
      return { ...state, prefs: { ...state.prefs, mode: action.mode } };
    case 'toggleMode':
      return { ...state, prefs: { ...state.prefs, mode: state.prefs.mode === 'highlight' ? 'roast' : 'highlight' } };
    case 'ratio':
      return { ...state, prefs: { ...state.prefs, ratio: action.ratio } };
    case 'topic': {
      const has = state.prefs.topics.includes(action.topic);
      return { ...state, prefs: { ...state.prefs, topics: has ? state.prefs.topics.filter((t) => t !== action.topic) : [...state.prefs.topics, action.topic] } };
    }
    case 'hide':
      return state.prefs.hidden.includes(action.id) ? state : { ...state, prefs: { ...state.prefs, hidden: [...state.prefs.hidden, action.id] } };
    case 'unhide':
      return { ...state, prefs: { ...state.prefs, hidden: state.prefs.hidden.filter((id) => id !== action.id) } };
    case 'showAll':
      return { ...state, prefs: { ...state.prefs, hidden: [], topics: [] } };
    case 'move': {
      const vis = visiblePosters(state).map((p) => p.id);
      const i = vis.indexOf(action.id);
      const target = vis[i + action.dir];
      if (i < 0 || !target) return state;
      const posters = [...state.report.posters];
      const from = posters.findIndex((p) => p.id === action.id);
      const [moved] = posters.splice(from, 1);
      const to = posters.findIndex((p) => p.id === target);
      posters.splice(action.dir < 0 ? to : to + 1, 0, moved);
      return { ...state, report: { ...state.report, posters } };
    }
    case 'restyle': {
      const poster = state.report.posters.find((p) => p.id === action.id);
      if (!poster) return state;
      const options = restyleOptions(poster, seriesOf(state.report, poster));
      if (!options.length) return state;
      const n = state.styleCounts[action.id] ?? 0;
      const next = options[n % options.length];
      return {
        ...state,
        styleCounts: { ...state.styleCounts, [action.id]: n + 1 },
        report: {
          ...state.report,
          posters: state.report.posters.map((p) => (p.id === action.id ? { ...p, layout: next.layout, palette: next.palette } : p)),
        },
      };
    }
    case 'fact': {
      const next = withFactValue(state.report, action.id, action.value);
      return next === state.report ? state : { ...state, report: next };
    }
    case 'patch': {
      const poster = state.report.posters.find((p) => p.id === action.id);
      if (!poster) return state;
      let report = state.report;
      // 改了带来源的数字：先修正来源数据（会同步到所有引用它的海报），再套用其余修改
      const stat = action.stat ?? poster.stat;
      if (stat?.factId && stat.value !== poster.stat?.value) report = withFactValue(report, stat.factId, stat.value);
      (action.items ?? []).forEach((item, i) => {
        const old = poster.items?.[i];
        if (old?.factId && item.value !== old.value) report = withFactValue(report, old.factId, item.value);
      });
      const posters = report.posters.map((p) =>
        p.id === action.id
          ? {
              ...p,
              hl: action.hl ? { ...p.hl, ...action.hl } : p.hl,
              rs: action.rs ? { ...p.rs, ...action.rs } : p.rs,
              stat: action.stat ? { ...action.stat } : p.stat,
              items: action.items ? action.items.map((it) => ({ ...it })) : p.items,
              echo: action.echo !== undefined ? action.echo : p.echo,
            }
          : p,
      );
      return { ...state, report: reaudit({ ...report, posters }) };
    }
    default:
      return state;
  }
}

export const initialPrefs = (mode: Mode = 'highlight'): Prefs => ({ mode, ratio: '3:4', topics: [], hidden: [] });

export function createState(report: Report, sample: boolean, prefs?: Partial<Prefs>): StudioState {
  return { report, sample, prefs: { ...initialPrefs(), ...prefs }, styleCounts: {} };
}

interface StudioApi extends StudioState {
  dispatch: (a: Action) => void;
  visible: Poster[];
  hiddenCount: number;
  share: Poster | undefined;
}

const Ctx = createContext<StudioApi | null>(null);

export function StudioProvider({ initial, children }: { initial: StudioState; children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial);
  const visible = useMemo(() => visiblePosters(state), [state.report, state.prefs.hidden, state.prefs.topics]);
  const value = useMemo<StudioApi>(
    () => ({
      ...state,
      dispatch,
      visible,
      hiddenCount: state.report.posters.length - visible.length,
      share: [...state.report.posters].reverse().find((p) => p.role === 'share') ?? state.report.posters[state.report.posters.length - 1],
    }),
    [state, visible],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStudio(): StudioApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStudio 必须在 StudioProvider 内使用');
  return v;
}
