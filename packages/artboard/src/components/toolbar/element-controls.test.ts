// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The context toolbar's controls for tables, media, embeds, pictures, generated pictures,
// lines and form controls (docs/spec/editors.md), clicked in the toolbar: each asserts what
// the element becomes.
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { playsWithSlide } from '../../animation/effects'
import { embedUi } from '../../embed/preview.svelte'
import { createMedia } from '../../media/media'
import { mediaUi } from '../../media/playing.svelte'
import { editor } from '../../store/editorStore.svelte'
import {
  NEUTRAL_FILTERS,
  type CanvasElement,
  type EmbedElement,
  type FormControlElement,
  type ImageElement,
  type LineElement,
  type MediaElement,
  type TableElement,
} from '../../types'
import { createDocument, createFormControl, createImage, createLine } from '../../utils/factory'
import { createIconImage, createQrImage } from '../../utils/generated'
import { createTable } from '../../utils/table'
import ContextToolbar from './ContextToolbar.svelte'
import { loadSelect } from '@gladoffice/ui/svelte/lazy-select'
import { pick } from '../../../tests/select'
import { lazyParts } from '../lazy-parts'

// the toolbar's LazySelect fields, as after the idle load
beforeAll(async () => void (await Promise.all([loadSelect(), lazyParts.lineControls.load()])))

// jsdom plays no video: the frame on screen is this picture
vi.mock('../../media/playing.svelte', async (original) => ({
  ...(await original<object>()),
  currentFrame: () => 'data:image/jpeg;base64,FRAME',
}))

// no host by default; a test gives the picture toolbar an image library
const host = vi.hoisted(() => ({ config: undefined as unknown }))
vi.mock('../config', async (original) => ({
  ...(await original<object>()),
  getEditorConfig: () => host.config,
}))
// the chosen file replaces the picture through this (tested in canvas/placeholders.test.ts)
const replaced = vi.hoisted(() => ({ calls: [] as [string[], File][] }))
vi.mock('../canvas/placeholders', async (original) => ({
  ...(await original<object>()),
  replaceImageFromFile: async (ids: string[], file: File) => {
    replaced.calls.push([ids, file])
  },
}))

let bar: ReturnType<typeof render> | undefined

beforeEach(() => {
  editor.loadDoc(createDocument({ width: 1280, height: 720 }))
})
afterEach(() => {
  host.config = undefined
  replaced.calls = []
  mediaUi.playing = null
  embedUi.previewing = null
  bar?.unmount()
  bar = undefined
  document.body.replaceChildren()
})

function show<T extends CanvasElement>(element: T): string {
  editor.addElements([element])
  editor.select([element.id])
  bar = render(ContextToolbar)
  flushSync()
  return element.id
}
const get = <T extends CanvasElement>(id: string) =>
  editor.page.elements.find((e) => e.id === id) as T
/** the controls with this coverage id (docs/testing/coverage.md), of one element type */
const commands = <T extends HTMLElement = HTMLButtonElement>(id: string, tag = 'button') =>
  [...document.querySelectorAll<T>(`${tag}[data-command]`)].filter(
    (e) => e.getAttribute('data-command') === `toolbar.${id}`,
  )
/** the one control with this id; `toolbar.` is left out */
const command = <T extends HTMLElement = HTMLButtonElement>(id: string, tag = 'button') => {
  const found = commands<T>(id, tag)
  if (found.length !== 1) throw new Error(`${found.length} ${tag} toolbar.${id}`)
  return found[0]!
}
const press = async (b: HTMLElement) => {
  await fireEvent.click(b)
  flushSync()
}
/** type into a number field and commit it with Enter */
const commitNumber = async (input: HTMLInputElement, value: string) => {
  input.value = value
  await fireEvent.input(input)
  await fireEvent.keyDown(input, { key: 'Enter' })
  flushSync()
}
const field = (id: string) => command<HTMLInputElement>(id, 'input')
/** move a slider as a keyboard step does */
const slide = async (input: HTMLInputElement, value: number | string) => {
  input.value = String(value)
  await fireEvent.input(input)
  await fireEvent.change(input)
  flushSync()
}

