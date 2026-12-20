// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// A light field in an exported deck, page or website (docs/spec/editors/design-objects.md,
// Light fields): its field on its node, the runtime only where one is, nothing of a file's
// text as markup or script, and the runtime playing what comes into view.
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createText } from '../../utils/factory'
import type { ArtboardDocument, LightFieldElement } from '../../types'
import { posterKey } from '../../lightfield/poster'
import { exportHtmlFiles } from './bundle'

const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
const EVIL = '</script><script>alert(1)</script>"><img src=x onerror=alert(2)>'

const lightField = (over: Partial<LightFieldElement> = {}): LightFieldElement => ({
  id: 'lf',
  type: 'lightfield',
  x: 0,
  y: 0,
  width: 800,
  height: 450,
  rotation: 0,
  opacity: 1,
  field: {
    seed: 7,
    still: 1500,
    layers: [{ kind: 'strands', form: 'ribbon', count: 20, points: 40, colors: ['#16e0c6'] }],
  },
  ...over,
})

function doc(...withField: boolean[]): ArtboardDocument {
  const d = createDocument({ width: 800, height: 450 })
  d.pages = withField.map((field, i) => ({
    ...d.pages[0]!,
    id: `p${i}`,
    elements: [
      ...(field ? [lightField({ id: `lf${i}` })] : []),
      createText({ text: `Slide ${i + 1}` }),
    ],
  }))
  return d
}

const html = (files: Map<string, string | Uint8Array>) =>
  [...files.entries()]
    .filter(([name]) => name.endsWith('.html') || name.endsWith('.js'))
    .map(([, v]) => String(v))
    .join('\n')

describe('light fields in the HTML export', () => {
  it('an exported page with a light field carries its field and the runtime; one without carries neither', async () => {
    const deck = html(await exportHtmlFiles(doc(false, true), 'deck'))
    expect(deck).toMatch(/data-lightfield[^>]*data-field="|data-field="[^"]*"[^>]*data-lightfield/)
    expect(deck).toContain('artboardLightFields(')
    // once, however many light fields
    const two = html(await exportHtmlFiles(doc(true, true), 'deck'))
    expect(two.split('artboardLightFields=').length - 1).toBe(1)
    const none = html(await exportHtmlFiles(doc(false, false), 'deck'))
    expect(none).not.toContain('data-field=')
    expect(none).not.toContain('artboardLightFields')
    // a website's page too
    const site = html(await exportHtmlFiles(doc(true), 'site'))
    expect(site).toContain('data-field=')
    expect(site).toContain('artboardLightFields(')
  })

  it("a light field's data in the export is sanitized and escaped", async () => {
    const d = doc(true)
    const el = d.pages[0]!.elements[0] as LightFieldElement
    // a file's field with markup in its texts and numbers out of range
    el.field = {
      background: EVIL as never,
      layers: [
        { kind: 'strands', count: 1e9, colors: [EVIL] },
        { kind: 'dust', count: 10, from: { text: EVIL, font: EVIL } },
      ],
    }
    // a fresh poster, so the export draws no still of this field: that drawing would outlive
    // the test and, a billion strands on the next test's fake context, keep the worker busy
    el.poster = PNG
    el.posterOf = posterKey(el)
    const out = html(await exportHtmlFiles(d, 'deck'))
    const page = new DOMParser().parseFromString(out, 'text/html')
    // no element, handler or script from the field
    expect(page.querySelector('img[onerror]')).toBeNull()
    expect(
      [...page.querySelectorAll('script')].some((s) => s.textContent?.includes('alert(1)')),
    ).toBe(false)
    const node = page.querySelector<HTMLElement>('[data-field]')!
    const field = JSON.parse(node.getAttribute('data-field')!)
    // read through sanitizeField: the colour and the background dropped, the count capped
    expect(field.background).toBeUndefined()
    expect(field.layers[0].colors ?? []).not.toContain(EVIL)
    expect(field.layers[0].count).toBeLessThanOrEqual(30000)
  })

  it('the runtime starts a field when it comes into view and draws the still under reduced motion', async () => {
    const out = html(await exportHtmlFiles(doc(true), 'deck'))
    const runtime = [
      ...new DOMParser().parseFromString(out, 'text/html').querySelectorAll('script'),
    ]
      .map((s) => s.textContent ?? '')
      .find((s) => s.includes('artboardLightFields='))!
    expect(runtime).toBeDefined()
    expect(runtime).toContain(
      "artboardLightFields(typeof MOTION === 'string' && MOTION !== 'full')",
    )
    // defined (and started on a page with none yet)
    document.body.innerHTML = ''
    new Function(runtime)()
    // a page with two light fields, one in view; the drawing and the frames are fakes
    document.body.innerHTML =
      '<div data-lightfield data-field=\'{"still":900,"layers":[{"kind":"glow"}]}\'><div></div></div>' +
      '<div data-lightfield data-field=\'{"layers":[{"kind":"glow"}]}\'><div></div></div>' +
      '<div data-lightfield data-field="not json"><div></div></div>'
    const seen: ((entries: { target: Element; isIntersecting: boolean }[]) => void)[] = []
    const observed: Element[] = []
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: (typeof seen)[number]) {
          seen.push(cb)
        }
        observe(el: Element) {
          observed.push(el)
        }
      },
    )
    const frames: (() => void)[] = []
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => frames.push(cb))
    vi.stubGlobal('cancelAnimationFrame', () => {})
    const draws: number[] = []
    // the context's properties read as values; its methods (lineTo, fillRect…) stay functions,
    // since the still drawing can finish after the test and must not throw
    const VALUE =
      /^(global[A-Z]|line(Width|Cap|Join|DashOffset)$|(stroke|fill)Style$|filter$|imageSmoothing)/
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      new Proxy(
        {},
        {
          get: (_t, k) =>
            k === 'canvas'
              ? document.createElement('canvas')
              : typeof k === 'string' && VALUE.test(k)
                ? ''
                : () => {
                    if (k === 'clearRect') draws.push(1)
                    return { addColorStop: () => {}, data: new Uint8ClampedArray(4) }
                  },
          set: () => true,
        },
      ) as never,
    )
    const start = (globalThis as { artboardLightFields?: (still: boolean) => void })
      .artboardLightFields!
    start(false)
    // the two valid fields are watched, the malformed one is left as its picture
    expect(observed).toHaveLength(2)
    expect(document.querySelectorAll('canvas')).toHaveLength(2)
    // nothing draws until a field comes into view
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(frames).toHaveLength(0)
    seen[0]!([{ target: observed[0]!, isIntersecting: true }])
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(frames).toHaveLength(1)
    frames.shift()!()
    expect(frames).toHaveLength(1)
    // out of view: it stops; its picture is back
    seen[0]!([{ target: observed[0]!, isIntersecting: false }])
    const picture = observed[0]!.firstElementChild as HTMLElement
    expect(picture.style.visibility).toBe('')
    // reduced motion: each field draws once, watched or not
    document.body.innerHTML =
      '<div data-lightfield data-field=\'{"still":900,"layers":[{"kind":"glow"}]}\'><div></div></div>'
    observed.length = 0
    frames.length = 0
    start(true)
    expect(observed).toHaveLength(0)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(frames).toHaveLength(1)
    frames.shift()!()
    expect(frames).toHaveLength(0)
    expect(draws.length).toBeGreaterThan(0)
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
})
