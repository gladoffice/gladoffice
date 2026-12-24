// SPDX-License-Identifier: Apache-2.0
// Shapes of a slide that share an id (docs/spec/pptx-mapping.md, Saving onto the original).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { run, tempDir } from './helpers'

const LAYOUT = 'ppt/slideLayouts/slideLayout1.xml'
const slidePath = (n: number) => `ppt/slides/slide${n}.xml`
const box = (name: string, x: number) =>
  `<p:sp><p:nvSpPr><p:cNvPr id="40" name="${name}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="1000000"/><a:ext cx="900000" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:sp>`
/** Three starts past the slide's right edge, which the audit reports */
const SHAPES = box('One', 1000000) + box('Two', 3000000) + box('Three', 90000000)

/** two slides and a layout, each with three shapes of one id */
async function deck(dir: string): Promise<string> {
  const ops = [{ op: 'addBlankSlide', target: { slide: 0 } }]
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  const made = await run(['create', '--type', 'pptx', '--ops', 'ops.json', '--out', 'a.pptx'], {
    cwd: dir,
  })
  expect(made.code, made.stderr).toBe(0)
  const file = join(dir, 'a.pptx')
  const zip = unzipSync(readFileSync(file))
  for (const path of [slidePath(1), slidePath(2), LAYOUT])
    zip[path] = strToU8(strFromU8(zip[path]!).replace('</p:spTree>', `${SHAPES}</p:spTree>`))
  writeFileSync(file, zipSync(zip))
  return file
}
interface Shape {
  id: string
  kind?: string
  name?: string
}
const json = async (dir: string, argv: string[]) =>
  (await run([...argv, '--json'], { cwd: dir })).json()
const ours = (shapes: Shape[]) => shapes.filter((e) => /^(One|Two|Three)$/.test(e.name ?? ''))
const names = (xml: string) => [...xml.matchAll(/ name="(One|Two|Three)"/g)].map((m) => m[1])
const part = (file: string, path: string) => strFromU8(unzipSync(readFileSync(file))[path]!)

async function apply(dir: string, ops: unknown[], ...flags: string[]) {
  writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
  return json(dir, ['slides', 'apply', 'a.pptx', '--ops', 'ops.json', '--out', 'b.pptx', ...flags])
}

describe('shapes that share an id', () => {
  it('slides read names each of the shapes that share an id, and apply changes the named one', async () => {
    const dir = tempDir()
    await deck(dir)
    const { detail } = await json(dir, ['slides', 'read', 'a.pptx'])
    const [one, two, three] = ours(detail.pages[1].elements)
    expect(one!.id).toBe('e_40')
    expect(one!.kind).toBe('rect')
    expect(new Set([one!.id, two!.id, three!.id]).size).toBe(3)
    const at = (el: string) => ({ slide: 1, el })
    const r = await apply(dir, [
      { op: 'deleteElement', target: at(two!.id) },
      {
        op: 'setTransform',
        target: at(three!.id),
        box: { x: 5000000, y: 1000000, cx: 900000, cy: 900000 },
      },
    ])
    expect(r.status, JSON.stringify(r)).toBe('ok')
    const xml = part(join(dir, 'b.pptx'), slidePath(2))
    expect(names(xml)).toEqual(['One', 'Three'])
    expect(xml.slice(xml.indexOf('name="Three"'))).toContain('x="5000000"')
    // but for the ids, which the Office repair of every write separates too
    const other = (file: string) =>
      part(join(dir, file), slidePath(1)).replace(/(<p:cNvPr id=")\d+/g, '$1')
    expect(other('b.pptx')).toBe(other('a.pptx'))
  })

  it('a dry run and a refused batch write nothing', async () => {
    const dir = tempDir()
    const file = await deck(dir)
    const before = readFileSync(file)
    const { detail } = await json(dir, ['slides', 'read', 'a.pptx'])
    const two = {
      op: 'deleteElement',
      target: { slide: 0, el: ours(detail.pages[0].elements)[1]!.id },
    }
    expect((await apply(dir, [two], '--dry-run')).detail.batch.applied).toBe(1)
    const refused = await apply(dir, [
      two,
      { op: 'deleteElement', target: { slide: 0, el: 'e_999' } },
    ])
    expect(refused.detail.failures).toHaveLength(1)
    expect(existsSync(join(dir, 'b.pptx'))).toBe(false)
    expect(readFileSync(file).equals(before)).toBe(true)
  })

  it("a layout's shapes too", async () => {
    const dir = tempDir()
    await deck(dir)
    const { detail } = await json(dir, ['slides', 'read', 'a.pptx', '--layouts'])
    const layout = detail.layouts.find((l: { path: string }) => l.path === LAYOUT)
    const [, two] = ours(layout.elements)
    const box = { x: 7000000, y: 1000000, cx: 900000, cy: 900000 }
    await apply(dir, [{ op: 'setTransform', target: { part: LAYOUT, el: two!.id }, box }])
    const xml = part(join(dir, 'b.pptx'), LAYOUT)
    expect(names(xml)).toEqual(['One', 'Two', 'Three'])
    const [from, to] = [xml.indexOf('name="Two"'), xml.indexOf('name="Three"')]
    expect(xml.slice(from, to)).toContain('x="7000000"')
  })

  it('the audit names the same shapes', async () => {
    const dir = tempDir()
    await deck(dir)
    const { detail } = await json(dir, ['slides', 'read', 'a.pptx'])
    const audit = await json(dir, ['slides', 'audit', 'a.pptx'])
    const three = ours(detail.pages[0].elements)[2]!.id
    expect(JSON.stringify(audit.detail.issues)).toContain(three)
    expect(three).not.toBe('e_40')
  })
})
