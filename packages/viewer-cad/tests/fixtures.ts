// SPDX-License-Identifier: Apache-2.0
// DXF files built in test code: groups written as ASCII or binary DXF.

export type Group = [number, string | number]

export interface DxfParts {
  header?: Group[]
  layers?: Group[][]
  blocks?: { name: string; base?: [number, number]; entities: Group[][] }[]
  entities?: Group[][]
}

/** the groups of a whole file */
export function dxfGroups(parts: DxfParts): Group[] {
  const out: Group[] = []
  const section = (name: string, body: Group[]) =>
    out.push([0, 'SECTION'], [2, name], ...body, [0, 'ENDSEC'])
  section('HEADER', [[9, '$ACADVER'], [1, 'AC1015'], ...(parts.header ?? [])])
  section('TABLES', [
    [0, 'TABLE'],
    [2, 'LAYER'],
    ...(parts.layers ?? []).flatMap((layer): Group[] => [[0, 'LAYER'], ...layer]),
    [0, 'ENDTAB'],
  ])
  section(
    'BLOCKS',
    (parts.blocks ?? []).flatMap((block): Group[] => [
      [0, 'BLOCK'],
      [8, '0'],
      [2, block.name],
      [10, block.base?.[0] ?? 0],
      [20, block.base?.[1] ?? 0],
      ...block.entities.flat(),
      [0, 'ENDBLK'],
    ]),
  )
  section('ENTITIES', (parts.entities ?? []).flat())
  out.push([0, 'EOF'])
  return out
}

export const ascii = (groups: Group[]): Uint8Array =>
  new TextEncoder().encode(groups.map(([code, value]) => `${code}\n${value}\n`).join(''))

/** a binary DXF (two-byte group codes, as AutoCAD 2000 and later write) */
export function binary(groups: Group[]): Uint8Array {
  const parts: number[] = [...'AutoCAD Binary DXF\r\n\x1a\0'].map((c) => c.charCodeAt(0))
  const view = new DataView(new ArrayBuffer(8))
  const push = (n: number) => parts.push(...new Uint8Array(view.buffer, 0, n))
  for (const [code, value] of groups) {
    view.setUint16(0, code, true)
    push(2)
    if ((code >= 10 && code <= 59) || (code >= 210 && code <= 239)) {
      view.setFloat64(0, Number(value), true)
      push(8)
    } else if ((code >= 60 && code <= 79) || (code >= 170 && code <= 179)) {
      view.setInt16(0, Number(value), true)
      push(2)
    } else if ((code >= 90 && code <= 99) || (code >= 420 && code <= 429)) {
      view.setInt32(0, Number(value), true)
      push(4)
    } else parts.push(...new TextEncoder().encode(String(value)), 0)
  }
  return new Uint8Array(parts)
}

/** a file of these model-space entities */
export const entities = (...list: Group[][]): Uint8Array => ascii(dxfGroups({ entities: list }))

export const line = (
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  more: Group[] = [],
): Group[] => [
  [0, 'LINE'],
  ...(more.some(([code]) => code === 8) ? [] : [[8, '0'] as Group]),
  ...more,
  [10, x0],
  [20, y0],
  [11, x1],
  [21, y1],
]
