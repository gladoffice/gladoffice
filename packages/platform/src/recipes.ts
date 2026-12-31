// SPDX-License-Identifier: Apache-2.0
/**
 * Batch convert's recipes (docs/spec/conversions.md, 10.9): a saved list of steps as plain
 * data. The closed list of steps and their options, the strict check of a recipe from a file
 * or a link, its text and link, and what a file becomes; the page, the CLI and MCP share it.
 */
import { fromBase64, parseDataUrl, toBase64 } from './base64'
import { allTargetExtensions } from './conversions'

export const RECIPE_VERSION = 1
export const RECIPE_LIMITS = { bytes: 1_000_000, name: 100, steps: 20, logo: 300_000 }
/** what a recipe's file is called after its name */
export const RECIPE_SUFFIX = '.recipe.json'

export type RecipeValue = string | number | string[]
export type RecipeOptions = Record<string, RecipeValue>
export type StepName = keyof typeof RECIPE_STEPS
export interface RecipeStep {
  step: StepName
  options: RecipeOptions
}
export interface Recipe {
  version: typeof RECIPE_VERSION
  name: string
  steps: RecipeStep[]
}

export const WATERMARK_PLACES = [
  'top-left',
  'top',
  'top-right',
  'left',
  'center',
  'right',
  'bottom-left',
  'bottom',
  'bottom-right',
  'tile',
] as const

/** an option: what it may be, its start value, and `when` it applies (another option's value) */
export type OptionRule = { when?: readonly [option: string, value: string] } & (
  | { type: 'number'; min: number; max: number; start: number; unit?: string }
  | { type: 'choice'; values: readonly string[]; start: string }
  | { type: 'text'; max: number; start: string }
  | { type: 'color'; start: string }
  | { type: 'logo'; start: string }
  | { type: 'languages'; start: readonly string[] }
  | { type: 'target'; start: string }
)
type Rules = Record<string, OptionRule>

/** what a watermark shows */
const MARK = {
  mark: { type: 'choice', values: ['text', 'logo'], start: 'text' },
  text: { type: 'text', max: 200, start: '', when: ['mark', 'text'] },
  color: { type: 'color', start: '#808080', when: ['mark', 'text'] },
  logo: { type: 'logo', start: '', when: ['mark', 'logo'] },
} as const
const ANGLE = { type: 'number', min: -180, max: 180, unit: '°' } as const
const SIDE = { type: 'number', min: 1, max: 16384, unit: 'px', when: ['mode', 'fit'] } as const
const PERCENT = { type: 'number', min: 1, max: 100, unit: '%' } as const

type FileKind = 'pdf' | 'image' | 'office' | 'word' | 'any'