describe('table', () => {
  const cellTexts = (t: TableElement) => t.rows.map((r) => r.cells.map((c) => c.text).join('|'))

  it('Make an infographic puts the chosen layout in the place of the table, one undo step', async () => {
    const table = createTable({ rows: 3, cols: 2 })
    const texts = [
      ['Region', 'Sales'],
      ['North', '1200'],
      ['South', '900'],
    ]
    table.rows.forEach((r, i) => r.cells.forEach((c, k) => (c.text = texts[i]![k]!)))
    const id = show(table)
    const before = editor.page.elements
    await press(command('table.Make an infographic'))
    const figures = await vi.waitFor(() => {
      const found = document.querySelector<HTMLElement>('[data-infographic="figures"]')
      expect(found).not.toBeNull()
      return found!
    })
    const offered = [...document.querySelectorAll<HTMLElement>('[data-infographic]')]
    expect(offered.map((b) => b.dataset.infographic)).toEqual(['chart', 'figures', 'cards'])
    await press(figures)
    expect(get(id)).toBeUndefined()
    expect(editor.page.elements).toHaveLength(1)
    expect(editor.page.elements[0]!.type).toBe('group')
    expect(JSON.stringify(editor.page.elements)).toContain('"1200"')
    expect(editor.selection).toEqual([editor.page.elements[0]!.id])
    editor.undo()
    expect(editor.page.elements).toEqual(before)
  })

  it('Insert row above puts a new row above the picked cell', async () => {
    const table = createTable({ rows: 2, cols: 2 })
    table.rows[1]!.cells[0]!.text = 'B'
    const id = show(table)
    editor.tableCell = { tableId: id, row: 1, col: 0 }
    flushSync()
    await press(command('table.Insert row above'))
    const t = get<TableElement>(id)
    expect(t.rows).toHaveLength(3)
    expect(cellTexts(t)).toEqual(['|', '|', 'B|'])
    expect(t.height).toBeCloseTo(t.rows.reduce((s, r) => s + r.height, 0))
  })

  it('Insert column left puts a new column left of the picked cell', async () => {
    const table = createTable({ rows: 1, cols: 2 })
    table.rows[0]!.cells[1]!.text = 'B'
    const id = show(table)
    editor.tableCell = { tableId: id, row: 0, col: 1 }
    flushSync()
    await press(command('table.Insert column left'))
    const t = get<TableElement>(id)
    expect(t.columns).toHaveLength(3)
    expect(cellTexts(t)).toEqual(['||B'])
  })

  it('Split cell splits the merged picked cell back into its cells; one undo merges it again', async () => {
    const table = createTable({ rows: 2, cols: 2 })
    table.rows[0]!.cells[0]!.text = 'A'
    const id = show(table)
    editor.tableCell = { tableId: id, row: 0, col: 0 }
    flushSync()
    const split = command('table.Split cell')
    // nothing to split until the cell is merged
    expect(split.disabled).toBe(true)
    await press(command('table.Merge with the cell to the right'))
    let t = get<TableElement>(id)
    expect(t.rows[0]!.cells[0]!.colSpan).toBe(2)
    expect(t.rows[0]!.cells[1]!.merged).toBe(true)
    expect(split.disabled).toBe(false)
    const merged = JSON.stringify(t)
    // the covered cell picked: Split acts on the cell that covers it
    editor.tableCell = { tableId: id, row: 0, col: 1 }
    flushSync()
    const steps = editor.past.length
    await press(split)
    t = get<TableElement>(id)
    expect(t.rows[0]!.cells[0]!.colSpan).toBeUndefined()
    expect(t.rows[0]!.cells[1]!.merged).toBeUndefined()
    expect(t.rows[0]!.cells[0]!.text).toBe('A')
    expect(split.disabled).toBe(true)
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    flushSync()
    expect(JSON.stringify(get<TableElement>(id))).toBe(merged)
  })

  it('No borders sets the width to 0 and clears cell borders; All borders brings 1 px back', async () => {
    const table = createTable({ rows: 2, cols: 2 })
    table.rows[0]!.cells[0]!.borders = { top: { width: 3, color: '#ff0000' } } as never
    const id = show(table)
    await press(command('table.No borders'))
    let t = get<TableElement>(id)
    expect(t.borderWidth).toBe(0)
    expect(t.rows[0]!.cells[0]!.borders).toBeUndefined()
    await press(command('table.All borders'))
    t = get<TableElement>(id)
    expect(t.borderWidth).toBe(1)
  })

  it('All borders keeps a wider border width and clears cell borders', async () => {
    const table = createTable({ rows: 2, cols: 2 })
    table.borderWidth = 4
    table.rows[1]!.cells[1]!.borders = { bottom: { width: 0, color: '#000' } } as never
    const id = show(table)
    await press(command('table.All borders'))
    const t = get<TableElement>(id)
    expect(t.borderWidth).toBe(4)
    expect(t.rows[1]!.cells[1]!.borders).toBeUndefined()
  })

  it('Table style › Right to left switches the table’s direction', async () => {
    const id = show(createTable({ rows: 1, cols: 2 }))
    await press(command('table-style.Table style'))
    const rtl = command('table-style.Right to left')
    await press(rtl)
    expect(get<TableElement>(id).rtl).toBe(true)
    await press(rtl)
    expect('rtl' in get<TableElement>(id)).toBe(false)
  })
})

