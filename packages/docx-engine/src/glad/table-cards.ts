// SPDX-License-Identifier: Apache-2.0
// The table styles of the Table Design gallery's own cards (docs/spec/docs-table-tabs-ui.md). A
// document gets the definition when it is saved with a table that names one, as Word adds its
// built-in styles on first use.
import type { StyleUpsert } from '../style-upsert'
import type { StyleInfo, TableStyleDisplay } from '../types'

export interface TableCard {
  readonly styleId: string
  readonly name: string
  readonly headerFill: string | null
  /** the first, third … row under the header */
  readonly bandFill: string | null
  readonly line: string
}

const card = (
  name: string,
  headerFill: string | null,
  bandFill: string | null,
  line: string,
): TableCard => ({
  styleId: `Glad${name.replaceAll(' ', '')}`,
  name: `GladOffice ${name}`,
  headerFill,
  bandFill,
  line,
})

export const TABLE_CARDS = {
  grid: card('Grid', null, null, '808080'),
  blueHeader: card('Blue Header', 'D9EAF7', null, '5B9BD5'),
  blueBanded: card('Blue Banded', 'BDD7EE', 'DDEBF7', '9DC3E6'),
  grayBanded: card('Gray Banded', 'D9E1F2', 'E7E6E6', 'A5A5A5'),
  greenHeader: card('Green Header', 'E2F0D9', null, '70AD47'),
} as const

const ALL: readonly TableCard[] = Object.values(TABLE_CARDS)
export const TABLE_CARD_IDS: readonly string[] = ALL.map(({ styleId }) => styleId)

/** the card with this style id or name */
export const findTableCard = (style: string): TableCard | undefined =>
  ALL.find(({ styleId, name }) => styleId === style || name.toLowerCase() === style.toLowerCase())

/** what a card's style gives the cells of a table, until the document defines the style itself */
export function tableCardDisplay(styleId: string): TableStyleDisplay | undefined {
  const found = ALL.find((each) => each.styleId === styleId)
  if (!found) return undefined
  const { headerFill, bandFill } = found
  return {
    ...(headerFill ? { firstRow: { fill: headerFill } } : {}),
    ...(bandFill ? { band1Fill: bandFill } : {}),
  }
}

const SIDES = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
const part = (type: string, fill: string | null): string =>
  fill
    ? `<w:tblStylePr w:type="${type}"><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/></w:tcPr></w:tblStylePr>`
    : ''

/** the cards' styles that tables in `bodyXml` name and the document does not define */
export function missingTableCards(
  bodyXml: string,
  styles: ReadonlyMap<string, StyleInfo>,
): StyleUpsert[] {
  const base = [...styles.values()].find(({ type, isDefault }) => type === 'table' && isDefault)
  return ALL.filter(
    ({ styleId }) => !styles.has(styleId) && bodyXml.includes(`<w:tblStyle w:val="${styleId}"/>`),
  ).map(({ styleId, name, headerFill, bandFill, line }) => ({
    styleId,
    name,
    ...(base ? { basedOn: base.styleId } : {}),
    sourceXml:
      `<w:style w:type="table" w:customStyle="1" w:styleId="${styleId}"><w:uiPriority w:val="99"/>` +
      '<w:tblPr><w:tblStyleRowBandSize w:val="1"/><w:tblBorders>' +
      SIDES.map(
        (side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="${line}"/>`,
      ).join('') +
      `</w:tblBorders></w:tblPr>${part('firstRow', headerFill)}${part('band1Horz', bandFill)}</w:style>`,
  }))
}
