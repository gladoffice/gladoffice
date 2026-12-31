// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// "Use a recipe" on the Batch convert page (docs/spec/conversions.md, 10.9).
import { fireEvent } from '@testing-library/dom'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OfficeFile } from '@gladoffice/platform'
import {
  completeStep,
  readRecipe,
  recipeFromLink,
  recipeToLink,
  RECIPE_VERSION,
  type RecipeStep,
} from '@gladoffice/platform/recipes'

const copyText = vi.hoisted(() => vi.fn(async (_text: string) => true))
vi.mock('@gladoffice/platform/error-report', async (original) => ({
  ...(await original<typeof import('@gladoffice/platform/error-report')>()),
  copyText,
}))
import RecipePart from '../../src/convert/RecipePart.svelte'

const KEY = 'gladoffice.convert.recipes'
let component: ReturnType<typeof mount> | undefined
let ready: readonly RecipeStep[] | undefined
const exportFile = vi.fn(async (_file: OfficeFile) => true)
beforeEach(() => {
  localStorage.clear()
  ready = undefined
  vi.clearAllMocks()
})
afterEach(async () => {
  if (component) await unmount(component)
  component = undefined
  document.body.replaceChildren()
})

function show(link?: string): HTMLElement {
  const target = document.createElement('div')
  document.body.append(target)
  component = mount(RecipePart, {
    target,
    props: { link, onchange: (steps) => (ready = steps), exportFile },
  })
  flushSync()
  return target
}
const at = (target: HTMLElement, selector: string) => target.querySelector<HTMLElement>(selector)!
const click = (element: HTMLElement) => {
  fireEvent.click(element)
  flushSync()
}
function pick(trigger: HTMLElement, value: string): void {
  click(trigger)
  click(trigger.closest('.menu-select')!.querySelector(`[role="option"][data-value="${value}"]`)!)
}
const add = (target: HTMLElement, step: string) => pick(at(target, '[data-recipe-add]'), step)
const listed = (target: HTMLElement) =>
  [...target.querySelectorAll<HTMLElement>('[data-recipe-step]')].map((li) => li.dataset.recipeStep)
const message = (target: HTMLElement) => at(target, '[data-recipe-message]').textContent
function type(field: HTMLElement, value: string): void {
  fireEvent.input(field, { target: { value } })
  fireEvent.change(field, { target: { value } })
  flushSync()
}

it('steps are added, moved and removed, and an export stays last', () => {
  const target = show()
  add(target, 'image-resize')
  add(target, 'export')
  add(target, 'image-clean')
  expect(listed(target)).toEqual(['image-resize', 'image-clean', 'export'])
  expect(ready).toHaveLength(3)
  pick(at(target, '[data-recipe-option="to"] button'), 'webp')
  const format = at(target, '[data-recipe-option="to"]').textContent
  expect(format).toContain('WebP')
  expect(format).not.toContain('Animated')
  // a picture recipe offers no PDF step
  click(at(target, '[data-recipe-add]'))
  const offered = [...target.querySelectorAll<HTMLElement>('[role="option"]')].map(
    (row) => row.dataset.value,
  )
  expect(offered).toContain('image-watermark')
  expect(offered.some((value) => value?.startsWith('pdf-'))).toBe(false)
  click(at(target, '[data-recipe-add]'))

  const button = (step: string, name: string) =>
    at(target, `[data-recipe-step="${step}"] [data-recipe-${name}]`) as HTMLButtonElement
  expect(button('image-resize', 'up').disabled).toBe(true)
  expect(button('image-clean', 'down').disabled).toBe(true)
  expect(button('export', 'up').disabled).toBe(true)
  click(button('image-clean', 'up'))
  expect(listed(target)).toEqual(['image-clean', 'image-resize', 'export'])
  click(button('image-resize', 'remove'))
  expect(listed(target)).toEqual(['image-clean', 'export'])
})

it('a step for Word files goes with the Office steps, and their formats are offered', () => {
  const target = show()
  add(target, 'office-replace')
  expect(ready).toBeUndefined()
  type(at(target, '[data-recipe-option="find"] input'), 'Acme')
  expect(ready).toMatchObject([{ options: { find: 'Acme', replace: '', case: 'match' } }])
  add(target, 'export')
  const formats = () => {
    click(at(target, '[data-recipe-option="to"] button'))
    const rows = [
      ...target.querySelectorAll<HTMLElement>('[data-recipe-option="to"] [role=option]'),
    ]
    click(at(target, '[data-recipe-option="to"] button'))
    return rows.map((row) => row.dataset.value)
  }
  expect(formats()).toEqual(expect.arrayContaining(['pdf', 'csv']))
  add(target, 'word-watermark')
  expect(listed(target)).toEqual(['office-replace', 'word-watermark', 'export'])
  expect(formats()).not.toContain('csv')
})

it('a watermark without its text does not run, and says so', () => {
  const target = show()
  add(target, 'pdf-watermark')
  expect(ready).toBeUndefined()
  expect(target.querySelector('[data-recipe-missing]')).not.toBeNull()
  type(at(target, '[data-recipe-option="text"] input'), 'DRAFT')
  expect(target.querySelector('[data-recipe-missing]')).toBeNull()
  expect(ready).toMatchObject([{ step: 'pdf-watermark', options: { text: 'DRAFT' } }])
})

it('a recipe is saved in this browser, chosen again and deleted', async () => {
  let target = show()
  add(target, 'pdf-compress')
  type(at(target, '[data-recipe-name]'), 'Small')
  click(at(target, '[data-recipe-act="save"]'))
  expect(JSON.parse(localStorage.getItem(KEY)!)).toMatchObject([{ name: 'Small' }])

  await unmount(component!)
  target = show()
  expect(ready).toBeUndefined()
  pick(at(target, '[data-recipe-picked]'), 'Small')
  expect(listed(target)).toEqual(['pdf-compress'])
  click(at(target, '[data-recipe-act="delete"]'))
  expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual([])
  expect(listed(target)).toEqual(['pdf-compress'])
})

it('a file and a link hold the recipe, a link without its logo', async () => {
  const target = show()
  add(target, 'image-clean')
  type(at(target, '[data-recipe-name]'), 'Müller & Co')
  click(at(target, '[data-recipe-act="saveFile"]'))
  const file = exportFile.mock.calls[0]![0]
  expect(file.name).toBe('Müller & Co.recipe.json')
  expect(readRecipe(new TextDecoder().decode(file.bytes)).steps).toEqual(ready)

  click(at(target, '[data-recipe-act="copyLink"]'))
  await vi.waitFor(() => expect(copyText).toHaveBeenCalled())
  const url = new URL(copyText.mock.calls[0]![0])
  expect(url.search).toBe('')
  expect(recipeFromLink(url.hash.split('recipe=')[1]!).name).toBe('Müller & Co')
})

it("a link's recipe is shown as from outside, and a damaged one is refused", async () => {
  const steps = [completeStep('pdf-compress')]
  let target = show(recipeToLink({ version: RECIPE_VERSION, name: 'Theirs', steps }))
  expect(listed(target)).toEqual(['pdf-compress'])
  expect(target.querySelector('[data-recipe-outside]')).not.toBeNull()
  expect(localStorage.getItem(KEY)).toBeNull()
  await unmount(component!)
  target = show('%%%')
  expect(listed(target)).toEqual([])
  expect(message(target)).toBeTruthy()
})