describe('media', () => {
  const video = () => createMedia({ kind: 'video', src: 'blob:clip', mimeType: 'video/mp4' })

  it('Play and Stop start and stop this clip', async () => {
    const id = show(video())
    await press(command('media.Play'))
    expect(mediaUi.playing).toBe(id)
    await press(command('media.Stop'))
    expect(mediaUi.playing).toBeNull()
    expect(command('media.Play')).toBeTruthy()
  })

  it('Loop switches looping on and off', async () => {
    const id = show(video())
    await press(command('media.Loop'))
    expect(get<MediaElement>(id).loop).toBe(true)
    await press(command('media.Loop'))
    expect('loop' in get<MediaElement>(id)).toBe(false)
  })

  it('Start automatically in a show adds and removes the Play with the page', async () => {
    const id = show(video())
    await press(command('media.Start automatically in a show'))
    expect(playsWithSlide(get<MediaElement>(id))).toBe(true)
    await press(command('media.Start automatically in a show'))
    expect(playsWithSlide(get<MediaElement>(id))).toBe(false)
  })

  it('Volume is stored as a fraction, and 100 % removes it', async () => {
    const id = show(video())
    const input = field('media.Volume')
    await commitNumber(input, '40')
    expect(get<MediaElement>(id).volume).toBe(0.4)
    await commitNumber(input, '100')
    expect('volume' in get<MediaElement>(id)).toBe(false)
  })

  it('Use this frame as the poster works only while playing and stores the frame', async () => {
    const id = show(video())
    expect(command('media.Use this frame as the poster').disabled).toBe(true)
    await press(command('media.Play'))
    await press(command('media.Use this frame as the poster'))
    expect(get<MediaElement>(id).poster).toBe('data:image/jpeg;base64,FRAME')
  })
})

describe('embed', () => {
  it('Preview loads this embed and Stop preview goes back to the placeholder', async () => {
    const embed: EmbedElement = {
      id: 'e1',
      type: 'embed',
      kind: 'iframe',
      code: '<iframe src="https://www.youtube.com/embed/x"></iframe>',
      host: 'youtube.com',
      x: 0,
      y: 0,
      width: 640,
      height: 360,
      rotation: 0,
      opacity: 1,
    } as EmbedElement
    show(embed)
    await press(command('embed.Preview'))
    expect(embedUi.previewing).toBe('e1')
    await press(command('embed.Stop preview'))
    expect(embedUi.previewing).toBeNull()
    expect(command('embed.Preview')).toBeTruthy()
  })
})

