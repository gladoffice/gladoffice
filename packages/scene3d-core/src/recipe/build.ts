// SPDX-License-Identifier: Apache-2.0
/**
 * Building a recipe into three.js meshes (docs/spec/scene3d.md, Parametric objects).
 * Parts are resolved into geometries in recipe space; parts that share a material are
 * merged into one mesh. CSG is loaded only when a recipe has a `csg` part.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CapsuleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  ExtrudeGeometry,
  FrontSide,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three'
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { checkRecipe, hasCsg, partKind } from './check'
import { evaluate, ExpressionError } from './expr'
import {
  RECIPE_LIMITS,
  RecipeError,
  type CsgOperation,
  type GroupPart,
  type Num,
  type Recipe,
  type RecipeIssue,
  type RecipeMaterial,
  type RecipePart,
  type ShapePart,
} from './types'

/** What the CSG module provides (./csg, loaded on use). */
type CsgApply = (op: CsgOperation, geometries: BufferGeometry[]) => BufferGeometry

type Scope = Record<string, number>

interface Item {
  geometry: BufferGeometry
  material: string
}

/** a spinning top-level group, built apart in its own frame (scene3d.md, Spinning groups) */
interface Spun {
  name: string
  /** the group's own transform: its pivot, rest rotation and scale */
  matrix: Matrix4
  axis: 'x' | 'y' | 'z'
  rpm: number
  byMaterial: Map<string, BufferGeometry[]>
}

/** What a spinning group's object carries in `userData.gdSpin`. */
export interface SpinData {
  axis: 'x' | 'y' | 'z'
  rpm: number
  /** the rest rotation, a quaternion `[x, y, z, w]` */
  rest: [number, number, number, number]
}

const add = (byMaterial: Map<string, BufferGeometry[]>, items: Item[]) => {
  for (const item of items) {
    const list = byMaterial.get(item.material) ?? []
    list.push(item.geometry)
    byMaterial.set(item.material, list)
  }
}

const DEFAULT_MATERIAL: RecipeMaterial = { color: '#c9c4bc', roughness: 0.6 }
const DEG = Math.PI / 180

class Stop extends Error {}

/** The parameter values a recipe starts with, by id. */
export function recipeParamDefaults(recipe: Recipe): Record<string, number> {
  const out: Record<string, number> = {}
  for (const p of recipe.params ?? []) out[p.id] = p.value
  return out
}

function scopeFor(recipe: Recipe, values: Record<string, number> | undefined): Scope {
  const scope: Scope = Object.create(null) as Scope
  for (const p of recipe.params ?? []) {
    let v = values && Object.hasOwn(values, p.id) ? values[p.id]! : p.value
    if (typeof v !== 'number' || !Number.isFinite(v))
      throw new RecipeError([
        { path: `values.${p.id}`, message: 'the value is not a finite number' },
      ])
    v = Math.min(Math.max(v, p.min), p.max)
    if (p.integer) v = Math.round(v)
    scope[p.id] = v
  }
  return scope
}

function triangles(g: BufferGeometry): number {
  return (g.index ? g.index.count : g.getAttribute('position').count) / 3
}

/** Non-indexed, with exactly position, normal and uv, so that every part merges. */
function normalize(g: BufferGeometry): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g
  if (flat !== g) g.dispose()
  for (const name of Object.keys(flat.attributes))
    if (name !== 'position' && name !== 'normal' && name !== 'uv') flat.deleteAttribute(name)
  if (!flat.getAttribute('normal')) flat.computeVertexNormals()
  if (!flat.getAttribute('uv'))
    flat.setAttribute(
      'uv',
      new BufferAttribute(new Float32Array(flat.getAttribute('position').count * 2), 2),
    )
  flat.clearGroups()
  return flat
}

/** Reverses the triangles of a non-indexed geometry (after a mirroring transform). */
function flipWinding(g: BufferGeometry): void {
  for (const name of ['position', 'normal', 'uv']) {
    const a = g.getAttribute(name) as BufferAttribute
    const n = a.itemSize
    const arr = a.array
    for (let t = 0; t < a.count; t += 3)
      for (let k = 0; k < n; k++) {
        const i1 = (t + 1) * n + k
        const i2 = (t + 2) * n + k
        const tmp = arr[i1]!
        arr[i1] = arr[i2]!
        arr[i2] = tmp
      }
    a.needsUpdate = true
  }
}

function merge(items: Item[]): BufferGeometry {
  if (items.length === 1) return items[0]!.geometry
  const merged = mergeGeometries(items.map((i) => i.geometry))
  if (!merged) throw new Error('could not merge the parts')
  for (const i of items) i.geometry.dispose()
  return merged
}

