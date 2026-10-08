// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from apps/docs/src/renderer/editor/numbering.ts.
// Modified by GladOffice: browser adaptation and branding.
// Implementation lives in the engine (parse-time TOC numbering reuses it);
// this module keeps the historical import path for the editor.
export {
  bulletMarkerScale,
  computeListMarkerInfos,
  computeListMarkers,
  formatNumber,
  markerTabAdvance,
  type ListItemRef,
  type ListMarkerInfo,
} from '@gladoffice/docx-engine'