describe('picture', () => {
  const picture = () => createImage({ src: 'data:image/png;base64,iVBORw0KGgo=' })

  it('Radius rounds the corners and removes a shape mask', async () => {
    const id = show({ ...picture(), mask: 'heart' } as ImageElement)
    await commitNumber(field('image.Radius'), '24')
    expect(get<ImageElement>(id).radius).toBe(24)
    expect(get<ImageElement>(id).mask).toBeUndefined()
  })

  it('Filters set each filter and Reset makes them neutral again', async () => {
    const id = show(picture())
    await press(command('image.Filters'))
    // every filter slider to its end
    const sliders = commands<HTMLInputElement>('image.Filters', 'input')
    expect(sliders).toHaveLength(7)
    for (const slider of sliders) await slide(slider, slider.max)
    expect(get<ImageElement>(id).filters).toEqual({
      brightness: 200,
      contrast: 200,
      saturate: 200,
      blur: 20,
      grayscale: 100,
      sepia: 100,
      hueRotate: 360,
    })
    await press(command('image.Reset'))
    expect(get<ImageElement>(id).filters).toEqual(NEUTRAL_FILTERS)
  })

  it('Upload image opens the file chooser, whose file replaces the picture', async () => {
    const id = show(createImage({ src: '' }))
    const input = field('image.Upload image')
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {})
    await press(command('image.Upload image'))
    expect(opened).toHaveBeenCalledOnce()
    const file = new File(['png'], 'photo.png', { type: 'image/png' })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await fireEvent.change(input)
    expect(replaced.calls).toEqual([[[id], file]])
  })

  it('with an image library, Upload image in the Replace menu opens the file chooser', async () => {
    host.config = {
      templates: {
        index: [],
        loadCategory: async () => [],
        pictures: { candidates: async () => [], choose: async () => [], url: () => '' },
      },
    }
    show(picture())
    const input = field('image.Upload image')
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {})
    // a picture with a source: the button says Replace and opens the menu
    await press(command('image.Replace image'))
    await press(command('image.Upload image'))
    expect(opened).toHaveBeenCalledOnce()
  })

  it('a suggested picture in the Replace menu replaces the picture with the library one', async () => {
    host.config = {
      templates: {
        index: [],
        loadCategory: async () => [],
        pictures: {
          candidates: async () => [{ name: 'lake.webp', aspect: 1.5, textSide: 'none' }],
          choose: async () => [],
          url: (name: string) => `https://img.example/${name}`,
        },
      },
    }
    const fetched: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      fetched.push(url)
      // jsdom's own Blob: its FileReader refuses the one Node 22's Response.blob() gives
      const blob = new Blob(['webp'], { type: 'image/webp' })
      return { ok: true, status: 200, blob: async () => blob } as unknown as Response
    })
    try {
      const id = show(picture())
      await press(command('image.Replace image'))
      const choice = await vi.waitFor(() => {
        const found = document.querySelector<HTMLElement>('[data-suggested-picture="lake.webp"]')
        if (!found) throw new Error('no suggestions yet')
        return found
      })
      const before = editor.past.length
      await press(choice)
      await vi.waitFor(() => expect(get<ImageElement>(id).src).toMatch(/^data:image\/webp;base64,/))
      expect(fetched).toEqual(['https://img.example/lake.webp'])
      expect(get<ImageElement>(id).picture).toBe('lake.webp')
      expect(editor.past.length).toBe(before + 1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('generated pictures', () => {
  it('Line weight sets a Lucide icon’s stroke width and redraws it', async () => {
    const icon = createIconImage({
      name: 'star',
      markup: '<path d="M0 0"/>',
      color: '#ff0000',
      strokeWidth: 2,
    })
    const id = show(icon)
    const before = get<ImageElement>(id).src
    await press(command('generated.Line weight'))
    await slide(field('generated.Line weight'), 3.5)
    const after = get<ImageElement>(id)
    expect(after.generated).toMatchObject({ kind: 'icon', strokeWidth: 3.5 })
    expect(after.src).not.toBe(before)
  })

  it('QR code link or text re-encodes the code on Enter; Escape and blank text keep it', async () => {
    const id = show(
      createQrImage({ text: 'https://a.example', color: '#000000', background: '#ffffff' }),
    )
    const before = get<ImageElement>(id).src
    const input = field('generated.QR code link or text')
    input.value = 'https://b.example'
    await fireEvent.input(input)
    await fireEvent.keyDown(input, { key: 'Enter' })
    await fireEvent.blur(input)
    flushSync()
    expect(get<ImageElement>(id).generated).toMatchObject({ kind: 'qr', text: 'https://b.example' })
    expect(get<ImageElement>(id).src).not.toBe(before)
    input.value = '   '
    await fireEvent.input(input)
    await fireEvent.blur(input)
    flushSync()
    expect(get<ImageElement>(id).generated).toMatchObject({ text: 'https://b.example' })
    expect(input.value).toBe('https://b.example')
  })
})

describe('line', () => {
  it('Line kind gives the line a drawn kind and Plain removes it with its settings', async () => {
    const line = createLine({
      strokeParams: { wobble: 1, pressure: 1, grain: 1, taper: 1, segment: 1 },
    })
    const id = show(line)
    const select = command('line.Line kind', '[role="combobox"]')
    pick(select, 'crayon')
    expect(get<LineElement>(id).strokeKind).toBe('crayon')
    expect(get<LineElement>(id).strokeParams).toBeUndefined()
    pick(select, '')
    expect('strokeKind' in get<LineElement>(id)).toBe(false)
  })

  it('the Line kind list sets two passes', async () => {
    const id = show(createLine())
    const select = command('line.Line kind', '[role="combobox"]')
    pick(select, 'hand-drawn:2')
    expect(get<LineElement>(id)).toMatchObject({ strokeKind: 'hand-drawn', strokePasses: 2 })
    expect(select.value).toBe('hand-drawn:2')
    // any other choice draws once
    pick(select, 'hand-drawn')
    expect(get<LineElement>(id).strokeKind).toBe('hand-drawn')
    expect('strokePasses' in get<LineElement>(id)).toBe(false)
  })
})

describe('form control', () => {
  it('Bold switches the control’s weight between 700 and 400', async () => {
    const id = show(createFormControl('text'))
    await press(command('form.Bold'))
    expect(get<FormControlElement>(id).fontWeight).toBe(700)
    await press(command('form.Bold'))
    expect(get<FormControlElement>(id).fontWeight).toBe(400)
  })

  it('Radius sets the control’s corner radius', async () => {
    const id = show(createFormControl('button'))
    await commitNumber(field('form.Radius'), '12')
    expect(get<FormControlElement>(id).radius).toBe(12)
  })

  it("a deck's form control shows its font size in pt, as the deck's text", async () => {
    editor.loadDoc({ ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const })
    const id = show(createFormControl('text', { fontSize: 32 }))
    const size = field('form.Font size')
    expect(document.getElementById(size.getAttribute('aria-describedby')!)!.textContent).toBe('pt')
    expect(size.value).toBe('16')
    await commitNumber(size, '20')
    expect(get<FormControlElement>(id).fontSize).toBe(40)
  })
})
