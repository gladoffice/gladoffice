// SPDX-License-Identifier: Apache-2.0
// Asking Excel to calculate every formula when it opens the file
// (docs/spec/editors/spreadsheet.md, Excel still recalculates).
import { elementMarkup, setAttribute, SPREADSHEETML_NAMESPACES } from '@gladoffice/ooxml-repair/opc'
import { attributeValue, readXmlTags, type XmlTag } from '@gladoffice/platform/xml-tag'
import { editOpenTag, insertWorkbookChild, workbookElements } from './xlsx-workbook-xml'

/** `xl/workbook.xml` asking Excel to recalculate every formula on open. */
export function ensureFullCalcOnLoad(workbookXml: string): string {
  // workbook/calcPr found by path (any prefix, either quote; a comment names nothing). A
  // calcMode (manual included) is kept: ECMA-376 calcPr's fullCalcOnLoad has no exception.
  const calcPr = workbookElements(workbookXml, ['calcPr'])[0]
  if (calcPr) {
    const flag = calcPr.attributes.get('fullCalcOnLoad')?.trim()
    if (flag === '1' || flag === 'true') return workbookXml
    return editOpenTag(workbookXml, calcPr, (tag) => setAttribute(tag, 'fullCalcOnLoad', '1'))
  }
  // A new calcPr goes in schema order (after definedNames or sheets), written with the
  // workbook's own prefix, so a prefixed workbook with comments gets it too.
  if (workbookElements(workbookXml, ['sheets']).length === 0) return workbookXml
  return (
    insertWorkbookChild(workbookXml, 'calcPr', (prefix) =>
      elementMarkup(prefix, 'calcPr', [['fullCalcOnLoad', '1']]),
    ) ?? workbookXml
  )
}

/** The SpreadsheetML namespaces of a workbook part: Transitional, Strict and the 2007 beta. */
const WORKBOOK_NAMESPACES = new Set<string>(SPREADSHEETML_NAMESPACES)
/** Whether `xl/workbook.xml` asks Excel to recalculate every formula on open. */
export function hasFullCalcOnLoad(workbookXml: string): boolean {
  const tags = readXmlTags(workbookXml)
  const root = tags?.[0]
  if (!tags || root?.local !== 'workbook' || !WORKBOOK_NAMESPACES.has(root.namespace ?? ''))
    return false
  const calcPr = tags.find(
    (tag) =>
      tag.kind === 'start' &&
      tag.depth === 1 &&
      tag.local === 'calcPr' &&
      tag.namespace === root.namespace,
  )
  return calcPr !== undefined && calcFlagSet(calcPr)
}

const calcFlagSet = (calcPr: XmlTag) => {
  const flag = attributeValue(calcPr, 'fullCalcOnLoad')?.trim()
  return flag === '1' || flag === 'true'
}
