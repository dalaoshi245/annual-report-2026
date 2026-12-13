/**
 * 版式注册表。新增版式：写组件 → 在这里登记 → shared/constants.ts 的 LAYOUTS 里补一条说明。
 */
import type { LayoutId } from '../../../shared/types';
import type { LayoutComponent } from '../frame';
import { GiantNumber, IdentityManifesto, KleinMinimal, MagazineCover } from './basic';
import { RepeatType, SplitContrast, SwissDiandian } from './type';
import { CoverRoute, GeekMatrix, RankingEditorial, TimelineBlocks } from './data';

export const LAYOUTS: Record<LayoutId, LayoutComponent> = {
  'magazine-cover': MagazineCover,
  'giant-number': GiantNumber,
  'repeat-type': RepeatType,
  'swiss-diandian': SwissDiandian,
  'klein-minimal': KleinMinimal,
  'cover-route': CoverRoute,
  'geek-matrix': GeekMatrix,
  'ranking-editorial': RankingEditorial,
  'split-contrast': SplitContrast,
  'timeline-blocks': TimelineBlocks,
  'identity-manifesto': IdentityManifesto,
};
