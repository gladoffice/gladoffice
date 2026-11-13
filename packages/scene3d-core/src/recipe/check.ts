// SPDX-License-Identifier: Apache-2.0
/**
 * The static check of a recipe: its shape as JSON, names, expression syntax and nesting
 * depth, before any value is computed (docs/spec/scene3d.md, Parametric objects).
 */
import { checkNames, isReservedName, NAME_PATTERN, parseCached } from './expr'
import { RECIPE_LIMITS, SHAPES, type Recipe, type RecipeIssue } from './types'

const MAX_ISSUES = 50

const COMMON = ['position', 'rotation', 'scale', 'material', 'name']

/** The fields each shape needs and may have (besides the common ones and `segments`). */
const SHAPE_FIELDS: Record<string, { need: string[]; may?: string[] }> = {
  box: { need: ['size'] },
  sphere: { need: ['radius'] },
  cylinder: { need: ['radius', 'height'], may: ['radiusTop'] },
  cone: { need: ['radius', 'height'] },
  torus: { need: ['radius', 'tube'] },
  capsule: { need: ['radius', 'height'] },
  prism: { need: ['sides', 'radius', 'height'] },
  lathe: { need: ['points'] },
  extrude: { need: ['points', 'height'] },
}

const MATERIAL_FIELDS: Record<string, 'color' | 'unit' | 'positive' | 'boolean'> = {
  color: 'color',
  metalness: 'unit',
  roughness: 'unit',
  emissive: 'color',
  emissiveIntensity: 'positive',
  opacity: 'unit',
  doubleSided: 'boolean',
}

const COLOR = /^#[0-9a-fA-F]{6}$/

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** The keys that make a part what it is. */
export const PART_KINDS = ['shape', 'group', 'repeat', 'csg', 'if'] as const

export function partKind(part: Record<string, unknown>): (typeof PART_KINDS)[number] | undefined {
  const kinds = PART_KINDS.filter((k) => k in part)
  return kinds.length === 1 ? kinds[0] : undefined
}

class Checker {
  issues: RecipeIssue[] = []
  materials = new Set<string>()

  add(path: string, message: string): void {
    if (this.issues.length < MAX_ISSUES) this.issues.push({ path, message })
  }

