// SPDX-License-Identifier: Apache-2.0
/** The annotation tools' style: the Review tab's current one, or these defaults headless. */
export interface AnnotStyle {
  /** CSS hex colours. */
  strokeColor: string;
  fillColor: string | null;
  strokeWidth: number;
  /** 0..1 */
  opacity: number;
  fontSize: number;
  textColor: string;
  highlightColor: string;
}

export const DEFAULT_ANNOT_STYLE: Readonly<AnnotStyle> = {
  strokeColor: '#e11d1d',
  fillColor: null,
  strokeWidth: 2,
  opacity: 1,
  fontSize: 12,
  textColor: '#111111',
  highlightColor: '#ffeb3b',
};
