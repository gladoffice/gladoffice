// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.

/**
 * Custom schema mirroring the docx-engine Block model 1:1.
 * Every top-level node carries `docxIndex` (patch anchor, null = new) and
 * `aiChanged` (diff highlighting for AI edits).
 */

export {
  searchPluginKey,
  SearchHighlightExtension,
  pendingCommentPluginKey,
  PendingCommentHighlightExtension,
  resolvedCommentsPluginKey,
  ResolvedCommentsExtension,
} from './decoration-extensions/highlights'
export {
  resolveTabTarget,
  tabSegmentWidth,
  sameVisualLine,
  TabStopExtension,
} from './decoration-extensions/tab-stops'
export type { TabStopStorage, TabTargetInput, TabTarget } from './decoration-extensions/tab-stops'
export {
  DropCapExtension,
  WsRunLineHeightExtension,
  eaHintQuoteRanges,
  EaHintQuotesExtension,
  ParaBorderMergeExtension,
  SdtExtension,
  MoveRevisionExtension,
  ParaMarkDelExtension,
  PPrChangeExtension,
} from './decoration-extensions/paragraph-marks'
