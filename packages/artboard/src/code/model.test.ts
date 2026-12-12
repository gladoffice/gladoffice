// SPDX-License-Identifier: Apache-2.0
// docs/spec/code-layer.md, 1
import { describe, expect, it } from 'vitest'
import { gladEntries, readGladEntries } from '../export/glad-codec'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { codeAppearance, drawableDocument } from '../media/unknown-appearance'
import type { CodeElement } from '../types'
import { createDocument } from '../utils/factory'
import { codeSrc, codeText, createCode, runnable, STARTERS } from './model'

const docWith = (...els: unknown[]) => {
  const doc = createDocument({ width: 1000, height: 800 })
  doc.pages[0]!.elements = els as CodeElement[]
  return doc
}

const code = (fields: Partial<CodeElement> = {}): CodeElement => ({
  ...createCode({ width: 400, height: 300 }),
  id: 'c1',
  ...fields,
})

describe('the code element in a .glad file', () => {
  it('a code element reads and writes back with its script as a media file', async () => {
    const el = code({ name: 'Dots', posterTime: 2, params: { speed: 2, colors: ['#fff'] } })
    const entries = await gladEntries(docWith(el))
    const scripts = [...entries.keys()].filter((path) => /^media\/[0-9a-f]{16}\.js$/.test(path))
    expect(scripts).toHaveLength(1)
    expect(new TextDecoder().decode(entries.get(scripts[0]!))).toBe(STARTERS.canvas2d)
    const page = [...entries.entries()].find(([path]) => path.startsWith('pages/'))!
    expect(new TextDecoder().decode(page[1])).toContain(`"src": "${scripts[0]}"`)
    const back = (await readGladEntries(entries)).pages[0]!.elements[0] as CodeElement
    expect(back).toEqual(el)
    expect(codeText(back.src)).toBe(STARTERS.canvas2d)
  })

  it('the reserved shape is a valid code element', () => {
    const reserved = {
      type: 'code',
      id: 'r',
      x: 0,
      y: 0,
      width: 1080,
      height: 1080,
      src: codeSrc('glad.render = () => {}'),
      runtime: 'canvas2d',
      params: { speed: 1 },
      seek: true,
    }
    const back = parseGladOfficeFile(serializeDoc(docWith(reserved))).pages[0]!.elements[0]
    expect(back).toMatchObject({ ...reserved, rotation: 0, opacity: 1 })
    expect(runnable(back as CodeElement)).toBe(true)
  })

  it('a code element with a script URL elsewhere is refused', () => {
    for (const src of [
      'https://example.com/a.js',
      'data:text/html;base64,AAAA',
      'media/0123456789abcdef.js',
    ])
      expect(() => parseGladOfficeFile(serializeDoc(docWith(code({ src }))))).toThrow(
        /code.*holds no script/,
      )
    expect(() => parseGladOfficeFile(serializeDoc(docWith({ ...code(), runtime: 3 })))).toThrow(
      /names no runtime/,
    )
  })

  it('an unknown runtime is kept and not run', () => {
    const el = code({ runtime: 'three' })
    const back = parseGladOfficeFile(serializeDoc(docWith(el))).pages[0]!.elements[0] as CodeElement
    expect(back.runtime).toBe('three')
    expect(runnable(back)).toBe(false)
    const { seek: _, ...unseekable } = code()
    expect(runnable(unseekable)).toBe(false)
  })

  it('malformed params and posterTime are dropped', () => {
    const messy = { ...code(), params: [1, 2], posterTime: -1, seek: 'yes', posterOf: 4 }
    const back = parseGladOfficeFile(serializeDoc(docWith(messy))).pages[0]!.elements[0]
    expect(back).not.toHaveProperty('params')
    expect(back).not.toHaveProperty('posterTime')
    expect(back).not.toHaveProperty('seek')
    expect(back).not.toHaveProperty('posterOf')
  })

  it('a code element without a poster opens and shows the stand-in', () => {
    const el = code()
    const back = parseGladOfficeFile(serializeDoc(docWith(el))).pages[0]!.elements[0] as CodeElement
    expect(back.poster).toBeUndefined()
    const look = codeAppearance(back, 'Code')
    expect(look.type).toBe('group')
    expect(JSON.stringify(look)).toContain('"text":"Code"')
    const poster = 'data:image/webp;base64,AAAA'
    expect(codeAppearance({ ...back, poster }, 'Code')).toMatchObject({
      type: 'image',
      src: poster,
    })
    // the model-based exports draw the same, never the script
    const drawn = drawableDocument(docWith({ ...el, poster }), 'Newer', 'Code')
    expect(drawn.pages[0]!.elements[0]).toMatchObject({ id: 'c1', type: 'image', src: poster })
  })
})
