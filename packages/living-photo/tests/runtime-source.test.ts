// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The runtime is serialized with toString(): it may use only its own names and the
// browser's globals. jsdom has no WebGL, so the GL path is checked in the harness only.
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { LIVING_K } from '../src/reference'
import { LIVING_SOURCE, livingRuntime } from '../src/runtime'
import { MAX_LIVE } from '../src/types'

/** the browser and language globals the runtime may use */
const GLOBALS = new Set([
  'Math',
  'Number',
  'Object',
  'String',
  'JSON',
  'Array',
  'Map',
  'Set',
  'Promise',
  'Error',
  'Float32Array',
  'Float64Array',
  'Int32Array',
  'Uint8Array',
  'Uint8ClampedArray',
  'Infinity',
  'undefined',
  'document',
  'Image',
  'OffscreenCanvas',
  'createImageBitmap',
  'fetch',
  'FileReader',
  'IntersectionObserver',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'addEventListener',
  'removeEventListener',
  'devicePixelRatio',
])

/** identifiers the source reads that it does not declare */
function freeNames(src: string): Set<string> {
  const file = ts.createSourceFile('r.js', `(${src})`, ts.ScriptTarget.ES2022, true)
  const declared = new Set<string>()
  const used = new Set<string>()
  const visit = (n: ts.Node) => {
    if (
      (ts.isVariableDeclaration(n) ||
        ts.isFunctionDeclaration(n) ||
        ts.isFunctionExpression(n) ||
        ts.isParameter(n) ||
        ts.isBindingElement(n)) &&
      n.name &&
      ts.isIdentifier(n.name)
    )
      declared.add(n.name.text)
    if (ts.isIdentifier(n)) {
      const p = n.parent
      const property =
        (ts.isPropertyAccessExpression(p) && p.name === n) ||
        (ts.isPropertyAssignment(p) && p.name === n) ||
        (ts.isMethodDeclaration(p) && p.name === n) ||
        (ts.isBindingElement(p) && p.propertyName === n)
      if (!property) used.add(n.text)
    }
    ts.forEachChild(n, visit)
  }
  visit(file)
  return new Set([...used].filter((n) => !declared.has(n) && !GLOBALS.has(n)))
}

/** the object literal `const NAME = {…}` in the source, evaluated */
function literal(src: string, name: string): unknown {
  const at = src.indexOf(`const ${name} = {`)
  expect(at).toBeGreaterThan(-1)
  let i = src.indexOf('{', at)
  const start = i
  for (let depth = 0; i < src.length; i++) {
    if (src[i] === '{') depth++
    else if (src[i] === '}' && --depth === 0) break
  }
  return new Function(`return (${src.slice(start, i + 1)})`)()
}

describe('the runtime source', () => {
  it('the runtime source references nothing outside its body', () => {
    expect([...freeNames(LIVING_SOURCE)]).toEqual([])
    // it survives toString(): rebuilt from its source, it runs (no WebGL in jsdom: no frames)
    const rebuilt = new Function(`return (${LIVING_SOURCE})`)() as typeof livingRuntime
    const rt = rebuilt()
    const box = document.createElement('div')
    expect(
      rt.mount(
        box,
        { src: 'x', cr: [0, 0, 1, 1], hz: 0.5, sun: null, d: 15000, st: 0, sd: 1, l: {} },
        0,
        false,
      ).a,
    ).toEqual([])
    rt.dispose()
  })

  it('states the reference constants', () => {
    expect(literal(LIVING_SOURCE, 'K')).toEqual(JSON.parse(JSON.stringify(LIVING_K)))
    expect(LIVING_SOURCE).toContain(`MAX_LIVE = ${MAX_LIVE}`)
  })

  it('resolves false and null without WebGL', async () => {
    const rt = livingRuntime()
    const plan = {
      src: 'data:image/png;base64,AA',
      cr: [0, 0, 1, 1] as [number, number, number, number],
      hz: 0.5,
      sun: null,
      d: 15000,
      st: 0,
      sd: 1,
      l: {},
    }
    expect(await rt.prepare(plan)).toBe(false)
    expect(await rt.frame(plan, 64, 36, 0)).toBeNull()
    expect(await rt.still(plan, 64, 36)).toBeNull()
  })
})