  num(v: unknown, path: string, names: ReadonlySet<string>): void {
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) this.add(path, 'the value is not finite')
      return
    }
    if (typeof v !== 'string') {
      this.add(path, 'expected a number or an expression')
      return
    }
    try {
      const problem = checkNames(parseCached(v), names)
      if (problem) this.add(path, problem)
    } catch (e) {
      this.add(path, (e as Error).message)
    }
  }

  vec3(v: unknown, path: string, names: ReadonlySet<string>): void {
    if (!Array.isArray(v) || v.length !== 3) {
      this.add(path, 'expected [x, y, z]')
      return
    }
    v.forEach((x, i) => this.num(x, `${path}[${i}]`, names))
  }

  material(v: unknown, path: string): void {
    if (!isObject(v)) {
      this.add(path, 'expected a material object')
      return
    }
    for (const [k, x] of Object.entries(v)) {
      const kind = MATERIAL_FIELDS[k]
      const at = `${path}.${k}`
      if (!kind)
        this.add(at, `unknown material field; use ${Object.keys(MATERIAL_FIELDS).join(', ')}`)
      else if (kind === 'color' && (typeof x !== 'string' || !COLOR.test(x)))
        this.add(at, 'expected a colour "#rrggbb"')
      else if (kind === 'unit' && (!isFiniteNumber(x) || x < 0 || x > 1))
        this.add(at, 'expected a number from 0 to 1')
      else if (kind === 'positive' && (!isFiniteNumber(x) || x < 0))
        this.add(at, 'expected a number of 0 or more')
      else if (kind === 'boolean' && typeof x !== 'boolean') this.add(at, 'expected true or false')
    }
  }

  part(part: unknown, path: string, names: ReadonlySet<string>, depth: number): void {
    if (depth > RECIPE_LIMITS.depth) {
      this.add(path, `parts are nested more than ${RECIPE_LIMITS.depth} deep`)
      return
    }
    if (!isObject(part)) {
      this.add(path, 'expected a part object')
      return
    }
    const kind = partKind(part)
    if (!kind) {
      this.add(path, 'a part has exactly one of "shape", "group", "repeat", "csg" or "if"')
      return
    }
    let allowed: string[]
    if (part.position !== undefined) this.vec3(part.position, `${path}.position`, names)
    if (part.rotation !== undefined) this.vec3(part.rotation, `${path}.rotation`, names)
    if (part.scale !== undefined) {
      if (Array.isArray(part.scale)) this.vec3(part.scale, `${path}.scale`, names)
      else this.num(part.scale, `${path}.scale`, names)
    }
    if (part.material !== undefined) {
      if (typeof part.material === 'string') {
        if (!this.materials.has(part.material))
          this.add(`${path}.material`, `no material "${part.material}" in "materials"`)
      } else this.material(part.material, `${path}.material`)
    }
    if (part.name !== undefined && typeof part.name !== 'string')
      this.add(`${path}.name`, 'expected a string')

    const child = (p: unknown, at: string, n: ReadonlySet<string>) => this.part(p, at, n, depth + 1)
    if (part.spin !== undefined) {
      const spin = part.spin
      if (kind !== 'group' || depth !== 1)
        this.add(`${path}.spin`, 'only a group in the top-level parts can spin')
      else if (!isObject(spin)) this.add(`${path}.spin`, 'expected { axis, rpm }')
      else {
        if (!['x', 'y', 'z'].includes(spin.axis as string))
          this.add(`${path}.spin.axis`, 'expected "x", "y" or "z"')
        if (spin.rpm === undefined) this.add(`${path}.spin.rpm`, 'missing: turns a minute')
        else this.num(spin.rpm, `${path}.spin.rpm`, names)
        for (const k of Object.keys(spin))
          if (k !== 'axis' && k !== 'rpm') this.add(`${path}.spin.${k}`, `unknown field "${k}"`)
      }
    }

    if (kind === 'shape') {
      const shape = part.shape as string
      const fields = SHAPE_FIELDS[shape]
      if (!fields) {
        this.add(`${path}.shape`, `unknown shape "${String(shape)}"; use ${SHAPES.join(', ')}`)
        return
      }
      allowed = ['shape', 'segments', ...fields.need, ...(fields.may ?? [])]
      for (const f of fields.need)
        if (part[f] === undefined) this.add(path, `a ${shape} needs "${f}"`)
      for (const f of ['radius', 'radiusTop', 'height', 'tube', 'sides', 'segments'])
        if (part[f] !== undefined && allowed.includes(f)) this.num(part[f], `${path}.${f}`, names)
      if (part.size !== undefined) this.vec3(part.size, `${path}.size`, names)
      if (part.points !== undefined && allowed.includes('points')) {
        const pts = part.points
        const least = shape === 'lathe' ? 2 : 3
        if (!Array.isArray(pts) || pts.length < least || pts.length > 256)
          this.add(`${path}.points`, `expected ${least} to 256 [a, b] pairs`)
        else
          pts.forEach((pt, i) => {
            if (!Array.isArray(pt) || pt.length !== 2)
              this.add(`${path}.points[${i}]`, 'expected a pair')
            else pt.forEach((x, j) => this.num(x, `${path}.points[${i}][${j}]`, names))
          })
      }
    } else if (kind === 'group') {
      allowed = ['group']
      if (!Array.isArray(part.group)) this.add(`${path}.group`, 'expected an array of parts')
      else part.group.forEach((p, i) => child(p, `${path}.group[${i}]`, names))
    } else if (kind === 'repeat') {
      allowed = ['repeat', 'as', 'part']
      this.num(part.repeat, `${path}.repeat`, names)
      const as = part.as ?? 'i'
      if (typeof as !== 'string' || !NAME_PATTERN.test(as) || isReservedName(as))
        this.add(`${path}.as`, 'expected a name such as "i" that is not a function or "pi"')
      child(part.part, `${path}.part`, new Set([...names, String(as)]))
    } else if (kind === 'csg') {
      allowed = ['csg', 'parts']
      if (!['union', 'subtract', 'intersect'].includes(part.csg as string))
        this.add(`${path}.csg`, 'expected "union", "subtract" or "intersect"')
      if (!Array.isArray(part.parts) || part.parts.length < 2)
        this.add(`${path}.parts`, 'expected an array of at least two parts')
      else part.parts.forEach((p, i) => child(p, `${path}.parts[${i}]`, names))
    } else {
      allowed = ['if', 'part']
      this.num(part.if, `${path}.if`, names)
      child(part.part, `${path}.part`, names)
    }
    for (const k of Object.keys(part))
      if (!allowed.includes(k) && !COMMON.includes(k) && k !== 'spin')
        this.add(`${path}.${k}`, `unknown field "${k}"`)
  }
}

