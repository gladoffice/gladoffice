// SPDX-License-Identifier: Apache-2.0
// Clip timing is separate from the main animation sequence; patch it without
// serializing that sequence (docs/spec/pptx-media-timing.md).
import { setAttribute } from '@gladoffice/ooxml-repair/opc'

interface MediaTiming {
  spid: number
  kind: 'video' | 'audio'
  loop: boolean
  /** 0 to 1. Absent keeps the file's volume, or 80,000 for a new node. */
  volume?: number
  /** Original clip node, retained only while rewriting an existing timeline. */
  rawXml?: string
}

const TIME_NODES = /<!--[\s\S]*?-->|<p:cTn\b[^>]*>/g
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 's').exec(tag)?.[2]?.trim()

export interface Span {
  start: number
  openEnd: number
  close: number
  end: number
  empty: boolean
}

/** A balanced element span, including self-closing containers. */
export function span(xml: string, tag: string, from = 0): Span | null {
  const re = new RegExp(`<!--[\\s\\S]*?-->|</?${tag}\\b[^>]*>`, 'g')
  re.lastIndex = from
  let start = -1
  let openEnd = -1
  let depth = 0
  for (let m; (m = re.exec(xml));) {
    if (m[0].startsWith('<!--')) continue
    if (m[0].startsWith('</')) {
      if (depth > 0 && --depth === 0)
        return { start, openEnd, close: m.index, end: re.lastIndex, empty: false }
    } else {
      if (start < 0) {
        start = m.index
        openEnd = re.lastIndex
        if (m[0].endsWith('/>'))
          return { start, openEnd, close: openEnd, end: openEnd, empty: true }
      }
      if (!m[0].endsWith('/>')) depth++
    }
  }
  return null
}

/** The slide's <p:timing>. A bodySuffix starts inside p:spTree, so look only after
 * </p:cSld>: p:cSld's own extLst comes before it. */
export function slideTiming(xml: string): Span | null {
  const cSldEnd = xml.indexOf('</p:cSld>')
  return span(xml, 'p:timing', cSldEnd < 0 ? 0 : cSldEnd)
}

function append(xml: string, tag: string, at: Span, child: string): string {
  if (at.empty) return xml.slice(0, at.openEnd - 2) + '>' + child + `</${tag}>` + xml.slice(at.end)
  return xml.slice(0, at.close) + child + xml.slice(at.close)
}

/** The common media node's own target, excluding any start/end-condition targets. */
function mediaTiming(node: string, kind: MediaTiming['kind']): MediaTiming | null {
  const time = span(node, 'p:cTn')
  if (!time) return null
  const target = span(node, 'p:spTgt', time.end)
  const spid = target && attribute(node.slice(target.start, target.openEnd), 'spid')
  if (!spid || !/^\d+$/.test(spid)) return null
  return {
    spid: Number(spid),
    kind,
    loop: attribute(node.slice(time.start, time.openEnd), 'repeatCount') === 'indefinite',
  }
}

/** Byte ranges keep comments, including apparent closing tags inside them, inert. */
function mediaNodes(xml: string): Array<Span & { kind: MediaTiming['kind']; xml: string }> {
  const found: Array<Span & { kind: MediaTiming['kind']; xml: string }> = []
  const tags = /<!--[\s\S]*?-->|<p:(video|audio|extLst)\b[^>]*>/g
  for (let m; (m = tags.exec(xml));) {
    if (!m[1]) continue
    const range = span(xml, `p:${m[1]}`, m.index)
    if (!range) continue
    tags.lastIndex = range.end
    if (m[1] !== 'extLst')
      found.push({
        ...range,
        kind: m[1] as MediaTiming['kind'],
        xml: xml.slice(range.start, range.end),
      })
  }
  return found
}

/** What PowerPoint gives every clip nobody turned down: a clip here has no volume then. */
export const PLAIN_VOLUME = 0.8

export function mediaVolume(xml: string): number | undefined {
  const vol = attribute(/<p:cMediaNode\b[^>]*>/.exec(xml)![0], 'vol')
  if (vol !== undefined)
    return vol.endsWith('%') ? Number(vol.slice(0, -1)) / 100 : Number(vol) / 100000
}

export function readMediaTiming(
  bodySuffix: string,
  { preserveXml = false }: { preserveXml?: boolean } = {},
): MediaTiming[] {
  const timing = slideTiming(bodySuffix)
  if (!timing) return []
  const out: MediaTiming[] = []
  for (const node of mediaNodes(bodySuffix.slice(timing.start, timing.end))) {
    const value = mediaTiming(node.xml, node.kind)
    if (value) out.push(preserveXml ? { ...value, rawXml: node.xml } : value)
  }
  return out
}

function mediaNode({ spid, kind, loop, volume }: MediaTiming, id: number): string {
  const vol = Math.round(Math.min(1, Math.max(0, volume ?? PLAIN_VOLUME)) * 100000)
  return (
    `<p:${kind}><p:cMediaNode vol="${vol}">` +
    `<p:cTn id="${id}" fill="hold" display="0"${loop ? ' repeatCount="indefinite"' : ''}>` +
    '<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>' +
    '<p:endCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>' +
    `</p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:${kind}>`
  )
}

