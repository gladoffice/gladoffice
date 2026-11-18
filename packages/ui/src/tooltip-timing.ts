// SPDX-License-Identifier: Apache-2.0
// One tooltip timing for every tooltip the suite draws (docs/spec/shell.md, UI consistency),
// the Windows/Office ScreenTip standard.

/** before a tooltip shows on a resting pointer or keyboard focus */
export const TOOLTIP_DELAY_MS = 500
/** before the next tooltip shows while warm: one was visible less than TOOLTIP_WARM_MS ago */
export const TOOLTIP_RESHOW_MS = 100
/** how long after a tooltip hides the next one still counts as warm */
export const TOOLTIP_WARM_MS = 500
/** a tooltip hides by itself after the pointer rests this long on the same control */
export const TOOLTIP_AUTO_HIDE_MS = 5000