class Builder {
  parts = 0
  triangles = 0
  inline = new Map<string, string>()
  materials = new Map<string, RecipeMaterial>()

  constructor(
    readonly recipe: Recipe,
    readonly csg: CsgApply | null,
  ) {
    for (const [k, m] of Object.entries(recipe.materials ?? {})) this.materials.set(k, m)
  }

  fail(path: string, message: string, scope: Scope, indices: string[]): never {
    const at = indices.length ? ` (at ${indices.map((n) => `${n} = ${scope[n]}`).join(', ')})` : ''
    throw new Stop(JSON.stringify({ path, message: message + at } satisfies RecipeIssue))
  }

  num(v: Num | undefined, path: string, scope: Scope, idx: string[], fallback?: number): number {
    if (v === undefined) {
      if (fallback === undefined) this.fail(path, 'missing', scope, idx)
      return fallback
    }
    try {
      return evaluate(v, scope)
    } catch (e) {
      if (e instanceof ExpressionError) this.fail(path, e.message, scope, idx)
      throw e
    }
  }

  positive(
    v: Num | undefined,
    path: string,
    scope: Scope,
    idx: string[],
    fallback?: number,
  ): number {
    const x = this.num(v, path, scope, idx, fallback)
    if (!(x > 0)) this.fail(path, `a size must be positive, not ${x}`, scope, idx)
    return x
  }

  materialKey(m: RecipePart['material'], inherited: string): string {
    if (m === undefined) return inherited
    if (typeof m === 'string') return m
    const json = JSON.stringify(m, Object.keys(m).sort())
    let key = this.inline.get(json)
    if (!key) {
      key = `material ${this.inline.size + 1}`
      while (this.materials.has(key)) key += '+'
      this.inline.set(json, key)
      this.materials.set(key, m)
    }
    return key
  }

  matrix(part: RecipePart, path: string, scope: Scope, idx: string[]): Matrix4 {
    const v3 = (v: Num[] | undefined, at: string, d: number) =>
      v ? v.map((x, i) => this.num(x, `${path}.${at}[${i}]`, scope, idx)) : [d, d, d]
    const p = v3(part.position, 'position', 0)
    const r = v3(part.rotation, 'rotation', 0)
    const s = Array.isArray(part.scale)
      ? v3(part.scale, 'scale', 1)
      : new Array<number>(3).fill(this.num(part.scale, `${path}.scale`, scope, idx, 1))
    if (s.some((x) => x === 0))
      this.fail(`${path}.scale`, 'a scale of 0 flattens the part', scope, idx)
    return new Matrix4().compose(
      new Vector3(p[0], p[1], p[2]),
      new Quaternion().setFromEuler(new Euler(r[0]! * DEG, r[1]! * DEG, r[2]! * DEG, 'XYZ')),
      new Vector3(s[0], s[1], s[2]),
    )
  }

  /** Resolves a part into geometries in recipe space. */
  part(
    part: RecipePart,
    path: string,
    scope: Scope,
    idx: string[],
    parent: Matrix4,
    material: string,
  ): Item[] {
    if (++this.parts > RECIPE_LIMITS.parts)
      this.fail(path, `more than ${RECIPE_LIMITS.parts} parts after repeats`, scope, idx)
    const world = parent.clone().multiply(this.matrix(part, path, scope, idx))
    const mat = this.materialKey(part.material, material)
    const kind = partKind(part as unknown as Record<string, unknown>)
    if (kind === 'shape') {
      const g = normalize(this.shape(part as ShapePart, path, scope, idx))
      g.applyMatrix4(world)
      if (world.determinant() < 0) flipWinding(g)
      this.count(triangles(g), path, scope, idx)
      return [{ geometry: g, material: mat }]
    }
    if (kind === 'group') {
      const g = (part as { group: RecipePart[] }).group
      return g.flatMap((p, i) => this.part(p, `${path}.group[${i}]`, scope, idx, world, mat))
    }
    if (kind === 'if') {
      const p = part as { if: Num; part: RecipePart }
      return this.num(p.if, `${path}.if`, scope, idx) !== 0
        ? this.part(p.part, `${path}.part`, scope, idx, world, mat)
        : []
    }
    if (kind === 'repeat') {
      const p = part as { repeat: Num; as?: string; part: RecipePart }
      const n = this.num(p.repeat, `${path}.repeat`, scope, idx)
      if (!Number.isInteger(n) || n < 0)
        this.fail(
          `${path}.repeat`,
          `a repeat count is a whole number of 0 or more, not ${n}`,
          scope,
          idx,
        )
      if (n > RECIPE_LIMITS.repeat)
        this.fail(
          `${path}.repeat`,
          `a repeat count is at most ${RECIPE_LIMITS.repeat}, not ${n}`,
          scope,
          idx,
        )
      const as = p.as ?? 'i'
      const inner = { ...scope }
      const innerIdx = [...idx.filter((x) => x !== as), as]
      const out: Item[] = []
      for (let i = 0; i < n; i++) {
        inner[as] = i
        out.push(...this.part(p.part, `${path}.part`, inner, innerIdx, world, mat))
      }
      return out
    }
    const p = part as { csg: CsgOperation; parts: RecipePart[] }
    const operands = p.parts.map((c, i) =>
      this.part(c, `${path}.parts[${i}]`, scope, idx, world, mat),
    )
    if (!this.csg) return operands.flat()
    const used = operands.flat().reduce((t, i) => t + triangles(i.geometry), 0)
    const nonEmpty = operands.filter((o) => o.length > 0)
    if (nonEmpty.length === 0 || operands[0]!.length === 0) return []
    const geometry = normalize(this.csg(p.csg, nonEmpty.map(merge)))
    this.triangles -= used
    this.count(triangles(geometry), path, scope, idx)
    return [{ geometry, material: mat }]
  }

