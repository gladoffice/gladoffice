// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll } from 'vitest'
import { runCli, type RunOptions } from '../src/cli'

interface CapturedRun {
  code: number
  stdout: string
  stderr: string
  json: () => any
}

export async function run(argv: string[], opts: Omit<RunOptions, 'io'> = {}): Promise<CapturedRun> {
  const out: string[] = []
  const err: string[] = []
  const code = await runCli(argv, {
    ...opts,
    io: { stdout: (t) => out.push(t), stderr: (t) => err.push(t) },
  })
  return {
    code,
    stdout: out.join('\n'),
    stderr: err.join('\n'),
    json: () => JSON.parse(out.join('\n')),
  }
}

const tempDirs: string[] = []
// each test file loads its own copy of this module, so the folders go with that file's tests
afterAll(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** a new folder in the OS temp dir, removed after the calling file's tests */
export function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'gladoffice-test-'))
  tempDirs.push(dir)
  return dir
}

/** A valid PDF with real Helvetica text, one page per entry; enough for page counting, text reading and conversion. */
export function writeMinimalPdf(
  path: string,
  text: string | string[] = 'Hello gladoffice',
  info: { title?: string; author?: string } = {},
): string {
  const texts = Array.isArray(text) ? text : [text]
  const kids = texts.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${texts.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  texts.forEach((t, i) => {
    const content = `BT /F1 24 Tf 72 700 Td (${t}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${5 + 2 * i} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
  })
  const entries = Object.entries(info).map(
    ([k, v]) => `/${k[0]!.toUpperCase()}${k.slice(1)} (${v})`,
  )
  if (entries.length) objects.push(`<< ${entries.join(' ')} >>`)
  const infoRef = entries.length ? ` /Info ${objects.length} 0 R` : ''
  let body = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((obj, i) => {
    offsets.push(body.length)
    body += `${i + 1} 0 obj\n${obj}\nendobj\n`
  })
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R${infoRef} >>\nstartxref\n${xref}\n%%EOF\n`
  writeFileSync(path, body, 'latin1')
  return path
}

/** A two-sheet workbook built with `create --type xlsx`, so no generated fixture is needed. */
export async function makeWorkbook(dir: string, name = 'book.xlsx'): Promise<string> {
  const table = join(dir, `${name}.json`)
  writeFileSync(
    table,
    JSON.stringify({
      sheets: [
        {
          name: 'Sales',
          rows: [
            ['item', 'qty'],
            ['Apple', 3],
            ['Pear', 5],
            ['total', '=SUM(B2:B3)'],
          ],
        },
        { name: 'Notes', rows: [['note'], ['hello']] },
      ],
    }),
  )
  const out = join(dir, name)
  const r = await run(['create', '--type', 'xlsx', '--from', table, '--out', out])
  if (r.code !== 0) throw new Error(`create xlsx failed: ${r.stderr}`)
  return out
}

/** a GLB holding only its JSON: one mesh whose box is -1..1 */
export function tinyGlb(): string {
  const json = JSON.stringify({
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ componentType: 5126, count: 3, type: 'VEC3', min: [-1, -1, -1], max: [1, 1, 1] }],
  })
  const text = Buffer.from(json.padEnd(Math.ceil(json.length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.writeUInt32LE(0x46546c67, 0)
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + text.length, 8)
  head.writeUInt32LE(text.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  return `data:model/gltf-binary;base64,${Buffer.concat([head, text]).toString('base64')}`
}
