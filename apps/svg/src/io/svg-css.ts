// SPDX-License-Identifier: Apache-2.0
/**
 * The `<style>` subset the importer understands (spec §6.2.1): simple selectors
 * (`tag`, `.class`, `#id`, `tag.class`, `tag#id`, `*` and comma-separated lists of
 * those) with the usual specificity cascade. Everything else — combinators,
 * attribute selectors, pseudo-classes and at-rules — is kept as raw text so the
 * exporter can re-emit it untouched, and so are a simple rule's `animation` declarations.
 */

export interface CssRule {
  selector: string
  declarations: Record<string, string>
  important: Set<string>
  specificity: number
  order: number
}

/** `tag`, `*`, and any run of `#id` / `.class` parts appended to either. */
const SIMPLE_SELECTOR = /^(\*|[A-Za-z_][\w-]*)?((?:[#.][\w-]+)*)$/
const SELECTOR_PART = /[#.][\w-]+/g

interface ParsedSelector {
  tag: string | null
  ids: string[]
  classes: string[]
  specificity: number
}

function parseSelector(selector: string): ParsedSelector | null {
  const match = SIMPLE_SELECTOR.exec(selector.trim())
  if (!match) return null
  const [, head, rest] = match
  if (!head && !rest) return null

  const ids: string[] = []
  const classes: string[] = []
  for (const part of rest?.match(SELECTOR_PART) ?? []) {
    if (part.startsWith('#')) ids.push(part.slice(1))
    else classes.push(part.slice(1))
  }
  const tag = !head || head === '*' ? null : head
  return {
    tag,
    ids,
    classes,
    specificity: ids.length * 100 + classes.length * 10 + (tag ? 1 : 0),
  }
}

export interface Declarations {
  declarations: Record<string, string>
  important: Set<string>
}

/**
 * A declaration block (a rule's or a `style` attribute's) as CSS reads it: comments are
 * dropped, and of duplicates the last wins unless an earlier one is `!important`.
 */
export function parseDeclarations(body: string, onMalformed?: () => void): Declarations {
  const declarations: Record<string, string> = {}
  const important = new Set<string>()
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
    if (flagged) value = value.slice(0, flagged.index).trim()
    if (!value || (!flagged && important.has(property))) continue
    if (flagged) important.add(property)
    declarations[property] = value
  }
  return { declarations, important }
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
export function parseStyleSheet(css: string): { rules: CssRule[]; unsupported: string[] } {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: CssRule[] = []
  const unsupported: string[] = []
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
      cursor = end
      continue
    }

    const brace = text.indexOf('{', cursor)
    if (brace < 0) break
    const end = blockEnd(text, brace)
    const raw = text.slice(cursor, end).trim()
    const selectors = text
      .slice(cursor, brace)
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
    const parsed = selectors.map(parseSelector)
    cursor = end

    if (selectors.length === 0 || parsed.some((selector) => selector === null)) {
      unsupported.push(raw)
      continue
    }
    const { declarations, important } = parseDeclarations(text.slice(brace + 1, end - 1))
    // `animation` is no presentation attribute, so it is never baked: it stays a rule of the
    // kept stylesheet, in source order, so @media and :hover rules after it still override it
    const animation = Object.keys(declarations).filter((name) => name.startsWith('animation'))
    if (animation.length > 0) {
      const body = animation.map(
        (name) => `${name}: ${declarations[name]}${important.has(name) ? ' !important' : ''}`,
      )
      unsupported.push(`${selectors.join(', ')} { ${body.join('; ')} }`)
      for (const name of animation) delete declarations[name]
    }
    selectors.forEach((selector, index) => {
      rules.push({
        selector,
        declarations,
        important,
        specificity: parsed[index]!.specificity,
        order: order++,
      })
    })
  }

  return { rules, unsupported }
}

/** True when `element` matches one of the simple selectors of the subset. */
export function matchesSelector(element: Element, selector: string): boolean {
  const parsed = parseSelector(selector)
  if (!parsed) return false
  if (parsed.tag !== null && parsed.tag !== element.localName) return false
  if (parsed.ids.some((id) => element.getAttribute('id') !== id)) return false
  if (parsed.classes.length > 0) {
    const classes = (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)
    if (parsed.classes.some((name) => !classes.includes(name))) return false
  }
  return true
}

/** Cascade of the matched rules only, with the properties an `!important` rule won. */
export function resolveMatchedStyle(element: Element, rules: CssRule[]): Declarations {
  const winners = new Map<string, { weight: number; order: number; value: string }>()
  for (const rule of rules) {
    if (!matchesSelector(element, rule.selector)) continue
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
