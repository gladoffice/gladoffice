// SPDX-License-Identifier: Apache-2.0
/**
 * The Optimized SVG export's options (docs/spec/svg-editor.md, Optimized SVG): which SVGO
 * plugins run and its global settings, their defaults and the SVGO configuration they make.
 * Data only, no SVGO, Svelte or browser global: the Export dialog and the CLI share it.
 */

/** A plugin the dialog offers, in its group, with whether it runs by default. */
export interface OptimizePlugin {
  id: string
  group: OptimizeGroup
  /** on in SVGO's preset-default */
  preset: boolean
  /** on by default here (differs from `preset` only where the spec says why) */
  on: boolean
}

export const OPTIMIZE_GROUPS = [
  'document',
  'ids',
  'numbers',
  'colours',
  'styles',
  'structure',
  'attributes',
] as const
export type OptimizeGroup = (typeof OPTIMIZE_GROUPS)[number]

const plugin = (id: string, group: OptimizeGroup, preset: boolean, on = preset) => ({
  id,
  group,
  preset,
  on,
})

/** Every plugin offered, in the dialog's order (preset-default's order within a group). */
export const OPTIMIZE_PLUGINS: readonly OptimizePlugin[] = [
  plugin('removeDoctype', 'document', true),
  plugin('removeXMLProcInst', 'document', true),
  plugin('removeComments', 'document', true),
  plugin('removeMetadata', 'document', true),
  plugin('removeEditorsNSData', 'document', true),
  plugin('removeTitle', 'document', false),
  plugin('removeDesc', 'document', true),
  plugin('removeDimensions', 'document', false),
  plugin('removeViewBox', 'document', false),
  plugin('cleanupIds', 'ids', true),
  plugin('cleanupNumericValues', 'numbers', true),
  plugin('cleanupListOfValues', 'numbers', false),
  plugin('convertPathData', 'numbers', true),
  plugin('convertTransform', 'numbers', true),
  // a rect or circle whose geometry SMIL animates stops moving once it is a path
  plugin('convertShapeToPath', 'numbers', true, false),
  plugin('convertEllipseToCircle', 'numbers', true),
  plugin('mergePaths', 'numbers', true),
  plugin('convertColors', 'colours', true),
  plugin('convertOneStopGradients', 'colours', false),
  plugin('mergeStyles', 'styles', true),
  // it changed the look of an Inkscape stylesheet when every sample was drawn before and after
  plugin('inlineStyles', 'styles', true, false),
  plugin('minifyStyles', 'styles', true),
  plugin('convertStyleToAttrs', 'styles', false),
  // it merges a bone's wrapper group into its part: characters lose their pose
  plugin('collapseGroups', 'structure', true, false),
  plugin('moveElemsAttrsToGroup', 'structure', true),
  plugin('moveGroupAttrsToElems', 'structure', true),
  // it removes a shape that starts at opacity 0 and fades in by CSS or SMIL
  plugin('removeHiddenElems', 'structure', true, false),
  plugin('removeEmptyContainers', 'structure', true),
  plugin('removeUselessDefs', 'structure', true),
  plugin('removeEmptyText', 'structure', true),
  plugin('sortDefsChildren', 'structure', true),
  plugin('cleanupAttrs', 'attributes', true),
  plugin('removeDeprecatedAttrs', 'attributes', true),
  plugin('removeUnknownsAndDefaults', 'attributes', true),
  plugin('removeNonInheritableGroupAttrs', 'attributes', true),
  plugin('removeUselessStrokeAndFill', 'attributes', true),
  plugin('cleanupEnableBackground', 'attributes', true),
  plugin('removeEmptyAttrs', 'attributes', true),
  plugin('removeUnusedNS', 'attributes', true),
  plugin('sortAttrs', 'attributes', true),
  plugin('removeXlink', 'attributes', false),
]

