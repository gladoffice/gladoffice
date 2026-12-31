// SPDX-License-Identifier: Apache-2.0
// docs/spec/accessibility.md, Names, roles and states: what every component's markup must say.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parse, type AST } from 'svelte/compiler'
import { expect, it } from 'vitest'

const root = new URL('../../../', import.meta.url)
type Element = AST.RegularElement
interface Found {
  file: string
  source: string
  element: Element
  parents: Element[]
}

/** each element of the apps' and packages' components, with the elements around it */
const elements: Found[] = []
const files = execFileSync('git', ['ls-files', 'apps/**/*.svelte', 'packages/**/*.svelte'], {
  cwd: root,
  encoding: 'utf8',
})
for (const file of files.trim().split('\n')) {
  if (/\/(?:tests?|fixtures)\//.test(file)) continue
  const source = readFileSync(new URL(file, root), 'utf8')
  const walk = (node: unknown, parents: Element[]): void => {
    if (!node || typeof node !== 'object') return
    if (Array.isArray(node)) return node.forEach((child) => walk(child, parents))
    const element = node as Element
    if (element.type === 'RegularElement') {
      elements.push({ file, source, element, parents })
      parents = [...parents, element]
    }
    for (const [key, child] of Object.entries(node)) if (key !== 'metadata') walk(child, parents)
  }
  walk(parse(source, { modern: true }).fragment, [])
}

/** an attribute as it is written, '' without a value; undefined when it is not there */
function attribute({ source }: Found, element: Element, name: string): string | undefined {
  const found = element.attributes.find((a) => a.type === 'Attribute' && a.name === name)
  if (found?.type !== 'Attribute') return undefined
  if (found.value === true) return ''
  const parts = Array.isArray(found.value) ? found.value : [found.value]
  return parts.map((part) => source.slice(part.start, part.end)).join('')
}
const has = (found: Found, ...names: string[]) =>
  names.some((name) => attribute(found, found.element, name) !== undefined)
const place = ({ file, source, element }: Found) =>
  `${file}:${source.slice(0, element.start).split('\n').length}`

const EXCEPT = {
  // the table size under the pointer, not a choice; a popover's button, whose own switches say
  // which effect is on
  chosen: /\/(?:ElementsPanel|EffectsPopover)\.svelte/,
  // the open documents' tabs have arrow keys of their own (Header.svelte)
  tabs: /\/TopBar\.svelte/,
  // named where they are used: by a label around them or the attributes handed on
  fields: /\/(?:PasswordInput|NumberInput|RecordTalkDialog)\.svelte/,
}

it('a button drawn as the chosen one says that it is', () => {
  const CHOSEN = /^(?:active|on|selected|current|chosen|is-active)$/
  const silent = elements.filter((found) => {
    const { element } = found
    if (element.name !== 'button' && attribute(found, element, 'role') !== 'button') return false
    const drawn =
      element.attributes.some((a) => a.type === 'ClassDirective' && CHOSEN.test(a.name)) ||
      /[?&]\s*'[^']*\b(?:active|selected|current|chosen)\b/.test(
        attribute(found, element, 'class') ?? '',
      )
    return (
      drawn &&
      !element.attributes.some((a) => a.type === 'SpreadAttribute') &&
      !has(found, 'aria-pressed', 'aria-selected', 'aria-checked', 'aria-current', 'aria-expanded')
    )
  })
  expect(silent.map(place).filter((at) => !EXCEPT.chosen.test(at))).toEqual([])
})

it('every tab list has a name and moves with the arrow keys', () => {
  const lists = elements.filter((found) => attribute(found, found.element, 'role') === 'tablist')
  const still = lists.filter(
    ({ source, element }) =>
      // its own attachment or key handler, or its tabs'
      !/\{@attach tabList\}|\bonkeydown\b/.test(source.slice(element.start, element.end)),
  )
  expect(still.map(place).filter((at) => !EXCEPT.tabs.test(at))).toEqual([])
  const nameless = lists.filter((found) => !has(found, 'aria-label', 'aria-labelledby'))
  expect(nameless.map(place)).toEqual([])
})

it('an error message is announced, or has an id for its field to name it by', () => {
  const live = (found: Found, element: Element) =>
    /^(?:alert|status)$/.test(attribute(found, element, 'role') ?? '') ||
    attribute(found, element, 'aria-live') !== undefined
  const silent = elements.filter(
    (found) =>
      ['p', 'div', 'span'].includes(found.element.name) &&
      /(?:^|[\s-])error(?:\s|$)/.test(attribute(found, found.element, 'class') ?? '') &&
      !has(found, 'id') &&
      ![found.element, ...found.parents].some((element) => live(found, element)),
  )
  expect(silent.map(place)).toEqual([])
})

it('every field, progress bar and dialog has a name; a placeholder is none', () => {
  const labelled = (found: Found) => {
    // `{id}` is written without its braces in the tree
    const bare = (value?: string) => value?.replace(/^\{(.*)\}$/, '$1')
    const id = bare(attribute(found, found.element, 'id'))
    return (
      !!id &&
      elements.some(
        (other) =>
          other.file === found.file &&
          other.element.name === 'label' &&
          bare(attribute(other, other.element, 'for')) === id,
      )
    )
  }
  const nameless = elements.filter(
    (found) =>
      ['input', 'textarea', 'select', 'progress', 'dialog'].includes(found.element.name) &&
      !has(found, 'aria-label', 'aria-labelledby', 'aria-hidden', 'hidden') &&
      // opened by a button that has the name
      !/^(?:file|hidden)$/.test(attribute(found, found.element, 'type') ?? '') &&
      !labelled(found) &&
      !found.parents.some((parent) => parent.name === 'label'),
  )
  expect(nameless.map(place).filter((at) => !EXCEPT.fields.test(at))).toEqual([])
})

it('a tooltip is not the only name of a field', () => {
  const nameless = elements.filter(
    (found) =>
      ['input', 'textarea'].includes(found.element.name) &&
      has(found, 'data-tip') &&
      !has(found, 'aria-label', 'aria-labelledby') &&
      !found.parents.some((parent) => parent.name === 'label'),
  )
  expect(nameless.map(place)).toEqual([])
})
