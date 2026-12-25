// SPDX-License-Identifier: Apache-2.0
// Where an element belongs among a worksheet's own children (docs/spec/editors/spreadsheet.md,
// Order of a sheet's elements): by the schema's order, and never inside a child, as a data
// bar's rule holds an extLst and a saved custom view a pageSetup of its own.

import ORDER from '@gladoffice/ooxml-repair/order.json' with { type: 'json' }

export const SHEET_CHILDREN = [...ORDER['x:worksheet'].split(' '), 'extLst']

const TAG = /<!--[\s\S]*?-->|<(\/?)([\w:.-]+)(?:[^>"']|"[^"]*"|'[^']*')*?(\/?)>/g

/** The sheet's own children with their places; the one an mc:AlternateContent chooses for it. */
export function* sheetChildren(worksheetXml: string): Generator<{ name: string; start: number }> {
  const tags = new RegExp(TAG)
  let depth = 0
  let alternate: number | undefined
  for (let tag = tags.exec(worksheetXml); tag; tag = tags.exec(worksheetXml)) {
    const [, end, name, empty] = tag
    if (name === undefined) continue
    if (end) {
      depth -= 1
      continue
    }
    if (depth === 1) {
      alternate = name.endsWith(':AlternateContent') ? tag.index : undefined
      if (alternate === undefined) yield { name, start: tag.index }
    } else if (depth === 3 && alternate !== undefined) {
      yield { name, start: alternate }
      alternate = undefined
    }
    if (empty) continue
    depth += 1
    // the cells are never read
    if (name === 'sheetData') tags.lastIndex = worksheetXml.lastIndexOf('</sheetData>')
  }
}

/// Inserts `element`, a new child called `name`, before the children the schema puts after it.
export function placeSheetChild(worksheetXml: string, name: string, element: string): string {
  const rank = SHEET_CHILDREN.indexOf(name)
  let at = worksheetXml.lastIndexOf('</worksheet>')
  if (at < 0) throw new Error('The worksheet part has no closing tag.')
  for (const child of sheetChildren(worksheetXml)) {
    if (SHEET_CHILDREN.indexOf(child.name) <= rank) continue
    at = child.start
    break
  }
  return worksheetXml.slice(0, at) + element + worksheetXml.slice(at)
}

/** `placeSheetChild` for an element that says its own name. */
export const placeElement = (worksheetXml: string, element: string): string =>
  placeSheetChild(worksheetXml, /^<([\w:]+)/.exec(element)?.[1] ?? '', element)

/** The sheet's own child called `name`, whole; never the one a saved custom view holds. */
export function sheetChild(worksheetXml: string, name: string): string | undefined {
  for (const child of sheetChildren(worksheetXml)) {
    if (child.name !== name) continue
    const whole = new RegExp(`<${name}\\b[^>]*?(?:/>|>[\\s\\S]*?</${name}>)`, 'g')
    whole.lastIndex = child.start
    return whole.exec(worksheetXml)?.[0]
  }
  return undefined
}

const CUSTOM_VIEWS = /<customSheetViews\b[^>]*?(?:\/>|>[\s\S]*?<\/customSheetViews>)/

/// Runs `edit` on the sheet without its saved custom views, whose page settings, filter and
/// breaks the edit would take for the sheet's own.
export function besideCustomViews(worksheetXml: string, edit: (xml: string) => string): string {
  const views = CUSTOM_VIEWS.exec(worksheetXml)?.[0]
  if (views === undefined) return edit(worksheetXml)
  return placeSheetChild(edit(worksheetXml.replace(views, '')), 'customSheetViews', views)
}
