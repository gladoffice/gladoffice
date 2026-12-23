// SPDX-License-Identifier: Apache-2.0
// A small XML reader for SVG asset files (docs/spec/svg-asset-library.md): elements,
// attributes, text and line numbers. No DTDs, no entities beyond the five predefined ones
// and numeric references, no processing instructions. What a browser's strict parser refuses
// is refused here too. Node built-ins only, so the checker runs anywhere.

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
/** a character XML 1.0 has no place for, even as a reference */
const NO_CHAR = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u
/** what may stand before the root once: a byte order mark and the declaration */
const START =
  /^\uFEFF?(<\?xml +version=(["'])1\.\d\2( +encoding=(["'])[uU][tT][fF]-8\4)?( +standalone=(["'])(yes|no)\6)? *\?>)?/
/** a character that is not XML's white space (JavaScript's `\s` and `trim` take more) */
const NOT_SPACE = /[^ \t\r\n]/

/** Replaces the predefined and numeric character references; any other `&` is an error. */
function decodeEntities(text, fail) {
  return text.replace(/&(?:#x([0-9a-fA-F]+);|#([0-9]+);|([a-z]+);)?/g, (whole, hex, dec, name) => {
    const code = hex ? parseInt(hex, 16) : Number(dec)
    const char = name ? ENTITIES[name] : code <= 0x10ffff ? String.fromCodePoint(code) : undefined
    if (char === undefined || NO_CHAR.test(char))
      fail(`${whole} is no character reference (a plain & is written &amp;)`)
    return char
  })
}

/** Whether the namespace prefix of `name`, if it has one, is declared on or above `element`. */
function isBound(name, element) {
  const prefix = /^(.+?):/.exec(name)?.[1]
  if (!prefix || prefix === 'xml' || prefix === 'xmlns') return true
  for (let at = element; at; at = at.parent) if (at.attrs.has(`xmlns:${prefix}`)) return true
  return false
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
  const bad = NO_CHAR.exec(source)
  if (bad) {
    advance(bad.index)
    fail(`the character U+${bad[0].codePointAt(0).toString(16).padStart(4, '0')} is not allowed`)
  }
  advance(START.exec(source)[0].length)
  while (pos < source.length) {
    const next = source.indexOf('<', pos)
    const lt = next === -1 ? source.length : next
    if (lt > pos) {
      const text = source.slice(pos, lt)
      if (text.includes(']]>')) fail(']]> in text')
      if (stack.length) stack[stack.length - 1].text += decodeEntities(text, fail)
      else if (NOT_SPACE.test(text)) fail('text outside the root element')
      advance(lt)
      if (next === -1) break
    }
    if (source.startsWith('<!--', pos)) {
      const end = source.indexOf('--', pos + 4)
      if (end === -1 || source[end + 2] !== '>') fail('unclosed comment, or -- inside one')
      comments.push({ text: source.slice(pos + 4, end), line })
      advance(end + 3)
      continue
    }
    // an <?xml-stylesheet?> would load an outside file
    if (source.startsWith('<?', pos))
      fail('only an XML 1.0 declaration in UTF-8, at the very start, may be a <?…?>')
    if (source.startsWith('<![CDATA[', pos)) {
      const end = source.indexOf(']]>', pos)
      if (end === -1) fail('unclosed CDATA')
      if (!stack.length) fail('text outside the root element')
      stack[stack.length - 1].text += source.slice(pos + 9, end)
      advance(end + 3)
      continue
    }
    if (source.startsWith('<!', pos)) fail('DOCTYPE and other declarations are not allowed')
    if (source[pos + 1] === '/') {
      const end = source.indexOf('>', pos)
      if (end === -1) fail('unclosed end tag')
      const name = source.slice(pos + 2, end).replace(/[ \t\r\n]+$/, '')
      const open = stack.pop()
      if (!open || open.name !== name) fail(`end tag </${name}> does not match`)
      advance(end + 1)
      continue
    }
    const tag = /^<([A-Za-z_][\w.:-]*)/.exec(source.slice(pos, pos + 200))
    if (!tag) fail('malformed tag')
    const element = { name: tag[1], attrs: new Map(), children: [], text: '', line, parent: null }
    let cursor = pos + tag[0].length
    const attrPattern =
      /[ \t\r\n]+([A-Za-z_][\w.:-]*)[ \t\r\n]*=[ \t\r\n]*("([^"<]*)"|'([^'<]*)')|[ \t\r\n]*(\/?)>/y
    let closed = false
    let selfClosing = false
    while (!closed) {
      attrPattern.lastIndex = cursor
      const m = attrPattern.exec(source)
      if (!m) fail(`malformed attributes in <${element.name}>`)
      cursor = attrPattern.lastIndex
      if (m[1]) {
        if (element.attrs.has(m[1])) fail(`duplicate attribute ${m[1]} in <${element.name}>`)
        element.attrs.set(m[1], decodeEntities(m[3] ?? m[4] ?? '', fail))
      } else {
        closed = true
        selfClosing = m[5] === '/'
      }
    }
    if (stack.length) {
      element.parent = stack[stack.length - 1]
      element.parent.children.push(element)
    } else if (root) fail('more than one root element')
    else root = element
    const unbound = [element.name, ...element.attrs.keys()].find((n) => !isBound(n, element))
    if (unbound) fail(`the prefix of ${unbound} has no xmlns`)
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
