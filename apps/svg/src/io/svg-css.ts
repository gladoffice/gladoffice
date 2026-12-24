// SPDX-License-Identifier: Apache-2.0
/**
 * The `<style>` rules the importer applies (docs/spec/svg-editor.md, Import safety): those
 * whose selector the drawing alone decides (tags, classes, ids, attributes, combinators,
 * `:nth-child()`…), with the usual cascade. A rule of a state (`:hover`) and every at-rule
 * is kept as raw text so the exporter can re-emit it untouched, and so are an applied rule's
 * declarations that are no attribute (`isAttributeProperty`).
 */

export interface CssRule {
  selector: string
  declarations: Record<string, string>
  important: Set<string>
  specificity: number
  order: number
}

/** A balanced `(…)`, up to three deep. */
const PARENS = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`
const ATTRIBUTE = String.raw`\[(?:"[^"]*"|'[^']*'|[^\]"'])*\]`
const LIST_ITEM = new RegExp(`(?:${PARENS}|${ATTRIBUTE}|[^,([])+`, 'g')
const PLACE =
  /:(?:(?:first|last|only)-(?:child|of-type)|root|empty|nth-(?:last-)?(?:child|of-type)\([-+\s\dnevod]*\))(?![\w(-])/gi

const NESTED = new RegExp(`:(is|not|where)(${PARENS})`, 'gi')
const ATTRIBUTES = new RegExp(ATTRIBUTE, 'g')

const selectorItems = (list: string): string[] =>
  (list.match(LIST_ITEM) ?? []).map((item) => item.trim()).filter(Boolean)

/** A selector's specificity, or null when more than the drawing decides whether it matches. */
function specificityOf(selector: string): number | null {
  let weight = 0
  let decided = true
  const add = (more: number) => {
    weight += more
    return ''
  }
  const rest = selector
    .replace(NESTED, (_, name: string, list: string) => {
      const weights = selectorItems(list.slice(1, -1)).map((item) => specificityOf(item) ?? NaN)
      if (weights.some(Number.isNaN)) decided = false
      return name.toLowerCase() === 'where' ? '' : add(Math.max(0, ...weights))
    })
    .replace(ATTRIBUTES, () => add(10))
    .replace(PLACE, () => add(10))
  // a state, a namespace or an escape
  if (!decided || /[^\w\s#.>+~*\u0080-\uffff-]/.test(rest)) return null
  const tags = rest.replace(/[#.][^\s#.>+~*]+/g, (part) => add(part[0] === '#' ? 100 : 10))
  return weight + (tags.match(/[^\s>+~*]+/g)?.length ?? 0)
}

export interface Declarations {
  declarations: Record<string, string>
  important: Set<string>
}

const FONT =
  /^((?:(?:normal|italic|oblique|bold|\d+)\s+)*)([\d.]+(?:px|pt|pc|in|cm|mm|em|ex|%))(?:\s*\/\s*(\S+))?\s+([^/]+)$/i

/** A `font` as the longhands the model has; one it cannot split (`caption`) stays as it is. */
function fontLonghands(value: string): [property: string, value: string][] {
  const [, words = '', size, lineHeight, family] = FONT.exec(value) ?? []
  if (!size || !family) return [['font', value]]
  return [
    ['font-style', /italic|oblique/i.exec(words)?.[0] ?? 'normal'],
    ['font-weight', /bold|\d+/i.exec(words)?.[0] ?? 'normal'],
    ['font-size', size],
    ...(lineHeight ? [['line-height', lineHeight] as [string, string]] : []),
    ['font-family', family],
  ]
}

/**
 * A declaration block (a rule's or a `style` attribute's) as CSS reads it: comments are
 * dropped, and of duplicates the last wins, in the last one's place, unless an earlier one
 * is `!important`.
 */
export function parseDeclarations(
  body: string,
  onMalformed?: () => void,
): Declarations & { written: [property: string, value: string][] } {
  const declarations: Record<string, string> = {}
  const important = new Set<string>()
  // every declaration in source order, the value as written (`!important` too)
  const written: [string, string][] = []
  for (const declaration of body.replace(/\/\*[\s\S]*?\*\//g, '').split(';')) {
    const separator = declaration.indexOf(':')
    if (separator < 0) {
      if (declaration.trim()) onMalformed?.()
      continue
    }
    const name = declaration.slice(0, separator).trim()
    // custom property names are case-sensitive
    const property = name.startsWith('--') ? name : name.toLowerCase()
    let value = declaration.slice(separator + 1).trim()
    if (!property || !value) continue
    const flagged = /!\s*important$/i.exec(value)
    const flag = flagged?.[0] ?? ''
    if (flagged) value = value.slice(0, flagged.index).trim()
    for (const [name, own] of property === 'font' ? fontLonghands(value) : [[property, value]]) {
      written.push([name!, flag ? `${own} ${flag}` : own!])
      if (!own || (!flagged && important.has(name!))) continue
      if (flagged) important.add(name!)
      // the winner takes the last place, so a shorthand between two of its longhands keeps
      // its order against the later one when the block is written back
      delete declarations[name!]
      declarations[name!] = own
    }
  }
  return { declarations, important, written }
}

/** Index just past the `}` that closes the block opening at `start`. */
function blockEnd(text: string, start: number): number {
  let depth = 0
  for (let index = start; index < text.length; index += 1) {
    if (text[index] === '{') depth += 1
    else if (text[index] === '}') {
      depth -= 1
      if (depth === 0) return index + 1
    }
  }
  return text.length
}

/** Split a stylesheet into rules the importer can apply and raw leftovers. */
export function parseStyleSheet(css: string): {
  rules: CssRule[]
  /** the rules the importer cannot apply, for its notice */
  unsupported: string[]
  /** what the saved stylesheet keeps: those rules and the rest of the applied ones, in order */
  kept: string[]
} {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  const unsupported: string[] = []
  const kept: string[] = []
  let cursor = 0
  let order = 0

  while (cursor < text.length) {
    while (cursor < text.length && /\s/.test(text[cursor])) cursor += 1
    if (cursor >= text.length) break

    if (text[cursor] === '@') {
      const semicolon = text.indexOf(';', cursor)
      const brace = text.indexOf('{', cursor)
      const end =
        brace >= 0 && (semicolon < 0 || brace < semicolon)
          ? blockEnd(text, brace)
          : semicolon < 0
            ? text.length
            : semicolon + 1
      unsupported.push(text.slice(cursor, end).trim())
      kept.push(text.slice(cursor, end).trim())
      cursor = end
      continue
    }

    const brace = text.indexOf('{', cursor)
    if (brace < 0) break
    const end = blockEnd(text, brace)
    const raw = text.slice(cursor, end).trim()
    const listed = selectorItems(text.slice(cursor, brace))
    const selectors = listed.filter((selector) => specificityOf(selector) !== null)
    const states = listed.filter((selector) => !selectors.includes(selector))
    cursor = end

    if (states.length > 0 || listed.length === 0) {
      const rule = selectors.length > 0 ? `${states.join(', ')} ${text.slice(brace, end)}` : raw
      unsupported.push(rule)
      kept.push(rule)
      if (selectors.length === 0) continue
    }
    const { declarations, important, written } = parseDeclarations(text.slice(brace + 1, end - 1))
    // Only attribute properties (and custom properties, which the importer resolves) are
    // baked onto the elements; the rest (animation, transition, transform-box, prefixed
    // properties…) means nothing as an attribute and stays a rule, in source order, so the
    // browser's cascade still decides against later @media and :hover rules and inline style
    const rest = new Set(
      Object.keys(declarations).filter(
        (name) => !isAttributeProperty(name) && !name.startsWith('--'),
      ),
    )
    if (rest.size > 0) {
      // as written: a repeated property (`animation-name` around an `animation`) keeps its order
      const body = written.flatMap(([name, value]) => (rest.has(name) ? [`${name}: ${value}`] : []))
      kept.push(`${selectors.join(', ')} { ${body.join('; ')} }`)
      for (const name of rest) delete declarations[name]
    }
    selectors.forEach((selector) => {
      rules.push({
        selector,
        declarations,
        important,
        specificity: specificityOf(selector)!,
        order: order++,
      })
    })
  }

  return { rules, unsupported, kept }
}

/** SVG 2's presentation attributes: the properties that work as attributes too. */
const PRESENTATION = new Set(
  (
    'alignment-baseline baseline-shift clip-path clip-rule color color-interpolation ' +
    'color-interpolation-filters cursor cx cy d direction display dominant-baseline fill ' +
    'fill-opacity fill-rule filter flood-color flood-opacity font-family font-size ' +
    'font-size-adjust font-stretch font-style font-variant font-weight height image-rendering ' +
    'letter-spacing lighting-color marker-end marker-mid marker-start mask opacity overflow ' +
    'paint-order pointer-events r rx ry shape-rendering stop-color stop-opacity stroke ' +
    'stroke-dasharray stroke-dashoffset stroke-linecap stroke-linejoin stroke-miterlimit ' +
    'stroke-opacity stroke-width text-anchor text-decoration text-overflow text-rendering ' +
    'transform unicode-bidi vector-effect visibility white-space width word-spacing ' +
    'writing-mode x y'
  ).split(' '),
)

/**
 * Whether the importer writes a declaration as an attribute: a presentation attribute, or
 * `mix-blend-mode`, which it maps to the layer's blend mode (svg-effects.md, Blend modes).
 * `transform-origin` is a presentation attribute in SVG 2, but it pairs with
 * `transform-box`, which is not, so both stay CSS.
 */
export const isAttributeProperty = (name: string) =>
  PRESENTATION.has(name) || name === 'mix-blend-mode'

/**
 * The rules that match each element, found while the document is still as written: the import
 * takes elements out, which changes what `:nth-child()` or `a + b` matches.
 */
export function matchRules(document: Document, rules: CssRule[]): Map<Element, CssRule[]> {
  const matched = new Map<Element, CssRule[]>()
  for (const rule of rules) {
    try {
      // asked of the document: from the root, jsdom does not match `svg .k`
      for (const element of Array.from(document.querySelectorAll(rule.selector)))
        matched.set(element, [...(matched.get(element) ?? []), rule])
    } catch {
      // not a selector: no program applies the rule
    }
  }
  return matched
}

/** Cascade of an element's rules, with the properties an `!important` one won. */
export function resolveMatchedStyle(rules: CssRule[] = []): Declarations {
  const winners = new Map<string, { weight: number; order: number; value: string }>()
  for (const rule of rules) {
    for (const [property, value] of Object.entries(rule.declarations)) {
      const weight = rule.specificity + (rule.important.has(property) ? 1000 : 0)
      const current = winners.get(property)
      if (
        !current ||
        weight > current.weight ||
        (weight === current.weight && rule.order >= current.order)
      ) {
        winners.set(property, { weight, order: rule.order, value })
      }
    }
  }
  return {
    declarations: Object.fromEntries(
      [...winners].map(([property, { value }]) => [property, value]),
    ),
    important: new Set([...winners].filter(([, { weight }]) => weight >= 1000).map(([p]) => p)),
  }
}