  count(n: number, path: string, scope: Scope, idx: string[]): void {
    this.triangles += n
    if (this.triangles > RECIPE_LIMITS.triangles)
      this.fail(path, `the recipe passes ${RECIPE_LIMITS.triangles} triangles`, scope, idx)
  }

  shape(part: ShapePart, path: string, scope: Scope, idx: string[]): BufferGeometry {
    const at = (f: string) => `${path}.${f}`
    const pos = (f: keyof ShapePart, fallback?: number) =>
      this.positive(part[f] as Num | undefined, at(f), scope, idx, fallback)
    const whole = (f: keyof ShapePart, fallback: number, lo: number, hi: number) => {
      const n = Math.round(this.num(part[f] as Num | undefined, at(f), scope, idx, fallback))
      if (n < lo || n > hi) this.fail(at(f), `expected ${lo} to ${hi}, not ${n}`, scope, idx)
      return n
    }
    const seg = () => whole('segments', 24, 3, 128)
    switch (part.shape) {
      case 'box': {
        const s = part.size!.map((v, i) => this.positive(v, `${at('size')}[${i}]`, scope, idx))
        return new BoxGeometry(s[0], s[1], s[2])
      }
      case 'sphere': {
        const n = seg()
        return new SphereGeometry(pos('radius'), n, Math.max(2, Math.round(n / 2)))
      }
      case 'cylinder': {
        const r = pos('radius')
        const top = this.num(part.radiusTop, at('radiusTop'), scope, idx, r)
        if (top < 0)
          this.fail(at('radiusTop'), `a radius cannot be negative, not ${top}`, scope, idx)
        return new CylinderGeometry(top, r, pos('height'), seg())
      }
      case 'cone':
        return new ConeGeometry(pos('radius'), pos('height'), seg())
      case 'torus': {
        const n = seg()
        const g = new TorusGeometry(pos('radius'), pos('tube'), Math.max(3, Math.round(n / 2)), n)
        return g.rotateX(Math.PI / 2)
      }
      case 'capsule': {
        const r = pos('radius')
        const n = seg()
        const h = pos('height')
        return new CapsuleGeometry(r, Math.max(0, h - 2 * r), Math.max(2, Math.round(n / 4)), n)
      }
      case 'prism': {
        const g = new CylinderGeometry(
          pos('radius'),
          pos('radius'),
          pos('height'),
          whole('sides', 6, 3, 64),
        )
        const flat = g.toNonIndexed()
        g.dispose()
        flat.deleteAttribute('normal')
        flat.computeVertexNormals()
        return flat
      }
      case 'lathe': {
        const pts = part.points!.map(([r, y], i) => {
          const rv = this.num(r, `${at('points')}[${i}][0]`, scope, idx)
          if (rv < 0)
            this.fail(
              `${at('points')}[${i}][0]`,
              `a radius cannot be negative, not ${rv}`,
              scope,
              idx,
            )
          return new Vector2(rv, this.num(y, `${at('points')}[${i}][1]`, scope, idx))
        })
        return new LatheGeometry(pts, seg())
      }
      case 'extrude': {
        const pts = part.points!.map(
          ([x, z], i) =>
            new Vector2(
              this.num(x, `${at('points')}[${i}][0]`, scope, idx),
              -this.num(z, `${at('points')}[${i}][1]`, scope, idx),
            ),
        )
        const h = pos('height')
        const g = new ExtrudeGeometry(new Shape(pts), { depth: h, bevelEnabled: false, steps: 1 })
        return g.rotateX(-Math.PI / 2).translate(0, -h / 2, 0)
      }
    }
  }

