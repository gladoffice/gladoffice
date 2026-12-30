// SPDX-License-Identifier: Apache-2.0
// Add (copy), rename and remove the slide layouts of a deck's package (docs/spec/ai.md,
// Masters and layouts of a .pptx). The ops edit the archive's parts directly; the executor's
// snapshot undoes a batch that fails.
import { Buffer } from 'buffer'
import {
  listMasterParts,
  listSlideLayouts,
  removePartWithOwnedResources,
} from '@gladoffice/pptx-engine'
import { GuidedError, register, type Op, type OpContext } from '../ops/registry'
import { resolveLayoutPath } from '../ops/slide-ops'

const LAYOUT_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout'
const LAYOUT_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml'

const fileOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const relsOf = (path: string) => path.replace(/([^/]+)$/, '_rels/$1.rels')
const attr = (value: string) =>
  value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;')

function read(ctx: OpContext, path: string): string {
  const xml = ctx.opened.archive.readText(path)
  if (xml == null) throw new GuidedError(`part "${path}" is missing from the package.`)
  return xml
}
// a later `target.part` op of the batch parses the part again, from what this wrote (or finds
// it gone): its parse from validation would put the old XML back when the executor flushes it
function write(ctx: OpContext, path: string, xml: string): void {
  ctx.opened.archive.entries.set(path, Buffer.from(xml, 'utf8'))
  ctx.parts.delete(path)
}

// the executor writes a part edited through `target.part` back at the end of the batch,
// over what these ops wrote to it
function untouched(op: Op, ctx: OpContext, path: string): string {
  if (ctx.touchedParts.has(path))
    throw new GuidedError(
      `op "${op.op}": "${path}" was edited earlier in this batch; run this op in its own batch.`,
    )
  return path
}

const layoutOf = (op: Op, ctx: OpContext, field: 'layout' | 'copy') =>
  untouched(op, ctx, resolveLayoutPath({ op: op.op, layout: op[field] ?? '' }, ctx))

function newName(op: Op, ctx: OpContext, except?: string): string {
  const name = op.name
  if (typeof name !== 'string' || !name.trim() || name.length > 255)
    throw new GuidedError(`op "${op.op}" needs "name": 1 to 255 characters.`)
  const taken = listSlideLayouts(ctx.opened.archive).find(
    (l) => l.path !== except && l.name.toLowerCase() === name.trim().toLowerCase(),
  )
  if (taken) throw new GuidedError(`op "${op.op}": another layout is named "${taken.name}".`)
  return name.trim()
}

