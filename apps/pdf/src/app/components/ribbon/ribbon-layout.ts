// SPDX-License-Identifier: Apache-2.0
/**
 * How the ribbon fits a narrow window (docs/spec/editors.md, PDF ribbon and adding
 * pages): tabs that do not fit go into a "…" menu, and command groups collapse into
 * group menus from the last one back. Pure, so it is tested without layout.
 */

/** Which tabs stay in the strip; the current tab always does. Indices keep their order. */
export function fitTabs(
  widths: number[],
  available: number,
  moreWidth: number,
  current: number,
): { visible: number[]; hidden: number[] } {
  const all = widths.map((_, i) => i);
  const sum = (list: number[]) => list.reduce((total, i) => total + widths[i]!, 0);
  if (sum(all) <= available) return { visible: all, hidden: [] };
  const budget = available - moreWidth;
  const visible: number[] = [];
  for (const i of all) {
    if (sum([...visible, i]) > budget) break;
    visible.push(i);
  }
  if (current >= 0 && current < widths.length && !visible.includes(current)) {
    // the current tab takes the last places it needs
    while (visible.length && sum([...visible, current]) > budget) visible.pop();
    visible.push(current);
    visible.sort((a, b) => a - b);
  }
  return { visible, hidden: all.filter((i) => !visible.includes(i)) };
}

/** Which groups show as one menu button so the rest fit; collapses from the end. */
export function collapseGroups(
  widths: number[],
  collapsedWidth: number,
  available: number,
): boolean[] {
  const collapsed = widths.map(() => false);
  let total = widths.reduce((sum, width) => sum + width, 0);
  for (let i = widths.length - 1; i >= 0 && total > available; i--) {
    if (widths[i]! <= collapsedWidth) continue;
    total -= widths[i]! - collapsedWidth;
    collapsed[i] = true;
  }
  return collapsed;
}
