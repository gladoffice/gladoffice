// SPDX-License-Identifier: Apache-2.0
// Batch convert's recipes as data (docs/spec/conversions.md, 10.9).
import { describe, expect, it } from 'vitest'
import {
  checkRecipe,
  completeStep,
  incompleteStep,
  readRecipe,
  RecipeError,
  recipeFromLink,
  recipeTarget,
  recipeText,
  recipeToLink,
  RECIPE_LIMITS,
  STEP_NAMES,
  type Recipe,
} from '../src/recipes'

const LOGO = 'data:image/png;base64,iVBORw0KGgo='
const recipe = (...steps: unknown[]) => checkRecipe({ version: 1, name: 'Für Web 网页', steps })
const web = () =>
  recipe(
    { step: 'image-resize', options: { mode: 'fit', width: 800, height: 600 } },
    { step: 'image-watermark', options: { mark: 'text', text: '© 陈 +/?', position: 'tile' } },
    { step: 'export', options: { to: 'webp' } },
  )
/** the code and words a refused recipe gives */
function refusal(read: () => Recipe): [string, string] {
  try {
    read()
  } catch (error) {
    if (error instanceof RecipeError) return [error.code, error.message]
    throw error
  }
  throw new Error('not refused')
}
const steps = (...list: unknown[]) => refusal(() => recipe(...list))

describe('batch recipes', () => {
  it('a recipe comes back from its file and from its link', () => {
    expect(readRecipe(recipeText(web()))).toEqual(web())
    const link = recipeToLink(web())
    expect(link).toMatch(/^[\w-]+$/)
    expect(recipeFromLink(link)).toEqual(web())
  })

  it('every step has start values that pass its own check', () => {
    for (const step of STEP_NAMES) {
      const made = completeStep(step)
      expect(completeStep(step, made.options)).toEqual(made)
    }
  })

  it('a link leaves the logo out', () => {
    const logo = recipe({ step: 'pdf-watermark', options: { mark: 'logo', logo: LOGO } })
    expect(incompleteStep(logo.steps)).toBe(-1)
    const read = recipeFromLink(recipeToLink(logo))
    expect(read.steps[0]!.options).toMatchObject({ mark: 'logo', logo: '' })
    expect(incompleteStep(read.steps)).toBe(0)
    expect(readRecipe(recipeText(logo))).toEqual(logo)
  })

  it('a damaged, oversized or newer recipe is refused with what is wrong', () => {
    expect(refusal(() => readRecipe('{"version":1'))[0]).toBe('damaged')
    expect(refusal(() => readRecipe('[]'))[0]).toBe('damaged')
    expect(refusal(() => recipeFromLink('%%%'))[0]).toBe('damaged')
    expect(refusal(() => readRecipe(' '.repeat(RECIPE_LIMITS.bytes + 1)))[0]).toBe('too-large')
    expect(refusal(() => readRecipe('{"version":2,"name":"x","steps":[],"new":1}'))).toEqual([
      'newer',
      'this recipe was made with a newer GladOffice (2)',
    ])
    expect(refusal(() => readRecipe('{"version":"1","name":"x","steps":[]}'))[0]).toBe('invalid')
  })

  it('unknown steps, options and values are refused', () => {
    expect(steps()[1]).toBe('steps must be a list of 1 to 20 steps')
    expect(steps({ step: 'run-script' })[1]).toContain('step 1: unknown step')
    expect(steps({ step: 'constructor' })[1]).toContain('unknown step')
    expect(steps({ step: 'pdf-clean', options: { all: true } })[1]).toContain('unknown field "all"')
    expect(steps({ step: 'pdf-compress', options: { quality: 'max' } })[1]).toBe(
      'step 1 (pdf-compress): quality must be one of high, medium, low',
    )
    expect(steps({ step: 'image-resize', options: { percent: 1e9 } })[1]).toContain('1 to 400')
    expect(steps({ step: 'image-compress', options: { quality: '80' } })[1]).toContain('whole')
    for (const logo of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4='])
      expect(steps({ step: 'image-watermark', options: { mark: 'logo', logo } })[1]).toContain(
        'data URL',
      )
    expect(steps({ step: 'export', options: { to: 'exe' } })[1]).toContain('to must be a format')
    expect(steps({ step: 'export' }, { step: 'pdf-clean' })[1]).toContain('last step')
    expect(steps({ step: 'pdf-clean' }, { step: 'image-clean' })[1]).toContain('one recipe')
  })

  it('an option its mode does not use is dropped', () => {
    const made = completeStep('image-resize', { mode: 'percent', percent: 20, width: 9 })
    expect(made.options).toEqual({ mode: 'percent', percent: 20 })
    const word = [completeStep('office-clean'), completeStep('word-watermark', { text: 'DRAFT' })]
    expect(recipeTarget(word, 'A.DOCM')).toEqual({ ext: 'docm' })
    expect(recipeTarget(word, 'a.xlsx')).toEqual({ problem: 'kind' })
    const office = [word[0]!, completeStep('export', { to: 'pdf' })]
    expect(recipeTarget(office, 'a.ppsx')).toEqual({ ext: 'ppsx', convertTo: 'pdf' })
    expect(recipeTarget(office, 'a.doc')).toEqual({ problem: 'kind' })
    expect(incompleteStep([completeStep('office-replace')])).toBe(0)
    expect(incompleteStep([completeStep('office-replace', { find: ' ' })])).toBe(-1)
    expect(completeStep('pdf-watermark', { text: 'DRAFT' }).options).toEqual({
      mark: 'text',
      text: 'DRAFT',
      color: '#808080',
      size: 48,
      position: 'center',
      angle: 45,
      opacity: 25,
    })
  })

  it('a recipe says what each file becomes', () => {
    const { steps: pictures } = web()
    expect(recipeTarget(pictures, 'a.PNG')).toEqual({ ext: 'webp' })
    expect(recipeTarget(pictures, 'a.pdf')).toEqual({ problem: 'kind' })
    const compress = recipe({ step: 'image-compress' }).steps
    expect(recipeTarget(compress, 'a.jpeg')).toEqual({ ext: 'jpeg' })
    expect(recipeTarget(compress, 'a.png')).toEqual({ problem: 'no-quality' })
    const clean = recipe({ step: 'image-clean' }).steps
    expect(recipeTarget(clean, 'a.heic')).toEqual({ ext: 'png' })
    expect(recipeTarget(clean, 'a.gladimage')).toEqual({ ext: 'gladimage' })
    const toPdf = { step: 'export', options: { to: 'pdf' } }
    expect(recipeTarget(recipe({ step: 'image-compress' }, toPdf).steps, 'a.png')).toEqual({
      ext: 'jpg',
      convertTo: 'pdf',
    })
    const pdf = recipe({ step: 'pdf-ocr' }, { step: 'export', options: { to: 'docx' } }).steps
    expect(recipeTarget(pdf, 'scan.pdf')).toEqual({ ext: 'pdf', convertTo: 'docx' })
    expect(recipeTarget(recipe({ step: 'pdf-ocr' }, toPdf).steps, 'scan.pdf')).toEqual({
      ext: 'pdf',
    })
    expect(recipeTarget(recipe(toPdf).steps, 'a.docx')).toEqual({ ext: 'docx', convertTo: 'pdf' })
  })
})
