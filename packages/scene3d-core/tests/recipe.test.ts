// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  buildRecipe,
  evaluate,
  ExpressionError,
  recipeGuide,
  recipeParamDefaults,
  RecipeError,
  validateRecipe,
  type Recipe,
  type RecipePart,
} from '../src/recipe'
import { bounds, isClosed, meshes, triangleCount, volume } from './recipe-helpers'

const TABLE: Recipe = {
  name: 'Table',
  params: [
    { id: 'width', label: 'Width', value: 1.2, min: 0.4, max: 3, step: 0.05 },
    { id: 'depth', label: 'Depth', value: 0.7, min: 0.3, max: 2, step: 0.05 },
    { id: 'height', label: 'Height', value: 0.72, min: 0.3, max: 1.2, step: 0.01 },
    { id: 'leg', label: 'Leg thickness', value: 0.05, min: 0.02, max: 0.15, step: 0.005 },
  ],
  materials: { wood: { color: '#b5894f', roughness: 0.7 } },
  parts: [
    {
      shape: 'box',
      size: ['width', 0.04, 'depth'],
      position: [0, 'height - 0.02', 0],
      material: 'wood',
    },
    {
      repeat: 4,
      as: 'i',
      part: {
        shape: 'box',
        size: ['leg', 'height - 0.04', 'leg'],
        position: [
          '(i % 2 * 2 - 1) * (width / 2 - leg)',
          '(height - 0.04) / 2',
          '(floor(i / 2) * 2 - 1) * (depth / 2 - leg)',
        ],
        material: 'wood',
      },
    },
  ],
}

function issuesOf(recipe: unknown, values?: Record<string, number>) {
  return validateRecipe(recipe, values)
}

describe('expressions', () => {
  it('expressions follow precedence, brackets, functions and repeat indices', () => {
    expect(evaluate('1 + 2 * 3')).toBe(7)
    expect(evaluate('(1 + 2) * 3')).toBe(9)
    expect(evaluate('10 - 4 - 3')).toBe(3)
    expect(evaluate('2 * 3 % 4')).toBe(2)
    expect(evaluate('-2 * -3')).toBe(6)
    expect(evaluate('- (1 + 1)')).toBe(-2)
    expect(evaluate('1 + 2 < 4')).toBe(1)
    expect(evaluate('3 >= 4')).toBe(0)
    expect(evaluate('2 == 2')).toBe(1)
    expect(evaluate('2 != 2')).toBe(0)
    expect(evaluate('1.5e1 + .5')).toBe(15.5)
    expect(evaluate('max(1, 5, 3) + min(2, -1)')).toBe(4)
    expect(evaluate('pow(2, 10) + sqrt(16) + abs(-1) + sign(-3)')).toBe(1028)
    expect(evaluate('floor(1.7) + ceil(1.2) + round(2.5)')).toBe(6)
    expect(evaluate('sin(30)')).toBeCloseTo(0.5)
    expect(evaluate('cos(60)')).toBeCloseTo(0.5)
    expect(evaluate('tan(45)')).toBeCloseTo(1)
    expect(evaluate('atan2(1, 1)')).toBeCloseTo(45)
    expect(evaluate('clamp(5, 0, 2) + lerp(10, 20, 0.25)')).toBe(14.5)
    expect(evaluate('pi')).toBeCloseTo(Math.PI)
    expect(evaluate('w / 2 + i * gap', { w: 2, i: 3, gap: 0.5 })).toBe(2.5)
    expect(evaluate(4)).toBe(4)
  })

  it('an expression with an unknown name, a bad token or too many characters is an error with its path', () => {
    expect(() => evaluate('wdth * 2', { width: 1 })).toThrow(ExpressionError)
    expect(() => evaluate('1 + $')).toThrow(/unexpected character/)
    expect(() => evaluate('1 +')).toThrow(/ends too early/)
    expect(() => evaluate('(1 + 2')).toThrow(/expected "\)"/)
    expect(() => evaluate('1 2')).toThrow(/unexpected/)
    expect(() => evaluate('foo(1)')).toThrow(/unknown function/)
    expect(() => evaluate('pow(1)')).toThrow(/takes 2 arguments/)
    expect(() => evaluate('1 / 0')).toThrow(/not finite/)
    expect(() => evaluate('1' + ' + 1'.repeat(60))).toThrow(/at most 200/)

    const withSize = (size: RecipePart['position']) =>
      ({
        ...TABLE,
        parts: [TABLE.parts[0]!, { repeat: 4, as: 'i', part: { shape: 'box', size } }],
      }) as Recipe
    expect(issuesOf(withSize(['wdth', 1, 1]))).toEqual([
      { path: 'parts[1].part.size[0]', message: 'unknown name "wdth"' },
    ])
    expect(issuesOf(withSize([1, 'leg # 2', 1]))[0]).toMatchObject({
      path: 'parts[1].part.size[1]',
      message: expect.stringMatching(/unexpected character "#"/),
    })
    expect(issuesOf(withSize([1, 1, '0.1' + ' + 0.1'.repeat(40)]))[0]).toMatchObject({
      path: 'parts[1].part.size[2]',
      message: expect.stringMatching(/at most 200/),
    })
    // a repeat index is only in scope inside its repeat
    expect(issuesOf({ ...TABLE, parts: [{ shape: 'box', size: ['i', 1, 1] }] })[0]).toMatchObject({
      path: 'parts[0].size[0]',
    })
    // a value that is not finite, and a size that is not positive, at build time
    expect(issuesOf(withSize([1, 'leg - 1', 1]))[0]).toMatchObject({
      path: 'parts[1].part.size[1]',
      message: expect.stringMatching(/positive.*\(at i = 0\)/),
    })
    expect(issuesOf(withSize([1, 'sqrt(-1)', 1]))[0]).toMatchObject({
      path: 'parts[1].part.size[1]',
      message: expect.stringMatching(/not finite/),
    })
  })
})

