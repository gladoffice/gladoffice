// SPDX-License-Identifier: Apache-2.0
// Every field an op schema gives a list of values for refuses another value, and says so
// (docs/spec/agent-editors.md, Choices). The fields come from the catalogs, so a new op is
// covered with no change here; Slides has no schemas and its own test
// (packages/pptx-ops/tests/glad/choices.test.ts).
import { copyFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { describe, expect, it, vi } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import type { GuideDomain, JsonSchema } from '@gladoffice/platform/op-catalog'
import { defaultRegistry } from '../src/cli'
import { loadCatalog } from '../src/commands/guide-run'
import { run, tempDir, writeMinimalPdf } from './helpers'
import { injectRecipes } from './scene-helpers'

vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: false,
}))

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const registry = defaultRegistry(true, true)
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env, registry })

const CHARTS = join(__dirname, '../../../fixtures/sheets/19-charts-column-bar.xlsx')
const NONSENSE = 'xyz'
/** zod's words for a value of several shapes (a colour, a fill): it cannot tell which was meant */
const NO_SHAPE = ': Invalid input'
const NO_SPEECH = /speech files are not installed/
const PICTURE =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

/** a value the schema takes, with every required field */
function sample(schema: JsonSchema): unknown {
  const variants = schema.anyOf ?? schema.oneOf
  if (schema.const !== undefined) return schema.const
  if (schema.enum) return schema.enum[0]
  if (variants) return sample(variants[0]!)
  switch (Array.isArray(schema.type) ? schema.type[0] : schema.type) {
    case 'object':
      return Object.fromEntries(
        (schema.required ?? []).map((k) => [k, sample(schema.properties![k]!)]),
      )
    case 'array':
      if (schema.prefixItems) return (schema.prefixItems as JsonSchema[]).map(sample)
      return Array.from({ length: Number(schema.minItems ?? 1) }, () => sample(schema.items ?? {}))
    case 'number':
    case 'integer':
      return schema.minimum ?? 1
    case 'boolean':
      return true
    case 'null':
      return null
    default:
      return schema.pattern?.toString().includes('0-9a-f') ? '#112233' : 'A1'
  }
}

interface Choice {
  path: string
  values: string[]
  value: unknown
}

