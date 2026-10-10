// SPDX-License-Identifier: Apache-2.0
// Clip timing is separate from the main animation sequence; patch it without
// serializing that sequence (docs/spec/pptx-media-timing.md).

export interface MediaTiming {
  spid: number
  kind: 'video' | 'audio'
  loop: boolean
}

const MEDIA = /<p:(video|audio)\b[^>]*>[\s\S]*?<\/p:\1>/g
const attribute = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])(.*?)\\1`, 's').exec(tag)?.[2]?.trim()

interface Span {
  start: number
  openEnd: number
  close: number
  end: number
  empty: boolean
}

/** A balanced element span, including self-closing containers. */
function span(xml: string, tag: string, from = 0): Span | null {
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

function append(xml: string, tag: string, at: Span, child: string): string {
  if (at.empty) return xml.slice(0, at.openEnd - 2) + '>' + child + `</${tag}>` + xml.slice(at.end)
  return xml.slice(0, at.close) + child + xml.slice(at.close)
}

/** The common media node's own target, excluding any start/end-condition targets. */
function mediaTiming(node: string, kind: MediaTiming['kind']): MediaTiming | null {
  const time = span(node, 'p:cTn')
  if (!time) return null
  const target = /<p:spTgt\b[^>]*>/.exec(node.slice(time.end))?.[0]
  const spid = target && attribute(target, 'spid')
  if (!spid || !/^\d+$/.test(spid)) return null
  return {
    spid: Number(spid),
    kind,
    loop: attribute(node.slice(time.start, time.openEnd), 'repeatCount') === 'indefinite',
  }
}

/** Playback starts remain ordinary play animations; read only clip loop options here. */
export function readMediaTiming(bodySuffix: string): MediaTiming[] {
  const timing = span(bodySuffix, 'p:timing')
  if (!timing) return []
  const out: MediaTiming[] = []
  for (const m of bodySuffix.slice(timing.start, timing.end).matchAll(MEDIA)) {
    const value = mediaTiming(m[0], m[1] as MediaTiming['kind'])
    if (value) out.push(value)
  }
  return out
}

function mediaNode({ spid, kind }: MediaTiming, id: number): string {
  return (
    `<p:${kind}><p:cMediaNode vol="80000">` +
    `<p:cTn id="${id}" fill="hold" display="0" repeatCount="indefinite">` +
    '<p:stCondLst><p:cond delay="indefinite"/></p:stCondLst>' +
    '<p:endCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:endCondLst>' +
    `</p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cMediaNode></p:${kind}>`
  )
}

/** Add missing loop nodes, or change only the repeat attribute of existing clips. */
export function patchMediaTimingXml(bodySuffix: string, media: readonly MediaTiming[]): string {
  if (!media.length) return bodySuffix
  const requested = new Map(media.map((m) => [m.spid, m]))
  const seen = new Set<number>()
  const original = span(bodySuffix, 'p:timing')
  const existing = original ? bodySuffix.slice(original.start, original.end) : ''
  const patched = existing.replace(MEDIA, (node: string, kind: MediaTiming['kind']) => {
    const current = mediaTiming(node, kind)
    const desired = current && requested.get(current.spid)
    if (!desired) return node
    seen.add(desired.spid)
    if (desired.loop === current!.loop) return node
    return node.replace(/<p:cTn\b[^>]*>/, (tag) => {
      const without = tag.replace(/\srepeatCount\s*=\s*(["']).*?\1/s, '')
      return desired.loop ? without.replace(/(\/?>)$/, ' repeatCount="indefinite"$1') : without
    })
  })
  let xml = original
    ? bodySuffix.slice(0, original.start) + patched + bodySuffix.slice(original.end)
    : bodySuffix
  const missing = [...requested.values()].filter((m) => m.loop && !seen.has(m.spid))
  if (!missing.length) return xml

  let lastId = 0
  for (const m of xml.matchAll(/<p:cTn\b[^>]*>/g))
    lastId = Math.max(lastId, Number(attribute(m[0], 'id')) || 0)
  const nodes = missing.map((m) => mediaNode(m, ++lastId)).join('')
  const root = () =>
    `<p:par><p:cTn id="${++lastId}" dur="indefinite" restart="never" nodeType="tmRoot">` +
    `<p:childTnLst>${nodes}</p:childTnLst></p:cTn></p:par>`
  const timing = span(xml, 'p:timing')
  if (!timing) {
    const ending = xml.lastIndexOf('</p:sld>')
    if (ending < 0) return xml
    const extension = xml.lastIndexOf('<p:extLst')
    const at = extension >= 0 ? extension : ending
    return xml.slice(0, at) + `<p:timing><p:tnLst>${root()}</p:tnLst></p:timing>` + xml.slice(at)
  }

  let content = xml.slice(timing.start, timing.end)
  const rootTag = [...content.matchAll(/<p:cTn\b[^>]*>/g)].find(
    (m) => attribute(m[0], 'nodeType') === 'tmRoot',
  )
  const rootSpan = rootTag && span(content, 'p:cTn', rootTag.index)
  if (rootSpan) {
    // childTnLst precedes subTnLst in CT_TLCommonTimeNodeData. Do not accidentally
    // append into a descendant list belonging to a supplemental timeline.
    const body = content.slice(rootSpan.openEnd, rootSpan.close)
    const children = span(body, 'p:childTnLst')
    const sub = body.search(/<p:subTnLst\b/)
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
