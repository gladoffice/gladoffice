// SPDX-License-Identifier: Apache-2.0
// The save pass of data-bound content controls, apart from the open pass (docx-data-binding.ts):
// it needs the engine and the date pictures, which a parse worker would load for nothing.
import { sdtCheckboxIsChecked, type DocumentPass } from '@gladoffice/docx-engine'
import { escapeMarkup } from '@gladoffice/platform/escape'
import {
  setAttr,
  decode,
  escapeText,
  serialize,
  touch,
  type El,
} from '@gladoffice/ooxml-repair/xml'
import { formatFieldDate, readFieldDate } from './editor/date-field'
import { NAMES } from './control-names'
import {
  attr,
  boundValue,
  controls,
  loadStores,
  shown,
  splice,
  type Control,
  type Store,
} from './docx-data-binding'

/**
 * Each id and binding only on the first part of a control that Enter or a tracked change split, or
 * as often as the opened file has it. A part whose text was cut or deleted comes last.
 */
function withoutCopies(xml: string, base: string): string {
  const [opened, kept] = [new Map<string, Control[]>(), new Map<string, Control[]>()]
  const names = (c: Control) => (c.shell.match(NAMES) ?? []).sort() // an id sorts last
  const add = (to: typeof kept, c: Control) =>
    names(c).forEach((name) => to.set(name, [...(to.get(name) ?? []), c]))
  for (const c of controls(base, new Map())) add(opened, c)
  const copies = controls(xml, new Map()).sort((a, b) => +!a.text - +!b.text)
  const edits = copies.flatMap((c): [number, number, string][] => {
    const name = names(c).at(-1) ?? ''
    const [was, now] = [opened.get(name) ?? [], kept.get(name) ?? []]
    const first = now.length >= was.length ? now[0] : undefined
    // the parts of a control split in its line by a tracked change are for the save to judge
    const part = (o: Control) =>
      !name.startsWith('<w:id') &&
      !xml.slice(Math.min(o.at, c.at), Math.max(o.at, c.at)).includes('</w:p>')
    if (first && !part(first)) return [[c.at, c.from, c.shell.replace(NAMES, '')]]
    add(kept, c)
    return []
  })
  return splice(xml, edits)
}

function dateValue(c: Control) {
  const val = (tag: string) =>
    decode(attr(new RegExp('<w:' + tag + '\\b[^>]*>').exec(c.shell)?.[0] ?? '', 'val'))
  const date = readFieldDate(c.text, val('dateFormat'), val('lid'))
  const iso = date && formatFieldDate(date, 'yyyy-MM-dd')
  const full = iso && iso + 'T00:00:00Z'
  c.shell = c.shell.replace(/<w:date\b[^>]*>/, (tag) =>
    tag
      .replace(/\s+w:fullDate\s*=\s*(["']).*?\1/, '')
      .replace('<w:date', () => (full ? '<w:date w:fullDate="' + full + '"' : '<w:date')),
  )
  const mode = val('storeMappedDataAs')
  return (mode === 'dateTime' ? full : mode === 'date' ? iso : undefined) ?? c.text
}

export const writeDataBindings: DocumentPass = async (source, pkg) => {
  if (!source.includes('<w:sdtPr') || !pkg.base) return source
  const xml = withoutCopies(source, pkg.base)
  if (!/<w(?:15)?:(dataBinding|date|showingPlcHdr)\b/.test(pkg.base)) return xml
  const edits: [number, number, string][] = []
  const stores = xml.includes('<w:dataBinding')
    ? await loadStores(pkg)
    : new Map<string, Store | null>()
  const opened = new Map(controls(pkg.base, stores).map((c) => [c.key, c]))
  const byNode = new Map<string, Control[]>()
  const changed: Control[] = []
  for (const c of controls(xml, stores)) {
    const before = opened.get(c.key)
    // Accept removes revision markup without changing the visible text.
    const resolved =
      before &&
      /<w:(ins|del)\b/.test(pkg.base.slice(before.from, before.to)) &&
      !/<w:(ins|del)\b/.test(xml.slice(c.from, c.to))
    if (!resolved && before?.text === c.text) continue
    if (before?.shell.includes('<w:showingPlcHdr')) {
      c.shell = c.shell.replace(/<w:showingPlcHdr\b[^>]*\/>/g, '')
      for (const m of xml
        .slice(c.from, c.to)
        .matchAll(/<w:rStyle\b[^>]*\bw:val=["']PlaceholderText["'][^>]*\/>/g)) {
        const at = c.from + m.index
        edits.push([at, at + m[0].length, ''])
      }
    }
    if (c.shell.includes('<w:date') && before) c.value = dateValue(c)
    if (c.shell.includes('<w14:checkbox') && before) {
      // Rebuilding a run may replace cached text with the glyph without toggling the box.
      const checked = sdtCheckboxIsChecked(c.shell, c.text)
      if (!resolved && checked === sdtCheckboxIsChecked(before.shell, before.text)) continue
      c.value = String(checked)
    }
    changed.push(c)
    if (!c.binding) continue
    // Deleting a twin without an id can give its key to a control already showing its value.
    if (c.node && c.value === shown(boundValue(c)!, c.multi)) continue
    const group = c.node ? c.store!.path + ' ' + c.node.s + ' ' + (c.attribute ?? '') : c.key
    byNode.set(group, [...(byNode.get(group) ?? []), c])
  }
  const unbound: Control[] = []
  const written = new Map<Store, Control[]>()
  for (const edited of byNode.values()) {
    const { node, attribute, value: text } = edited[0]!
    // a part of a control in a tracked change, a control new since the open (the editor splits
    // a control around a tracked change), or two edits of one node that disagree: none of them
    // is the value
    const writable = edited.every(
      (c) =>
        opened.get(c.key)?.writable &&
        c.writable &&
        !c.revised &&
        c.value === text &&
        (c.multi || !text.includes('\n')),
    )
    if (!writable || !node) unbound.push(...edited)
    else {
      if (attribute) setAttr(node, attribute, escapeMarkup(text))
      else {
        node.kids = [escapeText(text)]
        touch(node)
      }
      const store = edited[0]!.store!
      written.set(store, [...(written.get(store) ?? []), ...edited])
    }
  }
  for (const [store, edited] of written) {
    const { root } = store.tree as { root: El }
    const out = store.xml.slice(0, root.s) + serialize(root) + store.xml.slice(root.e)
    if (!pkg.write?.(store.path, out)) unbound.push(...edited)
  }
  for (const c of unbound) c.shell = c.shell.replace(c.binding, '')
  for (const c of changed)
    if (c.shell !== xml.slice(c.at, c.from)) edits.push([c.at, c.from, c.shell])
  return splice(xml, edits)
}