/** the steps in the order the page offers them, each with the kind of file it takes */
export const RECIPE_STEPS = {
  'pdf-ocr': { kind: 'pdf', options: { languages: { type: 'languages', start: ['eng'] } } },
  'pdf-compress': {
    kind: 'pdf',
    options: { quality: { type: 'choice', values: ['high', 'medium', 'low'], start: 'medium' } },
  },
  'pdf-watermark': {
    kind: 'pdf',
    options: {
      ...MARK,
      size: { type: 'number', min: 4, max: 144, start: 48, unit: 'pt', when: ['mark', 'text'] },
      scale: { ...PERCENT, start: 30, when: ['mark', 'logo'] },
      position: { type: 'choice', values: WATERMARK_PLACES, start: 'center' },
      angle: { ...ANGLE, start: 45 },
      opacity: { ...PERCENT, start: 25 },
    },
  },
  'pdf-clean': { kind: 'pdf', options: {} },
  'image-resize': {
    kind: 'image',
    options: {
      mode: { type: 'choice', values: ['percent', 'fit'], start: 'percent' },
      percent: { ...PERCENT, max: 400, start: 50, when: ['mode', 'percent'] },
      width: { ...SIDE, start: 1920 },
      height: { ...SIDE, start: 1080 },
    },
  },
  'image-watermark': {
    kind: 'image',
    options: {
      ...MARK,
      position: { type: 'choice', values: WATERMARK_PLACES, start: 'bottom-right' },
      size: { ...PERCENT, start: 30 },
      angle: { ...ANGLE, start: 0 },
      opacity: { ...PERCENT, start: 50 },
    },
  },
  'image-compress': { kind: 'image', options: { quality: { ...PERCENT, start: 80 } } },
  'image-clean': { kind: 'image', options: {} },
  'office-clean': { kind: 'office', options: {} },
  'office-replace': {
    kind: 'office',
    options: {
      find: { type: 'text', max: 200, start: '' },
      replace: { type: 'text', max: 200, start: '' },
      case: { type: 'choice', values: ['match', 'ignore'], start: 'match' },
    },
  },
  'office-compress': {
    kind: 'office',
    options: {
      size: { type: 'number', min: 1, max: 16384, start: 1920, unit: 'px' },
      quality: { ...PERCENT, start: 80 },
    },
  },
  'word-watermark': {
    kind: 'word',
    options: {
      ...MARK,
      layout: {
        type: 'choice',
        values: ['diagonal', 'horizontal'],
        start: 'diagonal',
        when: ['mark', 'text'],
      },
      opacity: { ...PERCENT, start: 50, when: ['mark', 'text'] },
    },
  },
  export: { kind: 'any', options: { to: { type: 'target', start: 'pdf' } } },
} as const satisfies Record<string, { kind: FileKind; options: Rules }>

export const STEP_NAMES = Object.keys(RECIPE_STEPS) as StepName[]
export const optionRules = (step: StepName): Rules => RECIPE_STEPS[step].options

/** why a recipe is refused; the page words the first three itself, `invalid` names the fault */
export class RecipeError extends Error {
  readonly code: 'damaged' | 'too-large' | 'newer' | 'invalid'
  constructor(code: RecipeError['code'], message: string) {
    super(message)
    this.code = code
  }
}
const invalid = (message: string) => new RecipeError('invalid', message)

type Raw = Record<string, unknown>
const isRecord = (value: unknown): value is Raw =>
  !!value && typeof value === 'object' && !Array.isArray(value)

function onlyFields(raw: Raw, allowed: readonly string[], where: string): void {
  const extra = Object.keys(raw).find((key) => !allowed.includes(key))
  if (extra !== undefined)
    throw invalid(
      `${where}: unknown field "${extra.slice(0, 40)}"; it takes ${allowed.join(', ') || 'none'}`,
    )
}

/** whether a data URL is a PNG, JPEG or WebP of the size a recipe holds */
export function isLogo(value: string): boolean {
  const { type, base64, data } = parseDataUrl(value) ?? { type: '', base64: false, data: '' }
  if (!base64 || !/^image\/(?:png|jpeg|webp)$/.test(type)) return false
  return /^[A-Za-z0-9+/]+={0,2}$/.test(data) && data.length * 0.75 <= RECIPE_LIMITS.logo
}