/** The static check: every problem it finds (up to 50), or an empty list. */
export function checkRecipe(recipe: unknown): RecipeIssue[] {
  const c = new Checker()
  if (!isObject(recipe)) return [{ path: '', message: 'a recipe is an object' }]
  if (typeof recipe.name !== 'string' || !recipe.name.trim()) c.add('name', 'expected a name')
  const names = new Set<string>()
  if (recipe.params !== undefined) {
    if (!Array.isArray(recipe.params)) c.add('params', 'expected an array')
    else {
      if (recipe.params.length > RECIPE_LIMITS.params)
        c.add('params', `at most ${RECIPE_LIMITS.params} parameters`)
      recipe.params.forEach((p: unknown, i: number) => {
        const at = `params[${i}]`
        if (!isObject(p)) return c.add(at, 'expected a parameter object')
        if (typeof p.id !== 'string' || !NAME_PATTERN.test(p.id) || isReservedName(p.id))
          c.add(`${at}.id`, 'expected a name (letters, digits, _) that is not a function or "pi"')
        else if (names.has(p.id)) c.add(`${at}.id`, `"${p.id}" is used twice`)
        else names.add(p.id)
        if (typeof p.label !== 'string') c.add(`${at}.label`, 'expected a string')
        for (const f of ['value', 'min', 'max'])
          if (!isFiniteNumber(p[f])) c.add(`${at}.${f}`, 'expected a number')
        if (isFiniteNumber(p.min) && isFiniteNumber(p.max) && isFiniteNumber(p.value)) {
          if (p.min > p.max) c.add(`${at}.min`, 'min is greater than max')
          else if (p.value < p.min || p.value > p.max)
            c.add(`${at}.value`, 'the value is outside min to max')
        }
        if (p.step !== undefined && (!isFiniteNumber(p.step) || p.step <= 0))
          c.add(`${at}.step`, 'expected a positive number')
        if (p.integer !== undefined && typeof p.integer !== 'boolean')
          c.add(`${at}.integer`, 'expected true or false')
        if (p.integer === true && isFiniteNumber(p.value) && !Number.isInteger(p.value))
          c.add(`${at}.value`, 'expected a whole number')
        for (const k of Object.keys(p))
          if (!['id', 'label', 'value', 'min', 'max', 'step', 'integer'].includes(k))
            c.add(`${at}.${k}`, `unknown field "${k}"`)
      })
    }
  }
  if (recipe.materials !== undefined) {
    if (!isObject(recipe.materials)) c.add('materials', 'expected an object of named materials')
    else
      for (const [k, m] of Object.entries(recipe.materials)) {
        c.materials.add(k)
        c.material(m, `materials.${k}`)
      }
  }
  if (!Array.isArray(recipe.parts) || recipe.parts.length === 0)
    c.add('parts', 'expected an array of at least one part')
  else recipe.parts.forEach((p, i) => c.part(p, `parts[${i}]`, names, 1))
  for (const k of Object.keys(recipe))
    if (!['name', 'params', 'materials', 'parts'].includes(k)) c.add(k, `unknown field "${k}"`)
  return c.issues
}

/** Whether a (checked) recipe has a `csg` part anywhere. */
export function hasCsg(recipe: Recipe): boolean {
  const walk = (p: unknown): boolean => {
    if (!isObject(p)) return false
    if ('csg' in p) return true
    if (Array.isArray(p.group)) return p.group.some(walk)
    return walk(p.part)
  }
  return recipe.parts.some(walk)
}
