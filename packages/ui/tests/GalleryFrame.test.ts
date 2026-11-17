// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The gallery frame the template gallery, the image library and the SVG assets share
// (docs/spec/gallery-frame.md, The frame).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import GalleryFrame from '../src/svelte/GalleryFrame.svelte'

let host: ReturnType<typeof mount> | undefined
afterEach(async () => {
  if (host) await unmount(host)
  host = undefined
  document.body.replaceChildren()
})

const labels = {
  categories: 'Categories',
  all: 'All',
  search: 'Search pictures',
  clear: 'Clear',
  fold: (name: string, folded: boolean) => `${folded ? 'Show' : 'Hide'} ${name} categories`,
}
const categories = [
  { id: 'animals', label: 'Animals', count: 3 },
  {
    id: 'places',
    label: 'Places',
    count: 5,
    icon: '<svg data-icon="place"></svg>',
    children: [
      { id: 'cities', label: 'Cities', count: 2 },
      { id: 'beaches', label: 'Beaches', count: 3 },
    ],
  },
]

function open(props: Partial<Parameters<typeof GalleryFrame>[1]> = {}) {
  const onChoose = vi.fn()
  const onQuery = vi.fn()
  host = mount(GalleryFrame, {
    target: document.body,
    props: {
      categories,
      category: undefined,
      onChoose,
      query: '',
      onQuery,
      heading: 'Image library',
      labels,
      status: '8 pictures',
      allCount: 8,
      ...props,
    },
  })
  flushSync()
  return { onChoose, onQuery }
}
const rail = () => document.querySelector('aside nav')!
const entries = (root: Element, selector: string) =>
  [...root.querySelectorAll(selector)].map((el) => el.textContent!.replace(/\s+/g, ' ').trim())

it('the frame lists All and every category with its count', () => {
  open()
  expect(document.querySelector('aside')!.textContent).toContain('Categories')
  expect(entries(rail(), 'button:not(.fold)')).toEqual([
    'All 8',
    'Animals 3',
    'Places 5',
    'Cities 2',
    'Beaches 3',
  ])
  expect(document.querySelector('h1')!.textContent!.trim()).toBe('Image library')
  expect(document.querySelector('.gallery-status')!.textContent!.trim()).toBe('8 pictures')
  // the icon is decorative
  expect(rail().querySelector('[aria-hidden="true"] svg[data-icon="place"]')).not.toBeNull()
  // the phone chips list the same categories
  expect(entries(document.querySelector('[data-category-chips]')!, 'button')).toEqual([
    'All 8',
    'Animals 3',
    'Places 5',
    'Cities 2',
    'Beaches 3',
  ])
})

it('a category without an address is a button that chooses it', () => {
  const { onChoose } = open({ category: 'animals' })
  expect(rail().querySelector('a')).toBeNull()
  const buttons = [...rail().querySelectorAll<HTMLButtonElement>('button:not(.fold)')]
  expect(buttons[1]!.getAttribute('aria-current')).toBe('page')
  expect(buttons[0]!.getAttribute('aria-current')).toBeNull()
  buttons[2]!.click()
  expect(onChoose).toHaveBeenLastCalledWith('places')
  buttons[0]!.click()
  expect(onChoose).toHaveBeenLastCalledWith(undefined)
})

it('a category with an address is a link a plain click chooses in place', () => {
  const { onChoose } = open({ href: (id: string | undefined) => `#/gallery/${id ?? 'all'}` })
  const links = [...rail().querySelectorAll<HTMLAnchorElement>('a')]
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '#/gallery/all',
    '#/gallery/animals',
    '#/gallery/places',
    '#/gallery/cities',
    '#/gallery/beaches',
  ])
  const plain = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  links[1]!.dispatchEvent(plain)
  expect(plain.defaultPrevented).toBe(true)
  expect(onChoose).toHaveBeenCalledWith('animals')
  // a modified click is the browser's: a new tab or window
  onChoose.mockClear()
  const ctrl = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    button: 0,
    ctrlKey: true,
  })
  links[2]!.dispatchEvent(ctrl)
  expect(ctrl.defaultPrevented).toBe(false)
  expect(onChoose).not.toHaveBeenCalled()
  // the phone chips are links too
  const chips = document.querySelectorAll<HTMLAnchorElement>('[data-category-chips] a')
  expect(chips).toHaveLength(5)
  chips[3]!.click()
  expect(onChoose).toHaveBeenCalledWith('cities')
})

it("a parent's fold button hides and shows its children", () => {
  const { onChoose } = open()
  const fold = rail().querySelector<HTMLButtonElement>('button.fold')!
  expect(fold.getAttribute('aria-expanded')).toBe('true')
  expect(fold.getAttribute('aria-label')).toBe('Hide Places categories')
  fold.click()
  flushSync()
  expect(fold.getAttribute('aria-expanded')).toBe('false')
  expect(fold.getAttribute('aria-label')).toBe('Show Places categories')
  expect(entries(rail(), 'button:not(.fold)')).toEqual(['All 8', 'Animals 3', 'Places 5'])
  fold.click()
  flushSync()
  expect(entries(rail(), 'button:not(.fold)')).toHaveLength(5)
  // the fold button only folds
  expect(onChoose).not.toHaveBeenCalled()
})

it('the search box clears with its clear button', () => {
  const { onQuery } = open({ query: 'cat' })
  const input = document.querySelector<HTMLInputElement>('input')!
  expect(input.value).toBe('cat')
  expect(input.placeholder).toBe('Search pictures')
  input.value = 'cats'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  expect(onQuery).toHaveBeenLastCalledWith('cats')
  const clear = document.querySelector<HTMLButtonElement>('button[title="Clear"]')!
  clear.click()
  expect(onQuery).toHaveBeenLastCalledWith('')
})

it('the search box has no clear button while it is empty', () => {
  open()
  expect(document.querySelector('button[title="Clear"]')).toBeNull()
})

it('the host puts its attributes on the search input and the status line', () => {
  open({
    searchAttrs: { 'aria-label': 'Search pictures', 'data-pe-library-search': '' },
    statusAttrs: { 'data-testid': 'picture-count' },
  })
  const input = document.querySelector('input')!
  expect(input.getAttribute('aria-label')).toBe('Search pictures')
  expect(input.hasAttribute('data-pe-library-search')).toBe(true)
  expect(input.classList.contains('search-input')).toBe(true)
  const status = document.querySelector('[data-testid="picture-count"]')!
  expect(status.classList.contains('gallery-status')).toBe(true)
})

it('the compact frame shows the categories as chips', () => {
  open({ compact: true })
  expect(document.querySelector('aside')).toBeNull()
  const chips = document.querySelector('[data-category-chips]')!
  expect(chips.classList.contains('compact')).toBe(true)
  expect(entries(chips, 'button')).toEqual([
    'All 8',
    'Animals 3',
    'Places 5',
    'Cities 2',
    'Beaches 3',
  ])
})

it("the counts take the language's number format in the rail and the chips", () => {
  open({
    lang: 'en',
    allCount: 32019,
    categories: [{ id: 'nature', label: 'Nature', count: 3136 }],
  })
  const counts = (selector: string) =>
    [...document.querySelectorAll(`${selector} .category-count`)].map((el) => el.textContent)
  expect(counts('aside nav')).toEqual(['32,019', '3,136'])
  expect(counts('[data-category-chips]')).toEqual(['32,019', '3,136'])
  if (host) void unmount(host)
  document.body.replaceChildren()
  open({ lang: 'de', allCount: 32019, categories: [] })
  expect(counts('aside nav')).toEqual(['32.019'])
})