/** The same from a signature, `mode: "a"|"b"`; a list that ends in `…` is open. */
function signatureChoices(signature: string): Choice[] {
  const lists = signature.matchAll(/(\w+)\??: ("[^"]*"(?:\|"[^"]*")+)(?!\|[".…])/g)
  return [...lists].map(([, path, list]) => ({
    path: path!,
    values: list!.split('|').map((v) => v.slice(1, -1)),
    value: {
      ...(/\btarget\b(?!\?)/.test(signature) ? { target: { blockIndexes: [1] } } : {}),
      [path!]: NONSENSE,
    },
  }))
}

/** Every place in a schema with a list of strings, with a value that has nonsense there. */
function choices(schema: JsonSchema, path = ''): Choice[] {
  const variants = schema.anyOf ?? schema.oneOf ?? [schema]
  const values = variants.flatMap((v) => (v.enum ?? []).filter((x) => typeof x === 'string'))
  const free = variants.some((v) => !v.enum && v.const === undefined && v.type === 'string')
  const own =
    values.length > 1 && !free ? [{ path, values: values as string[], value: NONSENSE }] : []
  return [
    ...own,
    ...variants.flatMap((v): Choice[] => {
      if (v.type === 'array' && v.items)
        return choices(v.items, `${path}[]`).map((c) => ({ ...c, value: [c.value] }))
      return Object.entries(v.properties ?? {}).flatMap(([key, field]) =>
        choices(field, path ? `${path}.${key}` : key).map((c) => ({
          ...c,
          value: { ...(sample({ ...v, type: 'object' }) as object), [key]: c.value },
        })),
      )
    }),
  ]
}

interface Domain {
  command?: string
  make: (dir: string) => Promise<string>
  /** one op a batch: the batch stops at its first refused op, or runs again after each (slow) */
  single?: true
  /** what an op, or one field of it, needs beside its required fields to come to the choice */
  needs?: Record<string, object>
  before?: object[]
}

const DOMAINS: Record<Exclude<GuideDomain, 'slides'>, Domain> = {
  docs: {
    needs: {
      insertPicture: { url: PICTURE },
      setHeaderFooter: { text: 'x' },
      // the block ops, which have a signature and no schema: their nested fields
      'setParagraphFormat.type': { dropCap: { type: NONSENSE }, type: undefined },
      'defineList.format': { levels: [{ format: NONSENSE }], format: undefined },
      'setTabStops.alignment': {
        set: [{ position: 100, alignment: NONSENSE }],
        alignment: undefined,
      },
      'setTabStops.leader': { set: [{ position: 100, leader: NONSENSE }], leader: undefined },
      setTableRowHeight: { height: 400 },
      deleteTableCells: { range: { row: 0, col: 0 } },
      'setTableCellFormat.style': {
        target: { nodeType: 'table' },
        borders: { all: { style: NONSENSE } },
        style: undefined,
      },
      insertTableRow: { row: 0 },
      insertTableColumn: { col: 0 },
      insertField: { type: 'PAGE' },
      insertModel3d: { afterBlockIndex: 0, src: 'data:model/gltf-binary;base64,AA==' },
      findReplace: { find: 'a', replace: 'b' },
    },
    make: async (dir) => {
      writeFileSync(join(dir, 'a.md'), '# Title\n\nBody\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
      return made(['create', '--type', 'docx', '--from', 'a.md'], dir, 'a.docx')
    },
  },
  sheets: {
    command: 'sheet',
    needs: { editChart: { chartPath: 'xl/charts/chart1.xml' } },
    make: async (dir) => {
      copyFileSync(CHARTS, join(dir, 'book.xlsx'))
      return join(dir, 'book.xlsx')
    },
  },
  design: {
    single: true,
    needs: { addModel3d: { src: 'data:model/gltf-binary;base64,AA==' } },
    make: (dir) => made(['design', 'create', '--blank', '794x1123'], dir, 'd.glad'),
  },
  text: {
    make: async (dir) => {
      writeFileSync(join(dir, 'a.txt'), 'word\n')
      return join(dir, 'a.txt')
    },
  },
  music: { make: (dir) => made(['music', 'create'], dir, 's.gladmusic') },
  svg: {
    needs: { addImage: { href: PICTURE } },
    make: (dir) => made(['svg', 'create', '--width', '200', '--height', '100'], dir, 'd.svg'),
  },
  '3d': {
    command: 'model3d',
    needs: {
      'add.node.shape': { node: { kind: 'primitive', shape: NONSENSE } },
      'add.node.light': { node: { kind: 'light', light: NONSENSE } },
      'add.node.camera': { node: { kind: 'camera', camera: NONSENSE } },
      key: { property: 'position', time: 0 },
    },
    before: [{ op: 'add', id: 'A1', node: { kind: 'group' } }],
    make: (dir) => made(['model3d', 'create'], dir, 'room.glb'),
  },
  audio: {
    single: true,
    needs: { 'insertSynth.params.filter': { recipe: 'noise', params: { filter: NONSENSE } } },
    make: async (dir) => {
      writeFileSync(join(dir, 'a.wav'), writeWav([new Float32Array(8000)], 8000))
      return join(dir, 'a.wav')
    },
  },
  image: {
    single: true,
    make: async (dir) => {
      const p = new PNG({ width: 8, height: 8 })
      p.data.fill(255)
      writeFileSync(join(dir, 'a.png'), PNG.sync.write(p))
      return join(dir, 'a.png')
    },
  },
  pdf: { single: true, make: async (dir) => writeMinimalPdf(join(dir, 'a.pdf'), ['p1', 'p2']) },
  subtitles: {
    make: async (dir) => {
      writeFileSync(join(dir, 'a.srt'), '1\n00:00:00,000 --> 00:00:01,000\nword\n')
      return join(dir, 'a.srt')
    },
  },
}

async function made(argv: string[], dir: string, out: string): Promise<string> {
  const r = await cli([...argv, '--out', out], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, out)
}

it('a transcription of a video without sound is refused alone', async () => {
  const dir = tempDir()
  const film = ['design', 'create', '--blank', '1920x1080', '--kind', 'video']
  const file = await made(film, dir, 'film.glad')
  const ops = [
    { op: 'addPage' },
    { op: 'transcribeCaptions' },
    { op: 'transcribeCaptions', model: 'xyz' },
  ]
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const r = await cli(['design', 'apply', file, '--ops', 'ops.json', '--mode', 'best-effort'], dir)
  expect(r.json().detail).toMatchObject({
    batch: { total: 3, applied: 1 },
    failures: [
      { index: 1, message: expect.stringContaining('the video has no sound') },
      { index: 2, message: expect.stringMatching(/base.*small/) },
    ],
  })
})

describe('a field with a list of values refuses another value and names the choices', () => {
  injectRecipes()
  it.each(Object.entries(DOMAINS))(
    '%s',
    async (domain, { command = domain, make, single, needs = {}, before = [] }) => {
      const catalog = await loadCatalog(domain as GuideDomain)
      const cases = catalog.ops
        .filter((e) => e.available !== false)
        .flatMap((e) =>
          (e.schema ? choices(e.schema) : signatureChoices(e.signature)).map((c) => ({
            ...c,
            op: {
              ...(c.value as object),
              ...needs[e.op],
              ...needs[`${e.op}.${c.path}`],
              op: e.op,
            },
          })),
        )
      // a catalog of another shape must not pass as one without choices
      expect(cases.length > 0).toBe(domain !== 'text' && domain !== 'subtitles')
      if (!cases.length) return
      const dir = tempDir()
      const file = await make(dir)
      const apply = async (ops: unknown[]): Promise<{ index: number; message: string }[]> => {
        writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
        const r = await cli(
          [command, 'apply', file, '--ops', 'ops.json', '--mode', 'best-effort'],
          dir,
        )
        const { detail, message } = r.json()
        // Design makes the speech of a tts op before the batch, so its refusal has no batch details
        if (!detail?.batch && NO_SPEECH.test(message ?? '')) return [{ index: 0, message }]
        expect(detail?.batch?.total, r.stdout.slice(0, 2000)).toBe(ops.length)
        return detail.failures ?? []
      }
      const errors: string[] = []
      if (single)
        for (const [i, c] of cases.entries()) errors[i] = (await apply([c.op]))[0]?.message ?? ''
      else
        for (const f of await apply([...before, ...cases.map((c) => c.op)]))
          errors[f.index - before.length] = f.message
      const wrong = cases.flatMap(({ op, path, values }, i) => {
        const error = errors[i]?.split('Usage:')[0]
        // refused before the voice is read: no speech files
        if (op.op === 'tts' && NO_SPEECH.test(error ?? '')) return []
        if (error && (error.trim().endsWith(NO_SHAPE) || values.some((v) => error.includes(v))))
          return []
        return [`${op.op}.${path}: ${error || 'applied'}`]
      })
      expect(wrong).toEqual([])
    },
    300_000,
  )
})
