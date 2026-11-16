// SPDX-License-Identifier: Apache-2.0
// A small XML reader for SVG asset files (docs/spec/svg-asset-library.md): elements,
// attributes, text and line numbers. No DTDs, no entities beyond the five predefined ones
// and numeric references. Node built-ins only, so the checker runs anywhere.

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }

/** Replaces the predefined and numeric character references. */
export function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (whole, name) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[name] ?? whole
  })
}

/**
 * Parses `source` into `{ root, comments }`. An element is
 * `{ name, attrs: Map, children: [], text, line, parent }`; `text` is the element's own
 * text content (decoded). Throws an Error with a line number on malformed markup.
 */
export function parseXml(source) {
  let pos = 0
  let line = 1
  const comments = []
  let root = null
  const stack = []
  const fail = (message) => {
    throw new Error(`line ${line}: ${message}`)
  }
  const advance = (to) => {
    for (let i = pos; i < to; i++) if (source.charCodeAt(i) === 10) line++
    pos = to
  }
  while (pos < source.length) {
    const lt = source.indexOf('<', pos)
    if (lt === -1) {
      if (source.slice(pos).trim() && stack.length) fail('unclosed element')
      advance(source.length)
      break
    }
    if (lt > pos) {
      const text = source.slice(pos, lt)
      if (stack.length) stack[stack.length - 1].text += decodeEntities(text)
      else if (text.trim()) fail('text outside the root element')
      advance(lt)
    }
    if (source.startsWith('<!--', pos)) {
      const end = source.indexOf('-->', pos)
      if (end === -1) fail('unclosed comment')
      comments.push({ text: source.slice(pos + 4, end), line })
      advance(end + 3)
      continue
    }
    if (source.startsWith('<?', pos)) {
      const end = source.indexOf('?>', pos)
      if (end === -1) fail('unclosed processing instruction')
      advance(end + 2)
      continue
    }
    if (source.startsWith('<![CDATA[', pos)) {
      const end = source.indexOf(']]>', pos)
      if (end === -1) fail('unclosed CDATA')
      if (stack.length) stack[stack.length - 1].text += source.slice(pos + 9, end)
      advance(end + 3)
      continue
    }
    if (source.startsWith('<!', pos)) fail('DOCTYPE and other declarations are not allowed')
    if (source[pos + 1] === '/') {
      const end = source.indexOf('>', pos)
      if (end === -1) fail('unclosed end tag')
      const name = source.slice(pos + 2, end).trim()
      const open = stack.pop()
      if (!open || open.name !== name) fail(`end tag </${name}> does not match`)
      advance(end + 1)
      continue
    }
    const tag = /^<([A-Za-z_][\w.:-]*)/.exec(source.slice(pos, pos + 200))
    if (!tag) fail('malformed tag')
    const element = { name: tag[1], attrs: new Map(), children: [], text: '', line, parent: null }
    let cursor = pos + tag[0].length
    const attrPattern = /\s*([A-Za-z_][\w.:-]*)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?)>|\s+/y
    let closed = false
    let selfClosing = false
    while (!closed) {
      attrPattern.lastIndex = cursor
      const m = attrPattern.exec(source)
      if (!m) fail(`malformed attributes in <${element.name}>`)
      cursor = attrPattern.lastIndex
      if (m[1]) {
        if (element.attrs.has(m[1])) fail(`duplicate attribute ${m[1]} in <${element.name}>`)
        element.attrs.set(m[1], decodeEntities(m[3] ?? m[4] ?? ''))
      } else if (m[0].trim().endsWith('>')) {
        closed = true
        selfClosing = m[5] === '/'
      }
    }
    if (stack.length) {
      element.parent = stack[stack.length - 1]
      element.parent.children.push(element)
    } else if (root) fail('more than one root element')
    else root = element
    advance(cursor)
    if (!selfClosing) stack.push(element)
  }
  if (stack.length) fail(`unclosed <${stack[stack.length - 1].name}>`)
  if (!root) throw new Error('line 1: no root element')
  return { root, comments }
}

/** Every element below `element` (not itself), in document order. */
export function* descendants(element) {
  for (const child of element.children) {
    yield child
    yield* descendants(child)
  }
}