export interface OptimizeOptions {
  /** decimals kept in numbers (SVGO `floatPrecision`, 0-8) */
  floatPrecision: number
  /** decimals kept in transforms and path matrices (`transformPrecision`, 0-8) */
  transformPrecision: number
  multipass: boolean
  pretty: boolean
  /** spaces per level when pretty (0-8) */
  indent: number
  plugins: Record<string, boolean>
}

export const DEFAULT_OPTIMIZE_OPTIONS: OptimizeOptions = {
  floatPrecision: 3,
  transformPrecision: 5,
  multipass: false,
  pretty: false,
  indent: 2,
  plugins: Object.fromEntries(OPTIMIZE_PLUGINS.map((each) => [each.id, each.on])),
}

const NUMBERS = ['floatPrecision', 'transformPrecision', 'indent'] as const
const FLAGS = ['multipass', 'pretty'] as const

/**
 * Options from a partial object (stored choices, the CLI's JSON): unknown names are listed in
 * `unknown` and left out, numbers outside 0-8 are clamped, missing ones take the defaults.
 */
export function readOptimizeOptions(value: unknown): {
  options: OptimizeOptions
  unknown: string[]
} {
  const options: OptimizeOptions = {
    ...DEFAULT_OPTIMIZE_OPTIONS,
    plugins: { ...DEFAULT_OPTIMIZE_OPTIONS.plugins },
  }
  const unknown: string[] = []
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { options, unknown }
  for (const [key, given] of Object.entries(value as Record<string, unknown>)) {
    if (
      (NUMBERS as readonly string[]).includes(key) &&
      typeof given === 'number' &&
      Number.isFinite(given)
    )
      options[key as (typeof NUMBERS)[number]] = Math.min(8, Math.max(0, Math.round(given)))
    else if ((FLAGS as readonly string[]).includes(key) && typeof given === 'boolean')
      options[key as (typeof FLAGS)[number]] = given
    else if (key === 'plugins' && given && typeof given === 'object' && !Array.isArray(given)) {
      for (const [id, on] of Object.entries(given as Record<string, unknown>)) {
        if (id in options.plugins && typeof on === 'boolean') options.plugins[id] = on
        else unknown.push(`plugins.${id}`)
      }
    } else unknown.push(key)
  }
  return { options, unknown }
}

/** A SMIL animation of `d` given by `to` or `by` only starts from the path as written. */
function animatesPathFromItsBase(svg: string): boolean {
  for (const match of svg.matchAll(/<animate\b[^>]*>/g)) {
    const tag = match[0]
    if (/\battributeName\s*=\s*["']d["']/.test(tag) && !/\bvalues\s*=/.test(tag)) return true
  }
  return false
}

/** The SVGO configuration of these options for `svg` (plain data: SVGO's `Config`). */
export function svgoConfig(options: OptimizeOptions, svg: string) {
  const skipPaths = animatesPathFromItsBase(svg)
  const presetIds = OPTIMIZE_PLUGINS.filter((each) => each.preset).map((each) => each.id)
  const overrides: Record<string, false | Record<string, unknown>> = {}
  for (const id of presetIds) if (!options.plugins[id]) overrides[id] = false
  if (skipPaths) overrides.convertPathData = false
  const precise = { transformPrecision: options.transformPrecision }
  if (overrides.convertPathData !== false) overrides.convertPathData = precise
  if (overrides.convertTransform !== false) overrides.convertTransform = precise
  const extra = OPTIMIZE_PLUGINS.filter((each) => !each.preset && options.plugins[each.id]).map(
    (each) => each.id,
  )
  return {
    multipass: options.multipass,
    floatPrecision: options.floatPrecision,
    js2svg: {
      pretty: options.pretty,
      indent: options.indent,
      eol: 'lf' as const,
      finalNewline: true,
    },
    plugins: [{ name: 'preset-default', params: { overrides } }, ...extra],
  }
}

/** where the dialog keeps the last choices (`@gladoffice/platform/local-pref`) */
export const OPTIMIZE_OPTIONS_KEY = 'gladoffice.svg.optimizeOptions'