describe('recipes', () => {
  it('the table recipe builds a top and four legs that follow width, depth and height', async () => {
    expect(recipeParamDefaults(TABLE)).toEqual({ width: 1.2, depth: 0.7, height: 0.72, leg: 0.05 })
    expect(validateRecipe(TABLE)).toEqual([])
    const table = await buildRecipe(TABLE)
    expect(table.name).toBe('Table')
    const parts = meshes(table)
    expect(parts).toHaveLength(1) // one material, one mesh
    expect(parts[0]!.name).toBe('wood')
    expect(triangleCount(table)).toBe(5 * 12)
    const b = bounds(table)
    expect(b.min.x).toBeCloseTo(-0.6)
    expect(b.max.x).toBeCloseTo(0.6)
    expect(b.min.y).toBeCloseTo(0)
    expect(b.max.y).toBeCloseTo(0.72)
    expect(b.max.z - b.min.z).toBeCloseTo(0.7)
    // volume: the top plus four legs
    const v = volume(parts[0]!.geometry)
    expect(v).toBeCloseTo(1.2 * 0.04 * 0.7 + 4 * 0.05 * 0.68 * 0.05, 6)

    const big = await buildRecipe(TABLE, { width: 2, depth: 1, height: 1 })
    const bb = bounds(big)
    expect(bb.max.x - bb.min.x).toBeCloseTo(2)
    expect(bb.max.z - bb.min.z).toBeCloseTo(1)
    expect(bb.max.y).toBeCloseTo(1)
    // values are clamped to the parameter's range
    const clamped = bounds(await buildRecipe(TABLE, { width: 99 }))
    expect(clamped.max.x - clamped.min.x).toBeCloseTo(3)
  })

  it('a repeat inside a repeat sees both indices', async () => {
    const grid: Recipe = {
      name: 'Grid',
      params: [{ id: 'gap', label: 'Gap', value: 1, min: 0.5, max: 2 }],
      parts: [
        {
          repeat: 3,
          as: 'row',
          part: {
            repeat: 2,
            as: 'col',
            part: {
              shape: 'box',
              size: [0.5, '0.5 + row * 0.5 + col', 0.5],
              position: ['col * gap', '(0.5 + row * 0.5 + col) / 2', 'row * gap'],
            },
          },
        },
      ],
    }
    expect(validateRecipe(grid)).toEqual([])
    const g = await buildRecipe(grid)
    expect(triangleCount(g)).toBe(6 * 12)
    const b = bounds(g)
    expect(b.max.x).toBeCloseTo(1.25)
    expect(b.max.z).toBeCloseTo(2.25)
    expect(b.max.y).toBeCloseTo(0.5 + 2 * 0.5 + 1) // row 2, col 1
    // the inner repeat may reuse the outer name: the inner one wins
    const shadow: Recipe = {
      name: 'Shadow',
      parts: [
        {
          repeat: 2,
          part: { repeat: 3, part: { shape: 'box', size: [1, 1, 1], position: ['i * 2', 0, 0] } },
        },
      ],
    }
    expect(bounds(await buildRecipe(shadow)).max.x).toBeCloseTo(4.5)
  })

  it('a recipe past the part, repeat, depth or triangle limit is an error', () => {
    const box = { shape: 'box', size: [0.1, 0.1, 0.1] } as const
    const issue = (r: unknown) => validateRecipe(r)[0]
    expect(
      issue({ name: 'Parts', parts: [{ repeat: 50, part: { repeat: 41, as: 'j', part: box } }] }),
    ).toMatchObject({
      message: expect.stringMatching(/more than 2000 parts/),
    })
    expect(
      validateRecipe({
        name: 'Parts',
        parts: [{ repeat: 40, part: { repeat: 40, as: 'j', part: box } }],
      }),
    ).toEqual([])
    expect(issue({ name: 'Repeat', parts: [{ repeat: 501, part: box }] })).toMatchObject({
      path: 'parts[0].repeat',
      message: expect.stringMatching(/at most 500/),
    })
    expect(issue({ name: 'Repeat', parts: [{ repeat: 2.5, part: box }] })).toMatchObject({
      path: 'parts[0].repeat',
    })
    let deep: unknown = box
    for (let i = 0; i < 16; i++) deep = { group: [deep] }
    const depth = issue({ name: 'Deep', parts: [deep] })
    expect(depth?.message).toMatch(/more than 16 deep/)
    expect(depth?.path).toBe('parts[0]' + '.group[0]'.repeat(16))
    let ok: unknown = box
    for (let i = 0; i < 15; i++) ok = { group: [ok] }
    expect(validateRecipe({ name: 'Deep', parts: [ok] })).toEqual([])
    // 128 segments: a sphere of 128 × 64 has about 16,000 triangles; 20 pass 200,000
    expect(
      issue({
        name: 'Tri',
        parts: [{ repeat: 20, part: { shape: 'sphere', radius: 1, segments: 128 } }],
      }),
    ).toMatchObject({ path: 'parts[0].part', message: expect.stringMatching(/200000 triangles/) })
    expect(
      validateRecipe({
        name: 'P',
        params: new Array(25)
          .fill(0)
          .map((_, i) => ({ id: `p${i}`, label: 'P', value: 0, min: 0, max: 1 })),
        parts: [box],
      })[0],
    ).toMatchObject({ path: 'params' })
  })

  it('validation names the path of each structural problem', async () => {
    const issues = validateRecipe({
      name: 'Bad',
      params: [{ id: 'sin', label: 'x', value: 2, min: 0, max: 1 }],
      materials: { red: { color: 'red' } },
      parts: [
        { shape: 'blob' },
        { shape: 'box', size: [1, 1], material: 'blue' },
        { shape: 'sphere', radius: 1, width: 2 },
        { group: [{}] },
        { csg: 'union', parts: [box1()] },
        { repeat: 2, as: 'pi', part: box1() },
      ],
    })
    expect(issues.map((i) => i.path)).toEqual([
      'params[0].id',
      'params[0].value',
      'materials.red.color',
      'parts[0].shape',
      'parts[1].material',
      'parts[1].size',
      'parts[2].width',
      'parts[3].group[0]',
      'parts[4].parts',
      'parts[5].as',
    ])
    await expect(buildRecipe({ name: 'x', parts: [] })).rejects.toThrow(RecipeError)
  })

  it('every shape sits centred on its position with outward faces', async () => {
    const shapes: RecipePart[] = [
      { shape: 'box', size: [1, 1, 1] },
      { shape: 'sphere', radius: 0.5 },
      { shape: 'cylinder', radius: 0.5, height: 1 },
      { shape: 'cylinder', radius: 0.5, radiusTop: 0.2, height: 1 },
      { shape: 'cone', radius: 0.5, height: 1 },
      { shape: 'torus', radius: 0.35, tube: 0.15 },
      { shape: 'capsule', radius: 0.25, height: 1 },
      { shape: 'prism', sides: 6, radius: 0.5, height: 1 },
      {
        shape: 'extrude',
        points: [
          [-0.5, -0.5],
          [0.5, -0.5],
          [0, 0.5],
        ],
        height: 1,
      },
    ]
    for (const part of shapes) {
      const obj = await buildRecipe({ name: 'S', parts: [{ ...part, position: [2, 3, 4] }] })
      const b = bounds(obj)
      const c = b.getCenter(b.min.clone())
      expect(
        [c.x, c.y, c.z].map((x) => Math.round(x * 100) / 100),
        JSON.stringify(part),
      ).toEqual([2, 3, 4])
      expect(volume(meshes(obj)[0]!.geometry), JSON.stringify(part)).toBeGreaterThan(0)
    }
    // a lathe uses its profile as given; a closed profile has outward faces
    const lathe = await buildRecipe({
      name: 'L',
      parts: [
        {
          shape: 'lathe',
          points: [
            [0, 0],
            [0.5, 0],
            [0.5, 1],
            [0, 1],
          ],
        },
      ],
    })
    const lb = bounds(lathe)
    expect(lb.min.y).toBeCloseTo(0)
    expect(lb.max.y).toBeCloseTo(1)
    expect(volume(meshes(lathe)[0]!.geometry)).toBeGreaterThan(0.7)
    expect(isClosed(meshes(lathe)[0]!.geometry)).toBe(true)
    // the extrude outline is in x and z
    const ex = bounds(
      await buildRecipe({
        name: 'E',
        parts: [
          {
            shape: 'extrude',
            points: [
              [0, 0],
              [2, 0],
              [2, 1],
            ],
            height: 0.5,
          },
        ],
      }),
    )
    expect([ex.min.z, ex.max.z, ex.max.x, ex.max.y].map((x) => Math.round(x * 100) / 100)).toEqual([
      0, 1, 2, 0.25,
    ])
    // a mirroring scale keeps the faces outward
    const mirrored = await buildRecipe({
      name: 'M',
      parts: [{ shape: 'cone', radius: 0.5, height: 1, scale: [-1, 1, 1] }],
    })
    expect(volume(meshes(mirrored)[0]!.geometry)).toBeGreaterThan(0)
  })

  it('parts that share a material are one mesh; inline materials and if parts work', async () => {
    const obj = await buildRecipe({
      name: 'Mixed',
      params: [{ id: 'lid', label: 'Lid', value: 1, min: 0, max: 1, integer: true }],
      materials: { a: { color: '#ff0000' }, b: { color: '#00ff00', metalness: 1, opacity: 0.5 } },
      parts: [
        { shape: 'box', size: [1, 1, 1], material: 'a' },
        { shape: 'box', size: [1, 1, 1], position: [2, 0, 0], material: 'b' },
        { group: [{ shape: 'sphere', radius: 0.5 }], position: [4, 0, 0], material: 'a' },
        { if: 'lid', part: { shape: 'box', size: [1, 0.1, 1], material: { color: '#0000ff' } } },
      ],
    })
    expect(meshes(obj).map((m) => m.name)).toEqual(['a', 'b', 'material 1'])
    const b = meshes(obj)[1]!.material as import('three').MeshStandardMaterial
    expect(b.color.getHexString()).toBe('00ff00')
    expect(b.transparent).toBe(true)
    const off = await buildRecipe(
      {
        name: 'Off',
        params: [{ id: 'lid', label: 'Lid', value: 1, min: 0, max: 1, integer: true }],
        parts: [
          { shape: 'box', size: [1, 1, 1] },
          { if: 'lid > 0.5', part: { shape: 'box', size: [1, 1, 1], position: [3, 0, 0] } },
        ],
      },
      { lid: 0 },
    )
    expect(triangleCount(off)).toBe(12)
  })

  it('building a recipe twice gives the same geometry', async () => {
    const a = await buildRecipe(TABLE, { width: 1.7 })
    const b = await buildRecipe(TABLE, { width: 1.7 })
    const arrays = (o: import('three').Object3D) =>
      meshes(o).map((m) => [
        Array.from(m.geometry.getAttribute('position').array),
        Array.from(m.geometry.index?.array ?? []),
      ])
    expect(arrays(a)).toEqual(arrays(b))
  })

  it('the authoring guide is exported as text', async () => {
    const guide = await recipeGuide()
    expect(guide).toMatch(/^<!-- SPDX-License-Identifier: Apache-2.0 -->/)
    expect(guide).toContain('"repeat"')
    expect(guide).toContain('2,000 parts')
    // every JSON example in the guide is a valid recipe
    const examples = [...guide.matchAll(/```json\n([\s\S]*?)```/g)].map(
      (m) => JSON.parse(m[1]!) as Recipe,
    )
    expect(examples.length).toBeGreaterThanOrEqual(3)
    for (const r of examples) expect(validateRecipe(r), r.name).toEqual([])
  })
})

function box1(): RecipePart {
  return { shape: 'box', size: [1, 1, 1] }
}
