// SPDX-License-Identifier: Apache-2.0
// The UI sweep's deny-list (docs/testing/ui-sweep.md, What it does): the controls it never
// clicks, matched by the English accessible name and the data attributes. Pure: the unit tests
// in tools/tests/ui-sweep.test.mjs import it under Node.

/** what the page tells about a control the sweep might click */
export interface Control {
  /** the accessible name: aria-label, the labelling text, the title, else the text */
  name: string
  /** its attributes: data-*, class, href, target, role, aria-haspopup … */
  attrs: Record<string, string>
}

/**
 * Names that destroy, leave, save or start something. A name ending in "…" asks first and
 * so opens a dialog, which the sweep wants; the patterns that still refuse it say so.
 */
const deniedNames: [RegExp, string][] = [
  [/^close\b/i, 'close'],
  [/^(delete|remove|clear|erase|discard|reset|revert|restore defaults)\b/i, 'destructive'],
  [/^(sign out|log ?out|quit|exit)\b/i, 'leaves'],
  [/^print\b/i, 'print'],
  [/^download\b/i, 'download'],
  [/^save(?! as…| a copy…| as\.\.\.)\b/i, 'save'],
  [/^(export|share|send|publish|upload)\b(?!.*(…|\.\.\.)$)/i, 'writes a file'],
  [/^open\b(?!.*(recent|with))/i, 'file picker'],
  [/^(new|duplicate)\b(?!.*(…|\.\.\.)$)/i, 'makes a document'],
  // a new document from a template leaves for the template gallery
  [/^new from\b/i, 'makes a document'],
  [/^(present|slide ?show|play from|start (the )?show|full ?screen|enter full)/i, 'present'],
  [/\bfull ?screen\b/i, 'present'],
  [/^(install|update now|reload)\b/i, 'reloads'],
  [/^(record|play|stop|pause)\b(?!.*(…|\.\.\.)$)/i, 'media'],
  [/^gladoffice home$/i, 'leaves'],
  [/^(undo|redo)\b/i, 'edits'],
]

/** attribute values that mark a control as destructive or leaving */
const deniedAttr =
  /(^|[-_\s])(close|delete|remove|clear|discard|reset|danger|destructive|print|download|save|export|quit|signout|sign-out|fullscreen|present)([-_\s]|$)/i

/**
 * Why the sweep must not click this control, or null when it may. Classes and data
 * attributes count; aria-* and role do not (a menu's role says nothing about its effect).
 */
export function deniedReason(control: Control): string | null {
  const name = control.name.trim().replace(/\s+/g, ' ')
  for (const [pattern, reason] of deniedNames) if (pattern.test(name)) return reason
  const { href = '', target = '' } = control.attrs
  if (target === '_blank' || /^(https?:|mailto:|tel:)/i.test(href)) return 'external link'
  if (href && !href.startsWith('#') && !href.startsWith('javascript:')) return 'navigates'
  for (const [key, value] of Object.entries(control.attrs)) {
    if (key !== 'class' && !key.startsWith('data-')) continue
    if (key.startsWith('data-sweep')) continue
    if (deniedAttr.test(key.replace(/^data-/, '')) || (key !== 'class' && deniedAttr.test(value)))
      return `attribute ${key}`
    if (key === 'class' && value.split(/\s+/).some((name) => deniedAttr.test(name))) return 'class'
  }
  return null
}

/**
 * Whether a control opens UI: a popup, an expander, a tab, or a name that asks first ("…").
 * Plain buttons (Bold, Align left) change the document and are left alone.
 */
export function opensUi(control: Control): boolean {
  const { attrs } = control
  const popup = attrs['aria-haspopup']
  if (popup !== undefined && popup !== 'false') return true
  if (attrs['aria-expanded'] !== undefined) return true
  if (attrs.role === 'tab') return true
  return /(…|\.\.\.)$/.test(control.name.trim())
}