/** what is wrong with an option's value, or undefined */
function fault(rule: OptionRule, value: unknown): string | undefined {
  const unless = (fits: boolean, words: string) => (fits ? undefined : words)
  const text = typeof value === 'string' ? value : undefined
  switch (rule.type) {
    case 'number': {
      const fits = Number.isInteger(value) && Number(value) >= rule.min && Number(value) <= rule.max
      return unless(fits, `a whole number from ${rule.min} to ${rule.max}`)
    }
    case 'choice':
      return unless(rule.values.includes(text!), `one of ${rule.values.join(', ')}`)
    case 'text':
      return unless(
        text !== undefined && text.length <= rule.max,
        `a text of at most ${rule.max} characters`,
      )
    case 'color':
      return unless(/^#[0-9a-f]{6}$/i.test(text ?? ''), 'a color such as #808080')
    case 'logo':
      return unless(
        text === '' || isLogo(text ?? ''),
        `a PNG, JPEG or WebP data URL of at most ${RECIPE_LIMITS.logo / 1000} KB`,
      )
    case 'languages':
      return unless(
        Array.isArray(value) &&
          value.length >= 1 &&
          value.length <= 3 &&
          value.every((code) => typeof code === 'string' && /^[a-z]{3}(?:_[a-z]{3})?$/.test(code)),
        'one to three language codes such as eng',
      )
    case 'target':
      return unless(
        allTargetExtensions().includes(text!),
        'a format Batch convert writes, such as pdf',
      )
  }
}

/** a step with every option that applies, those left out at their start values */
export function completeStep(step: StepName, given: Raw = {}, where: string = step): RecipeStep {
  const rules = optionRules(step)
  onlyFields(given, Object.keys(rules), where)
  const options: RecipeOptions = {}
  // `when` names an option listed before, so its value is known here
  for (const [name, rule] of Object.entries(rules)) {
    const value = given[name] === undefined ? rule.start : given[name]
    const wrong = fault(rule, value)
    if (wrong) throw invalid(`${where}: ${name} must be ${wrong}`)
    if (rule.when && options[rule.when[0]] !== rule.when[1]) continue
    options[name] = value as RecipeValue
  }
  return { step, options }
}

/** the kind of file a recipe takes: its steps' one kind, or any for an export alone */
export function recipeKind(steps: readonly Pick<RecipeStep, 'step'>[]): FileKind {
  const kinds = steps.map(({ step }) => RECIPE_STEPS[step].kind)
  // one step for Word files makes the recipe one for them
  if (kinds.every((kind) => stepFits('word', kind)) && kinds.includes('word')) return 'word'
  return kinds.find((kind) => kind !== 'any') ?? 'any'
}
/** whether a step for `step` files can stand in a recipe for `recipe` files */
export const stepFits = (recipe: FileKind, step: FileKind): boolean =>
  recipe === step ||
  [recipe, step].includes('any') ||
  [recipe, step].every((kind) => kind === 'office' || kind === 'word')

/** a recipe from outside data, checked whole; throws a `RecipeError` that says what is wrong */
export function checkRecipe(raw: unknown): Recipe {
  if (!isRecord(raw) || !('version' in raw) || !('steps' in raw))
    throw new RecipeError('damaged', 'this is not a GladOffice recipe')
  const { version, name, steps } = raw
  if (typeof version === 'number' && version > RECIPE_VERSION)
    throw new RecipeError('newer', `this recipe was made with a newer GladOffice (${version})`)
  if (version !== RECIPE_VERSION) throw invalid(`version must be ${RECIPE_VERSION}`)
  onlyFields(raw, ['version', 'name', 'steps'], 'recipe')
  if (typeof name !== 'string' || !name.trim() || name.length > RECIPE_LIMITS.name)
    throw invalid(`name must be a text of 1 to ${RECIPE_LIMITS.name} characters`)
  if (!Array.isArray(steps) || !steps.length || steps.length > RECIPE_LIMITS.steps)
    throw invalid(`steps must be a list of 1 to ${RECIPE_LIMITS.steps} steps`)
  const checked = steps.map((entry: unknown, index) => {
    const where = `step ${index + 1}`
    if (!isRecord(entry)) throw invalid(`${where} must be { step, options }`)
    onlyFields(entry, ['step', 'options'], where)
    const step = entry.step as StepName
    if (!STEP_NAMES.includes(step))
      throw invalid(`${where}: unknown step; the steps are ${STEP_NAMES.join(', ')}`)
    const options = entry.options ?? {}
    if (!isRecord(options)) throw invalid(`${where}: options must be an object`)
    if (step === 'export' && index < steps.length - 1)
      throw invalid(`${where}: export must be the last step`)
    return completeStep(step, options, `${where} (${step})`)
  })
  const kind = recipeKind(checked)
  const other = checked.findIndex(({ step }) => !stepFits(kind, RECIPE_STEPS[step].kind))
  if (other >= 0)
    throw invalid(
      `step ${other + 1}: PDF steps, picture steps and Office steps cannot be in one recipe`,
    )
  return { version: RECIPE_VERSION, name: name.trim(), steps: checked }
}

/** a recipe's file, read; its size is checked before anything is parsed */
export function readRecipe(text: string): Recipe {
  if (text.length > RECIPE_LIMITS.bytes)
    throw new RecipeError('too-large', 'this recipe is larger than 1 MB')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    throw new RecipeError('damaged', 'this is not a GladOffice recipe')
  }
  return checkRecipe(raw)
}