const NAMED = /(?<=<p:cSld\b[^>]*?\sname=")[^"]*(?=")/

function withName(xml: string, name: string): string {
  return NAMED.test(xml)
    ? xml.replace(NAMED, () => attr(name))
    : xml.replace(/<p:cSld\b/, (open) => `${open} name="${attr(name)}"`)
}

/** The master whose layouts include `layout`. */
function masterOf(ctx: OpContext, layout: string): string {
  let master = ''
  for (const part of listMasterParts(ctx.opened.archive)) {
    if (part.kind === 'master') master = part.partPath
    else if (part.partPath === layout) return master
  }
  throw new GuidedError(`layout "${layout}" belongs to no slide master.`)
}

function addLayout(op: Op, ctx: OpContext, source: string, name: string): string {
  const archive = ctx.opened.archive
  let n = 1
  while (archive.has(`ppt/slideLayouts/slideLayout${n}.xml`)) n++
  const path = `ppt/slideLayouts/slideLayout${n}.xml`
  write(ctx, path, withName(read(ctx, source), name))
  const rels = archive.readText(relsOf(source))
  if (rels != null) write(ctx, relsOf(path), rels)
  const types = read(ctx, '[Content_Types].xml')
  write(
    ctx,
    '[Content_Types].xml',
    types.replace(
      '</Types>',
      () => `<Override PartName="/${path}" ContentType="${LAYOUT_TYPE}"/></Types>`,
    ),
  )
  const master = untouched(op, ctx, masterOf(ctx, source))
  const masterRels = read(ctx, relsOf(master))
  let rid = 1
  while (masterRels.includes(`Id="rId${rid}"`)) rid++
  write(
    ctx,
    relsOf(master),
    masterRels.replace(
      '</Relationships>',
      () =>
        `<Relationship Id="rId${rid}" Type="${LAYOUT_REL}" Target="../slideLayouts/${fileOf(path)}"/></Relationships>`,
    ),
  )
  // layout ids share one number space with the master ids, from 2147483648 up
  let id = 2147483648
  for (const key of archive.entries.keys())
    if (/^ppt\/(slideMasters\/slideMaster\d+|presentation)\.xml$/.test(key))
      for (const m of read(ctx, key).matchAll(/<p:sld(?:Layout|Master)Id\b[^>]*\bid="(\d+)"/g))
        id = Math.max(id, Number(m[1]) + 1)
  const masterXml = read(ctx, master)
  const entry = `<p:sldLayoutId id="${id}" r:id="rId${rid}"/>`
  write(
    ctx,
    master,
    masterXml.includes('</p:sldLayoutIdLst>')
      ? masterXml.replace('</p:sldLayoutIdLst>', () => `${entry}</p:sldLayoutIdLst>`)
      : masterXml.replace(
          /(<\/p:cSld>\s*<p:clrMap\b[^>]*\/>)/,
          (map) => `${map}<p:sldLayoutIdLst>${entry}</p:sldLayoutIdLst>`,
        ),
  )
  return path
}

function removeLayout(op: Op, ctx: OpContext, path: string): void {
  const archive = ctx.opened.archive
  const on = ctx.opened.deck.slides.flatMap((slide, i) =>
    [...archive.readRels(slide.path).values()].some(
      (r) => r.type === LAYOUT_REL && fileOf(r.target) === fileOf(path),
    )
      ? [i]
      : [],
  )
  if (on.length)
    throw new GuidedError(
      `op "${op.op}": slides ${on.join(', ')} are on "${path}": move them to another layout with setSlideLayout first.`,
    )
  const master = untouched(op, ctx, masterOf(ctx, path))
  const siblings = listMasterParts(archive).filter((p) => p.kind === 'layout')
  if (siblings.filter((p) => masterOf(ctx, p.partPath) === master).length === 1)
    throw new GuidedError(`op "${op.op}": "${path}" is its master's last layout.`)
  const rel = [...archive.readRels(master).values()].find(
    (r) => r.type === LAYOUT_REL && fileOf(r.target) === fileOf(path),
  )!
  write(
    ctx,
    relsOf(master),
    read(ctx, relsOf(master)).replace(
      new RegExp(`<Relationship\\b[^>]*\\bId="${rel.id}"[^>]*/>`),
      '',
    ),
  )
  write(
    ctx,
    master,
    read(ctx, master).replace(new RegExp(`<p:sldLayoutId\\b[^>]*\\br:id="${rel.id}"[^>]*/>`), ''),
  )
  removePartWithOwnedResources(archive, path)
  ctx.parts.delete(path)
}

register({
  name: 'addLayout',
  validate(op, ctx) {
    layoutOf(op, ctx, 'copy')
    newName(op, ctx)
  },
  apply(op, ctx) {
    const path = addLayout(op, ctx, layoutOf(op, ctx, 'copy'), newName(op, ctx))
    return { op, after: { layout: path }, created: [path] }
  },
})

register({
  name: 'renameLayout',
  validate(op, ctx) {
    newName(op, ctx, layoutOf(op, ctx, 'layout'))
  },
  apply(op, ctx) {
    const path = layoutOf(op, ctx, 'layout')
    const before = listSlideLayouts(ctx.opened.archive).find((l) => l.path === path)?.name
    const name = newName(op, ctx, path)
    write(ctx, path, withName(read(ctx, path), name))
    return { op, before: { name: before }, after: { layout: path, name } }
  },
})

register({
  name: 'removeLayout',
  validate(op, ctx) {
    layoutOf(op, ctx, 'layout')
  },
  apply(op, ctx) {
    const path = layoutOf(op, ctx, 'layout')
    removeLayout(op, ctx, path)
    return { op, before: { layout: path } }
  },
})
