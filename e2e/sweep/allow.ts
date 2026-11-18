// SPDX-License-Identifier: Apache-2.0
// The UI sweep's allow-list (docs/testing/ui-sweep.md, Triage and the allow-list): findings
// that are intended, each with its reason. The report still lists them, apart. Pure:
// tools/tests/ui-sweep.test.mjs imports it under Node.
import type { Finding, FindingType } from './report'

export interface Allowed {
  /** the kind it applies to; every kind when left out */
  kind?: string
  type: FindingType
  /** the finding's target, exactly or as a pattern */
  target: string | RegExp
  reason: string
}

export const allowed: Allowed[] = [
  {
    kind: 'docs',
    type: 'click-failed',
    target: 'button "Styles Pane" .rb-big',
    reason:
      'a docked side pane, like the comments pane: its ribbon toggle or its own Close in the pane header closes it, not Escape; the sweep looks for Close only inside its style listbox',
  },
  {
    type: 'low-contrast',
    target: 'span.dot',
    reason:
      'the artboard status bar\'s "·" separator: purely decorative and aria-hidden (StatusBar.svelte, `decorative glyphs carry no text`)',
  },
  {
    kind: 'docs',
    type: 'clipped-text',
    target: 'button.list-gallery-card.list-gallery-card-multi',
    reason:
      "a multilevel list preview card, as in Word's List Library: the deeper levels' numbers run past the card's edge on purpose",
  },
  {
    kind: 'ebook',
    type: 'click-failed',
    target: 'button "Edit as a document" .gladoffice-menubar-button',
    reason:
      'opens the book as DOCX in a new Docs tab, so it leaves the viewer by design (viewers.md, E-book › Edit as a document)',
  },
  {
    kind: 'sheets',
    type: 'low-contrast',
    target: 'div.page-break-watermark',
    reason:
      "the faint page number over the grid in Page Break Preview, as in Excel: part of the sheet's view, not chrome text",
  },
]

/** the reason a finding is allowed, if an entry of the list matches it */
export function allowedReason(
  finding: Pick<Finding, 'kind' | 'type' | 'target'>,
  list: Allowed[] = allowed,
): string | undefined {
  return list.find(
    (entry) =>
      (!entry.kind || entry.kind === finding.kind) &&
      entry.type === finding.type &&
      (typeof entry.target === 'string'
        ? entry.target === finding.target
        : entry.target.test(finding.target)),
  )?.reason
}