  run(values: Record<string, number> | undefined): {
    byMaterial: Map<string, BufferGeometry[]>
    spun: Spun[]
  } {
    const scope = scopeFor(this.recipe, values)
    const byMaterial = new Map<string, BufferGeometry[]>()
    const spun: Spun[] = []
    try {
      this.recipe.parts.forEach((p, i) => {
        const path = `parts[${i}]`
        const spin = (p as GroupPart).spin
        if (!spin) return add(byMaterial, this.part(p, path, scope, [], new Matrix4(), 'default'))
        // its parts in its own frame; its transform goes on its object
        if (++this.parts > RECIPE_LIMITS.parts)
          this.fail(path, `more than ${RECIPE_LIMITS.parts} parts after repeats`, scope, [])
        const mat = this.materialKey(p.material, 'default')
        const own = new Map<string, BufferGeometry[]>()
        spun.push({
          name: p.name ?? 'Spin',
          matrix: this.matrix(p, path, scope, []),
          axis: spin.axis,
          rpm: this.num(spin.rpm, `${path}.spin.rpm`, scope, []),
          byMaterial: own,
        })
        ;(p as GroupPart).group.forEach((c, j) =>
          add(own, this.part(c, `${path}.group[${j}]`, scope, [], new Matrix4(), mat)),
        )
      })
    } catch (e) {
      for (const map of [byMaterial, ...spun.map((s) => s.byMaterial)])
        for (const list of map.values()) for (const g of list) g.dispose()
      if (e instanceof Stop) throw new RecipeError([JSON.parse(e.message) as RecipeIssue])
      throw e
    }
    return { byMaterial, spun }
  }
}

function toMaterial(m: RecipeMaterial): MeshStandardMaterial {
  const opacity = m.opacity ?? 1
  return new MeshStandardMaterial({
    color: m.color ?? DEFAULT_MATERIAL.color,
    metalness: m.metalness ?? 0,
    roughness: m.roughness ?? DEFAULT_MATERIAL.roughness,
    emissive: m.emissive ?? '#000000',
    emissiveIntensity: m.emissiveIntensity ?? 1,
    opacity,
    transparent: opacity < 1,
    side: m.doubleSided ? DoubleSide : FrontSide,
  })
}

/**
 * Checks a recipe without building its CSG: the static check, then every value at
 * `values` (or the defaults). Returns the problems, each with the path of its field;
 * an empty list means the recipe builds.
 */
export function validateRecipe(recipe: unknown, values?: Record<string, number>): RecipeIssue[] {
  const issues = checkRecipe(recipe)
  if (issues.length) return issues
  try {
    const { byMaterial, spun } = new Builder(recipe as Recipe, null).run(values)
    for (const map of [byMaterial, ...spun.map((s) => s.byMaterial)])
      for (const list of map.values()) for (const g of list) g.dispose()
    return []
  } catch (e) {
    if (e instanceof RecipeError) return e.issues
    throw e
  }
}

/**
 * Builds a recipe at `values` (missing ones take their defaults; values are clamped to
 * each parameter's range): a `Group` named after the recipe holding one mesh per
 * material. Throws {@link RecipeError} with the problems.
 */
export async function buildRecipe(recipe: Recipe, values?: Record<string, number>): Promise<Group> {
  const issues = checkRecipe(recipe)
  if (issues.length) throw new RecipeError(issues)
  const csg = hasCsg(recipe) ? (await import('./csg')).applyCsg : null
  const builder = new Builder(recipe, csg)
  const { byMaterial, spun } = builder.run(values)
  const group = new Group()
  group.name = recipe.name
  const addMeshes = (to: Group, map: Map<string, BufferGeometry[]>) => {
    for (const [key, list] of map) {
      const merged = mergeGeometries(list)
      for (const g of list) if (g !== merged) g.dispose()
      if (!merged) throw new Error('could not merge the parts')
      const geometry = mergeVertices(merged)
      merged.dispose()
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
      const mesh = new Mesh(geometry, toMaterial(builder.materials.get(key) ?? DEFAULT_MATERIAL))
      mesh.name = key
      mesh.material.name = key
      to.add(mesh)
    }
  }
  addMeshes(group, byMaterial)
  // a spinning group: its own object, its pivot at its position (Spinning groups)
  for (const s of spun) {
    const part = new Group()
    part.name = s.name
    s.matrix.decompose(part.position, part.quaternion, part.scale)
    part.userData.gdSpin = {
      axis: s.axis,
      rpm: s.rpm,
      rest: part.quaternion.toArray() as SpinData['rest'],
    } satisfies SpinData
    addMeshes(part, s.byMaterial)
    group.add(part)
  }
  return group
}