/** These clips without the end at the next click, which would end a paused one the click lets go on. */
export function playPastClicks(bodySuffix: string, spids: ReadonlySet<number>): string {
  const timing = slideTiming(bodySuffix)
  if (!timing || !spids.size) return bodySuffix
  let xml = bodySuffix.slice(timing.start, timing.end)
  for (const node of mediaNodes(xml).reverse()) {
    const end = span(node.xml, 'p:endCondLst')
    if (!end || !spids.has(mediaTiming(node.xml, node.kind)?.spid ?? -1)) continue
    if (!/\bevt\s*=\s*["']onNext["']/.test(node.xml.slice(end.start, end.end))) continue
    xml = xml.slice(0, node.start + end.start) + xml.slice(node.start + end.end)
  }
  return bodySuffix.slice(0, timing.start) + xml + bodySuffix.slice(timing.end)
}

/** Canonical lexical values for the engine's regex-based reader, on a copy only. */
export function normalizedTimingXml(bodySuffix: string): string {
  const normalized = new Set([
    'nodeType',
    'presetClass',
    'presetID',
    'presetSubtype',
    'spid',
    'id',
    'delay',
    'dur',
  ])
  const timing = slideTiming(bodySuffix)
  if (!timing) return bodySuffix
  const xml = bodySuffix
    .slice(timing.start, timing.end)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<[^>]+>/g, (tag) =>
      tag.replace(
        /([\w:]+)\s*=\s*(["'])(.*?)\2/gs,
        (_all, name: string, _quote: string, value: string) => {
          const text = normalized.has(name) ? value.trim() : value
          return `${name}="${text.replace(/"/g, '&quot;')}"`
        },
      ),
    )
  return bodySuffix.slice(0, timing.start) + xml + bodySuffix.slice(timing.end)
}

/** Restored nodes get fresh IDs, with references to their own child nodes remapped. */
function freshTimingIds(xml: string, next: () => number): string {
  const ids = new Map<number, number>()
  const changed = xml.replace(TIME_NODES, (tag) => {
    if (tag.startsWith('<!--')) return tag
    const old = attribute(tag, 'id')
    if (old === undefined) return tag
    const id = next()
    ids.set(Number(old), id)
    return tag.replace(/(\sid\s*=\s*)(["']).*?\2/s, `$1"${id}"`)
  })
  return changed.replace(/<!--[\s\S]*?-->|<p:tn\b[^>]*>/g, (tag) => {
    if (tag.startsWith('<!--')) return tag
    const old = attribute(tag, 'val')
    const id = old === undefined ? undefined : ids.get(Number(old))
    return id === undefined ? tag : tag.replace(/(\sval\s*=\s*)(["']).*?\2/s, `$1"${id}"`)
  })
}

function playback(xml: string, { loop, volume }: MediaTiming): string {
  if (volume !== undefined && volume !== mediaVolume(xml))
    xml = xml.replace(/<p:cMediaNode\b[^>]*>/, (tag) =>
      setAttribute(tag, 'vol', String(Math.round(volume * 100000))),
    )
  const time = span(xml, 'p:cTn')
  if (!time) return xml
  const tag = xml.slice(time.start, time.openEnd)
  if ((attribute(tag, 'repeatCount') === 'indefinite') === loop) return xml
  const without = tag.replace(/\srepeatCount\s*=\s*(["']).*?\1/s, '')
  const changed = loop ? without.replace(/(\/?>)$/, ' repeatCount="indefinite"$1') : without
  return xml.slice(0, time.start) + changed + xml.slice(time.openEnd)
}

/** Give the engine an exact spelling for references it is about to remove. */
export function canonicalMediaTargetXml(bodySuffix: string, spid: number): string {
  const timing = slideTiming(bodySuffix)
  if (!timing) return bodySuffix
  const xml = bodySuffix.slice(timing.start, timing.end)
  // a held one is not about to be removed (triggers.ts)
  const tags = /<!--[\s\S]*?-->|<p:(spTgt(?! held)|extLst)\b[^>]*>/g
  const chunks: string[] = []
  let offset = 0
  for (let m; (m = tags.exec(xml));) {
    if (m[1] === 'extLst') {
      const extension = span(xml, 'p:extLst', m.index)
      if (extension) tags.lastIndex = extension.end
    } else if (m[1] === 'spTgt' && Number(attribute(m[0], 'spid')) === spid) {
      chunks.push(xml.slice(offset, m.index))
      chunks.push(
        m[0]
          .replace(/\sspid\s*=\s*(["']).*?\1/s, '')
          .replace('<p:spTgt', `<p:spTgt spid="${spid}"`),
      )
      offset = tags.lastIndex
    }
  }
  chunks.push(xml.slice(offset))
  return bodySuffix.slice(0, timing.start) + chunks.join('') + bodySuffix.slice(timing.end)
}

/** A replaced media shape keeps its node's settings, with self-targets redirected. */
export function retargetMediaTiming(
  media: MediaTiming,
  spid: number,
  loop: boolean,
  volume: number | undefined,
): MediaTiming {
  const rawXml = media.rawXml?.replace(/<!--[\s\S]*?-->|<p:spTgt\b[^>]*>/g, (tag) => {
    if (tag.startsWith('<!--') || Number(attribute(tag, 'spid')) !== media.spid) return tag
    return tag.replace(/(\sspid\s*=\s*)(["']).*?\2/s, `$1"${spid}"`)
  })
  // a clip turned up to full has no volume any more
  if (rawXml && mediaVolume(rawXml) !== undefined) volume ??= PLAIN_VOLUME
  return { ...media, spid, loop, volume, ...(rawXml ? { rawXml } : {}) }
}

export function patchMediaTimingXml(bodySuffix: string, media: readonly MediaTiming[]): string {
  if (!media.length) return bodySuffix
  const usedIds = new Set<number>()
  let lastId = 0
  for (const m of bodySuffix.matchAll(TIME_NODES)) {
    if (m[0].startsWith('<!--')) continue
    const id = Number(attribute(m[0], 'id'))
    if (Number.isInteger(id) && id >= 0 && id <= 0xffffffff) {
      usedIds.add(id)
      lastId = Math.max(lastId, id)
    }
  }
  const nextId = () => {
    do {
      lastId = lastId === 0xffffffff ? 0 : lastId + 1
    } while (usedIds.has(lastId))
    usedIds.add(lastId)
    return lastId
  }
  const requested = new Map(media.map((m) => [m.spid, m]))
  const seen = new Set<number>()
  const original = slideTiming(bodySuffix)
  const existing = original ? bodySuffix.slice(original.start, original.end) : ''
  const chunks: string[] = []
  let offset = 0
  for (const node of mediaNodes(existing)) {
    chunks.push(existing.slice(offset, node.start))
    offset = node.end
    const current = mediaTiming(node.xml, node.kind)
    const desired = current && requested.get(current.spid)
    if (!desired) chunks.push(node.xml)
    else {
      seen.add(desired.spid)
      const preserved =
        desired.rawXml && desired.rawXml !== node.xml
          ? freshTimingIds(desired.rawXml, nextId)
          : node.xml
      chunks.push(playback(preserved, desired))
    }
  }
  chunks.push(existing.slice(offset))
  const patched = chunks.join('')
  let xml = original
    ? bodySuffix.slice(0, original.start) + patched + bodySuffix.slice(original.end)
    : bodySuffix
  const missing = [...requested.values()].filter(
    (m) => (m.loop || m.rawXml || m.volume !== undefined) && !seen.has(m.spid),
  )
  if (!missing.length) return xml

  const nodes = missing
    .map((m) => (m.rawXml ? playback(freshTimingIds(m.rawXml, nextId), m) : mediaNode(m, nextId())))
    .join('')
  const root = () =>
    `<p:par><p:cTn id="${nextId()}" dur="indefinite" restart="never" nodeType="tmRoot">` +
    `<p:childTnLst>${nodes}</p:childTnLst></p:cTn></p:par>`
  const timing = slideTiming(xml)
  if (!timing) {
    // patchSlideXml puts it where the schema has it
    const at = xml.lastIndexOf('</p:sld>')
    if (at < 0) return xml
    return xml.slice(0, at) + `<p:timing><p:tnLst>${root()}</p:tnLst></p:timing>` + xml.slice(at)
  }

  let content = xml.slice(timing.start, timing.end)
  const rootTag = [...content.matchAll(TIME_NODES)].find(
    (m) => !m[0].startsWith('<!--') && attribute(m[0], 'nodeType') === 'tmRoot',
  )
  const rootSpan = rootTag && span(content, 'p:cTn', rootTag.index)
  if (rootSpan) {
    // childTnLst precedes subTnLst in CT_TLCommonTimeNodeData. Do not accidentally
    // append into a descendant list belonging to a supplemental timeline.
    const body = content.slice(rootSpan.openEnd, rootSpan.close)
    const children = span(body, 'p:childTnLst')
    const sub = span(body, 'p:subTnLst')?.start ?? -1
    if (children && (sub < 0 || children.start < sub)) {
      const changed = append(body, 'p:childTnLst', children, nodes)
      content = content.slice(0, rootSpan.openEnd) + changed + content.slice(rootSpan.close)
    } else if (sub >= 0) {
      const at = rootSpan.openEnd + sub
      content = content.slice(0, at) + `<p:childTnLst>${nodes}</p:childTnLst>` + content.slice(at)
    } else content = append(content, 'p:cTn', rootSpan, `<p:childTnLst>${nodes}</p:childTnLst>`)
  } else {
    const list = span(content, 'p:tnLst')
    if (list) content = append(content, 'p:tnLst', list, root())
    else {
      const at = span(content, 'p:timing')!
      const listXml = `<p:tnLst>${root()}</p:tnLst>`
      content = at.empty
        ? append(content, 'p:timing', at, listXml)
        : content.slice(0, at.openEnd) + listXml + content.slice(at.openEnd)
    }
  }
  xml = xml.slice(0, timing.start) + content + xml.slice(timing.end)
  return xml
}