export const recipeText = (recipe: Recipe): string => `${JSON.stringify(recipe, null, 2)}\n`

/** the value of a link's `recipe`: base64url, without the logos */
export function recipeToLink(recipe: Recipe): string {
  const steps = recipe.steps.map(({ step, options: { logo: _logo, ...options } }) => ({
    step,
    options,
  }))
  const bytes = new TextEncoder().encode(JSON.stringify({ ...recipe, steps }))
  return toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

export function recipeFromLink(value: string): Recipe {
  let text: string
  try {
    const base64 = value.replaceAll('-', '+').replaceAll('_', '/')
    text = new TextDecoder('utf-8', { fatal: true }).decode(
      fromBase64(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')),
    )
  } catch {
    throw new RecipeError('damaged', 'this is not a GladOffice recipe')
  }
  return readRecipe(text)
}

/** the first step (from 0) with no text or logo yet; -1 when the recipe can run */
export const incompleteStep = (steps: readonly RecipeStep[]): number =>
  steps.findIndex(
    ({ options }) =>
      options.find === '' ||
      ['text', 'logo'].some((name) => name in options && !String(options[name]).trim()),
  )

/** the files of each kind, by name; Office's as ooxml-repair's `officeKind` takes them */
const FILES: Record<Exclude<FileKind, 'any'>, RegExp> = {
  pdf: /\.pdf$/i,
  image:
    /\.(?:png|jpe?g|webp|gif|avif|tiff?|psd|gladimage|bmp|ico|tga|heic|heif|jxl|dng|cr[23]|nef|arw|orf|rw2|raf)$/i,
  office: /\.(?:do[ct][xm]|xl[st][xm]|p[op][ts][xm])$/i,
  word: /\.do[ct][xm]$/i,
}
/** the picture formats a recipe writes itself, layers and metadata included where they have them */
const WRITTEN = 'png jpg jpeg webp avif tif tiff gif bmp tga psd gladimage'.split(' ')
const HAS_QUALITY = 'jpg jpeg webp avif'.split(' ')

/** what a recipe makes of a file */
export type RecipeTarget =
  /** `ext` is what its steps write; `convertTo`, the format its converter then makes of that */
  { ext: string; convertTo?: string } | { problem: 'kind' | 'no-quality' }

export function recipeTarget(steps: readonly RecipeStep[], name: string): RecipeTarget {
  const kind = recipeKind(steps)
  const last = steps.at(-1)
  const to = last?.step === 'export' ? (last.options.to as string) : undefined
  const own = /\.([^./\\]+)$/.exec(name)?.[1]?.toLowerCase() ?? ''
  if (kind === 'any') return { ext: own, ...(to ? { convertTo: to } : {}) }
  if (!FILES[kind].test(name)) return { problem: 'kind' }
  // a picture alone is written in another format by its own writer
  if (kind !== 'image') return { ext: own, ...(to && to !== own ? { convertTo: to } : {}) }
  const compress = steps.some(({ step }) => step === 'image-compress')
  if (to && !WRITTEN.includes(to)) return { ext: compress ? 'jpg' : 'png', convertTo: to }
  const ext = to ?? (WRITTEN.includes(own) ? own : 'png')
  return compress && !HAS_QUALITY.includes(ext) ? { problem: 'no-quality' } : { ext }
}

/** the last value of a step's option in a recipe, as the picture writers ask for the quality */
export const stepOption = (
  steps: readonly RecipeStep[],
  step: StepName,
  option: string,
): RecipeValue | undefined => steps.filter((entry) => entry.step === step).at(-1)?.options[option]
