// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EditorContext, EditorHandle, OfficeFile } from '@gladoffice/platform'
import { SVG_VERSION } from './io/project-file'
import { serializeSvgFile, readSvgFile } from './io/svg-file'
import { createDefaultProject, createRect } from './model/factories'
import { MAX_LEVELS } from './model/levels'
import type { Project } from './model/types'
import { Editor as SvgEditor } from './store/editor.svelte'
import { mountEditor } from './index'

const SOURCE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80">' +
  '<rect id="first" x="0" y="0" width="10" height="10" fill="#ff0000"/>' +
  '<rect id="second" x="20" y="20" width="10" height="10" fill="#0000ff"/></svg>'

function svgFile(text: string, name = 'drawing.svg'): OfficeFile {
  return {
    id: name,
    name,
    bytes: new TextEncoder().encode(text),
    mimeType: 'image/svg+xml',
    lastModified: 1,
  }
}

function context(file?: OfficeFile): EditorContext {
  return {
    file,
    lang: 'en',
    platform: {} as EditorContext['platform'],
    onDirty: vi.fn(),
    onEdit: vi.fn(),
    onTitle: vi.fn(),
    onSaveAsFirst: vi.fn(),
    onImportReport: vi.fn(),
    onNewerFormat: vi.fn(),
    request: vi.fn(),
    exportFile: vi.fn(async () => true),
  }
}

interface Tab {
  host: HTMLElement
  handle: EditorHandle
  context: EditorContext
}

async function open(file?: OfficeFile): Promise<Tab> {
  const host = document.body.appendChild(document.createElement('div'))
  const ctx = context(file)
  const handle = await mountEditor(host, ctx)
  flushSync()
  return { host, handle, context: ctx }
}

function key(tab: Tab, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
  tab.host.querySelector('.gladoffice-svg')!.dispatchEvent(event)
  flushSync()
  return event
}

describe('opening', () => {
  it('a file still being read has no editor yet, and none that shows a part of it', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = context(svgFile(SOURCE))
    let handle: EditorHandle | undefined
    const mounting = mountEditor(host, ctx).then((made) => (handle = made))
    await Promise.resolve()
    expect(handle).toBeUndefined()
    expect(host.childElementCount).toBe(0)
    await mounting
    flushSync()
    expect(host.querySelectorAll('.artboard [data-node-id]')).toHaveLength(2)
    expect(ctx.onEdit).not.toHaveBeenCalled()
    // unedited, it saves as the bytes it was opened from
    expect((await handle!.save())!.bytes).toBe(ctx.file!.bytes)
    handle!.dispose()
    host.remove()
  })

  it('groups nested 2,000 deep are refused with a sentence', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const nested = `${'<g>'.repeat(2_000)}${'</g>'.repeat(2_000)}</svg>`
    await expect(
      mountEditor(host, context(svgFile(SOURCE.replace('</svg>', nested)))),
    ).rejects.toThrow(
      `This drawing cannot be opened: its groups are nested more than ${MAX_LEVELS} levels`,
    )
    host.remove()
  })

  it('a tab closed while its file is read stops the reading and shows no notice', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const closed = new AbortController()
    const toasts = vi.spyOn(SvgEditor.prototype, 'showToasts')
    // a script is left out, which a notice says
    const file = svgFile(SOURCE.replace('</svg>', '<g><script>1</script></g></svg>'))
    const mounting = mountEditor(host, { ...context(file), closed: closed.signal })
    closed.abort()
    await expect(mounting).rejects.toMatchObject({ name: 'AbortError' })
    expect(toasts).not.toHaveBeenCalled()
    expect(host.childElementCount).toBe(0)
    toasts.mockRestore()
    host.remove()
  })
})

/**
 * Selects the topmost layer in the Layers panel and deletes it with the Delete key; the
 * Layers tab loads when it is first shown (svg-editor.md, Inspector tabs).
 */
async function deleteTopLayer(tab: Tab): Promise<void> {
  const tabs = tab.host.querySelectorAll<HTMLButtonElement>('.panel-tab')
  tabs[1]!.click()
  flushSync()
  const row = await vi.waitFor(() => {
    const found = tab.host.querySelector<HTMLElement>('.layer-row')
    if (!found) throw new Error('the Layers tab is still loading')
    return found
  })
  row.click()
  flushSync()
  key(tab, { key: 'Delete' })
}

function undo(tab: Tab): void {
  key(tab, { key: 'z', ctrlKey: true })
}

async function savedProject(tab: Tab): Promise<Project> {
  const saved = await tab.handle.save()
  return readSvgFile(new TextDecoder().decode(saved.bytes), saved.name).project
}

afterEach(() => document.body.replaceChildren())

describe('SVG editor', () => {
  it('svg opens, edits and saves', async () => {
    const tab = await open(svgFile(SOURCE))
    expect(tab.context.onTitle).toHaveBeenCalledWith('drawing.svg')
    expect((await savedProject(tab)).rootIds).toHaveLength(2)

    await deleteTopLayer(tab)
    expect(tab.context.onEdit).toHaveBeenLastCalledWith(1)
    expect(tab.context.onDirty).not.toHaveBeenCalled()
    const saved = await tab.handle.save()
    expect(saved).toMatchObject({
      id: 'drawing.svg',
      name: 'drawing.svg',
      mimeType: 'image/svg+xml',
    })
    const text = new TextDecoder().decode(saved.bytes)
    expect(text).toMatch(/^<svg[\s>]/)
    expect(text).toContain(
      '\n  <metadata>\n    <gladoffice:svg xmlns:gladoffice="https://gladoffice.com/ns/svg/1">\n',
    )
    expect(readSvgFile(text, saved.name).project.rootIds).toHaveLength(1)

    // the shell wrote it: clean again, and the next save is the file on disk
    expect(saved).toMatchObject({ rev: 1 })
    tab.handle.saved?.(saved, 1)
    expect((await tab.handle.save()).bytes).toBe(saved.bytes)
    tab.handle.dispose()
  })

  it('a newer minor opens and asks the shell for Save As', async () => {
    const project = createDefaultProject()
    const text = serializeSvgFile(project).replace(
      '"schema": 1,',
      `"schema": 1,\n  "minor": ${SVG_VERSION.minor + 1},`,
    )
    const tab = await open(svgFile(text))
    expect(tab.context.onTitle).toHaveBeenCalledWith('drawing.svg')
    expect(tab.context.onSaveAsFirst).toHaveBeenCalledOnce()
    expect(tab.context.onImportReport).toHaveBeenCalledWith({
      compat: [],
      items: [],
      newer: { schema: 1, minor: SVG_VERSION.minor + 1 },
    })
    tab.handle.dispose()
  })

  it('a newer major opens its drawing read-only and asks the shell for the newer-file notice', async () => {
    const text = serializeSvgFile(createDefaultProject()).replace('"schema": 1', '"schema": 4')
    const tab = await open(svgFile(text))
    expect(tab.host.querySelector('.gladoffice-svg')).not.toBeNull()
    expect(tab.context.onSaveAsFirst).toHaveBeenCalledOnce()
    expect(tab.context.onNewerFormat).toHaveBeenCalledWith({
      format: 'glad-svg',
      fileSchema: 4,
      appSchema: 1,
    })
    tab.handle.dispose()
  })

  it('an svg opened and saved without edits returns its original bytes', async () => {
    // its copyright comment included (Codex r15 P2.3)
    const file = svgFile(SOURCE.replace('<rect', '<!-- © Ana Löw 2026 --><rect'))
    const tab = await open(file)
    expect((await tab.handle.save()).bytes).toBe(file.bytes)
    // an edit undone holds the file's bytes, at a later revision
    await deleteTopLayer(tab)
    undo(tab)
    const again = await tab.handle.save()
    expect(again).toMatchObject({ bytes: file.bytes, rev: 2 })
    expect(new TextDecoder().decode(again.bytes)).toContain('© Ana Löw 2026')
    tab.handle.dispose()
  })

  it('Ctrl+S with a typed number not yet left saves that number', async () => {
    const file = svgFile(SOURCE)
    const tab = await open(file)
    const width = tab.host.querySelector<HTMLInputElement>('input[aria-label="Width"]')
    expect(width).not.toBeNull()
    width!.focus()
    width!.value = '77'
    width!.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    // the key goes to the focused field, as a keyboard sends it
    let dirtyWhenAsked: unknown
    vi.mocked(tab.context.request!).mockImplementationOnce(() => {
      dirtyWhenAsked = vi.mocked(tab.context.onEdit!).mock.lastCall?.[0] === 1
    })
    width!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }),
    )
    flushSync()
    expect(tab.context.request).toHaveBeenCalledWith('save')
    // the change was reported before the save was asked for
    expect(dirtyWhenAsked).toBe(true)
    // the shell then asks the editor for its bytes
    const saved = await tab.handle.save()
    expect(saved).not.toBe(file)
    expect(readSvgFile(new TextDecoder().decode(saved.bytes), 'drawing.svg').project.width).toBe(77)
    expect(saved).toMatchObject({ rev: 1 })
    // a recovery capture never takes the field from the user
    width!.focus()
    await tab.handle.save({ background: true })
    expect(document.activeElement).toBe(width)
    tab.handle.dispose()
  })

  it('a save asked for in code leaves a number typed and not left out, and it still counts', async () => {
    const file = svgFile(SOURCE)
    const tab = await open(file)
    const width = tab.host.querySelector<HTMLInputElement>('input[aria-label="Width"]')!
    width.focus()
    width.value = '88'
    width.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    // an AI's save or a recovery capture: the draft is not part of the document
    expect((await tab.handle.save({ background: true })).bytes).toBe(file.bytes)
    expect((await tab.handle.save()).bytes).toBe(file.bytes)
    expect(document.activeElement).toBe(width)
    // leaving the field afterwards sends it
    width.blur()
    flushSync()
    expect(tab.context.onEdit).toHaveBeenLastCalledWith(1)
    const saved = await tab.handle.save()
    expect(readSvgFile(new TextDecoder().decode(saved.bytes), 'drawing.svg').project.width).toBe(88)
    tab.handle.dispose()
  })

  it('a recovery capture holds a committed edit and leaves out a pending one', async () => {
    const tab = await open(svgFile(SOURCE))
    const field = (name: string) =>
      tab.host.querySelector<HTMLInputElement>(`input[aria-label="${name}"]`)!
    const type = (input: HTMLInputElement, value: string) => {
      input.focus()
      input.value = value
      input.dispatchEvent(new Event('input', { bubbles: true }))
      flushSync()
    }
    type(field('Height'), '70')
    field('Height').blur()
    flushSync()
    type(field('Width'), '88')
    const read = (file: OfficeFile) =>
      readSvgFile(new TextDecoder().decode(file.bytes), 'drawing.svg').project
    expect(read(await tab.handle.save({ background: true }))).toMatchObject({
      width: 100,
      height: 70,
    })
    // the typed width is still there to send
    expect(document.activeElement).toBe(field('Width'))
    expect(field('Width').value).toBe('88')
    field('Width').blur()
    flushSync()
    expect(read(await tab.handle.save())).toMatchObject({ width: 88, height: 70 })
    tab.handle.dispose()
  })

  it('an animated svg round-trips through save and open', async () => {
    const base = createDefaultProject()
    const [backdrop, group] = base.rootIds
    const scratch = createRect({ id: 'scratch', name: 'Scratch' })
    const project: Project = {
      ...base,
      rootIds: [...base.rootIds, scratch.id],
      nodes: {
        ...base.nodes,
        [scratch.id]: scratch,
        [backdrop!]: {
          ...base.nodes[backdrop!]!,
          name: 'Sky </metadata> ]]> & co',
          visible: false,
        },
        [group!]: { ...base.nodes[group!]!, name: 'Front', locked: true },
      },
      tracks: [
        {
          id: 'slide',
          nodeId: group!,
          property: 'x',
          keyframes: [
            { id: 'k0', time: 0, value: 0, easing: { kind: 'preset', name: 'easeOutBack' } },
            {
              id: 'k1',
              time: 1500,
              value: 120,
              easing: { kind: 'bezier', p1: { x: 0.2, y: 0 }, p2: { x: 0.4, y: 1 } },
            },
          ],
        },
      ],
    }
    const tab = await open(svgFile(serializeSvgFile(project), 'motion.svg'))
    // opened from its metadata, in Animate mode
    expect(tab.host.querySelector('.timeline-dock')).not.toBeNull()

    // deleting the scratch layer forces a fresh save
    await deleteTopLayer(tab)
    const saved = new TextDecoder().decode((await tab.handle.save()).bytes)
    // browsers play it through CSS animations
    expect(saved).toContain('@keyframes')
    const reopened = readSvgFile(saved, 'motion.svg')
    expect(reopened.fromMetadata).toBe(true)
    expect(reopened.project.tracks).toEqual(project.tracks)
    expect(reopened.project.nodes[group!]).toMatchObject({ name: 'Front', locked: true })
    expect(reopened.project.nodes[scratch.id]).toBeUndefined()
    expect(reopened.project.rootIds).toEqual(base.rootIds)
    tab.handle.dispose()

    const again = await open(svgFile(serializeSvgFile(project), 'motion.svg'))
    const restored = await savedProject(again)
    expect(restored.nodes[backdrop!]).toMatchObject({
      name: 'Sky </metadata> ]]> & co',
      visible: false,
    })
    again.handle.dispose()
  })

  it('a save with too many frames to sample says so', async () => {
    const base = createDefaultProject()
    const key = (id: string, time: number, value: number, kind: 'hold' | 'linear') => ({
      id,
      time,
      value,
      easing: { kind },
    })
    // a held move beside a linear turn is written frame by frame
    const project: Project = {
      ...base,
      fps: 60,
      tracks: [
        {
          id: 'move',
          nodeId: base.rootIds[0]!,
          property: 'x',
          keyframes: [key('a', 0, 0, 'hold'), key('b', 2345, 9, 'hold')],
        },
        {
          id: 'turn',
          nodeId: base.rootIds[0]!,
          property: 'rotation',
          keyframes: [key('c', 0, 0, 'linear'), key('d', 2345, 90, 'linear')],
        },
      ],
    }
    // over an hour at 60 fps: the editor itself would not write such a file
    const text = serializeSvgFile({ ...project, duration: 2345 }).replaceAll('2345', '4000000')
    const tab = await open(svgFile(text, 'long.svg'))
    await deleteTopLayer(tab)
    await expect(tab.handle.save()).rejects.toThrow(
      'The animation has too many frames to write out one by one.',
    )
    tab.handle.dispose()
  })

  it('a background recovery capture does not replace the pending save receipt', async () => {
    const tab = await open(svgFile(SOURCE))
    await deleteTopLayer(tab)
    const saving = await tab.handle.save()
    // typed while the shell writes, then captured for recovery
    await deleteTopLayer(tab)
    await tab.handle.save({ background: true })
    tab.handle.saved?.(saving, 1)
    expect((await tab.handle.save()).bytes).not.toBe(saving.bytes)
    // undoing the later edit returns to what is on disk
    undo(tab)
    expect(await tab.handle.save()).toMatchObject({ bytes: saving.bytes, rev: 3 })
    tab.handle.dispose()
  })

  it('an edit made while a save writes is in the next save, after that save completes', async () => {
    // every change is a revision the shell hears, an undo too (docs/spec/shell.md, Save state)
    const tab = await open(svgFile(SOURCE))
    await deleteTopLayer(tab)
    const writing = await tab.handle.save()
    await deleteTopLayer(tab)
    expect(tab.context.onEdit).toHaveBeenLastCalledWith(2)
    tab.handle.saved?.(writing, writing.rev)
    const next = await tab.handle.save()
    expect(next.rev).toBe(2)
    expect((await savedProject(tab)).rootIds).toHaveLength(0)
    tab.handle.dispose()
  })

  it('an undo back to the opened drawing while a save writes is in the next save', async () => {
    const tab = await open(svgFile(SOURCE))
    const before = (await savedProject(tab)).rootIds.length
    await deleteTopLayer(tab)
    const writing = await tab.handle.save()
    undo(tab)
    expect(tab.context.onEdit).toHaveBeenLastCalledWith(2)
    tab.handle.saved?.(writing, writing.rev)
    expect((await savedProject(tab)).rootIds).toHaveLength(before)
    tab.handle.dispose()
  })

  it('a capture reads the committed document before it awaits', async () => {
    const tab = await open(svgFile(SOURCE))
    await deleteTopLayer(tab)
    const capturing = tab.handle.save()
    // an undo right after the capture was asked is in neither its bytes nor its revision
    undo(tab)
    const capture = await capturing
    expect(capture.rev).toBe(1)
    expect(
      readSvgFile(new TextDecoder().decode(capture.bytes), 'drawing.svg').project.rootIds,
    ).toHaveLength(1)
    tab.handle.dispose()
  })

  it('after an entry of the right-click menu the keys are still the drawing’s', async () => {
    const tab = await open(svgFile(SOURCE))
    const layers = () => tab.host.querySelectorAll('.artboard [data-node-id]').length
    const duplicate = async (on: Element) => {
      on.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
      const entry = await vi.waitFor(() => {
        flushSync()
        const found = tab.host.querySelector<HTMLElement>('.layer-context-menu [role="menuitem"]')
        expect(found).not.toBeNull()
        return found!
      })
      // a press gives the entry the focus, and the entry goes with the menu
      entry.focus()
      entry.click()
      flushSync()
      expect(tab.host.querySelector('.layer-context-menu')).toBeNull()
      expect(layers()).toBe(3)
      const undo = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })
      document.activeElement!.dispatchEvent(undo)
      flushSync()
      expect(layers()).toBe(2)
    }
    await duplicate(tab.host.querySelector('.artboard [data-node-id]')!)
    tab.host.querySelectorAll<HTMLButtonElement>('.panel-tab')[1]!.click()
    flushSync()
    await duplicate(
      await vi.waitFor(() => {
        const row = tab.host.querySelector('.layer-row')
        expect(row).not.toBeNull()
        return row!
      }),
    )
    tab.handle.dispose()
    tab.host.remove()
  })

  it('two svg tabs keep separate documents and undo histories', async () => {
    const first = await open(svgFile(SOURCE, 'one.svg'))
    const second = await open(svgFile(SOURCE, 'two.svg'))

    await deleteTopLayer(first)
    expect((await savedProject(first)).rootIds).toHaveLength(1)
    expect((await savedProject(second)).rootIds).toHaveLength(2)
    expect(second.context.onEdit).not.toHaveBeenCalled()

    await deleteTopLayer(second)
    await deleteTopLayer(second)
    expect((await savedProject(second)).rootIds).toHaveLength(0)

    // undo in the first tab leaves the second alone
    undo(first)
    expect((await savedProject(first)).rootIds).toHaveLength(2)
    expect((await savedProject(second)).rootIds).toHaveLength(0)
    expect((await first.handle.save()).bytes).toBe(first.context.file!.bytes)

    undo(second)
    expect((await savedProject(second)).rootIds).toHaveLength(1)
    first.handle.dispose()
    second.handle.dispose()
  })

  it('two svg tabs of one file render no shared ids', async () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50">' +
      '<defs><linearGradient id="g"><stop offset="0" stop-color="#f00"/><stop offset="1" stop-color="#00f"/></linearGradient>' +
      '<radialGradient id="r"><stop offset="0" stop-color="#0f0"/></radialGradient>' +
      '<clipPath id="c"><rect width="20" height="20"/></clipPath></defs>' +
      '<rect id="a" width="30" height="30" fill="url(#g)"/>' +
      '<circle id="b" cx="25" cy="25" r="10" fill="url(#r)" clip-path="url(#c)"/></svg>'
    const tabs = [await open(svgFile(source)), await open(svgFile(source))]

    const ids = [...document.querySelectorAll('[id]')].map((element) => element.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
    // Each tab's references resolve inside that tab.
    for (const tab of tabs) {
      const references = [...tab.host.querySelectorAll('[fill], [clip-path]')]
        .flatMap((element) => [element.getAttribute('fill'), element.getAttribute('clip-path')])
        .map((value) => /^url\(#([^)]+)\)$/.exec(value ?? '')?.[1])
        .filter((id): id is string => Boolean(id))
      expect(references.length).toBeGreaterThanOrEqual(3)
      for (const id of references) expect(tab.host.querySelector(`[id="${id}"]`)).not.toBeNull()
    }
  })

  it('a new document is a blank artboard in Design mode', async () => {
    const tab = await open()
    expect(tab.context.onTitle).toHaveBeenCalledWith('Untitled.svg')
    expect(tab.host.querySelector('.timeline-dock')).toBeNull()
    const saved = await tab.handle.save()
    expect(saved.name).toBe('Untitled.svg')
    expect((await savedProject(tab)).rootIds).toEqual([])
    tab.handle.dispose()
  })

  it('asks the shell to save, save as and open, and keeps the key from the shell', async () => {
    const tab = await open(svgFile(SOURCE))
    expect(key(tab, { key: 's', ctrlKey: true }).defaultPrevented).toBe(true)
    key(tab, { key: 'S', ctrlKey: true, shiftKey: true })
    key(tab, { key: 'o', metaKey: true })
    expect(vi.mocked(tab.context.request!).mock.calls).toEqual([['save'], ['save-as'], ['open']])
    tab.handle.dispose()
  })

  it('the File row has File then quick access, which follows the history and saves', async () => {
    // docs/spec/shell.md, The File row and Quick access
    const tab = await open(svgFile(SOURCE))
    const row = tab.host.querySelector('.gladoffice-file-row')!
    const controls = [...row.children].filter((child) => !child.matches('[popover]'))
    expect(controls[0]!.classList.contains('gladoffice-file-menu')).toBe(true)
    expect(controls[1]!.classList.contains('gladoffice-quick-access')).toBe(true)
    const [saveButton, undoButton, redoButton] = [
      ...controls[1]!.querySelectorAll<HTMLButtonElement>('button'),
    ]
    const states = () => [saveButton!.disabled, undoButton!.disabled, redoButton!.disabled]
    expect(states()).toEqual([true, true, true])

    await deleteTopLayer(tab)
    expect(states()).toEqual([false, false, true])
    undoButton!.click()
    flushSync()
    expect(states()).toEqual([true, true, false])
    expect((await savedProject(tab)).rootIds).toHaveLength(2)
    redoButton!.click()
    flushSync()
    expect(states()).toEqual([false, false, true])
    saveButton!.click()
    expect(vi.mocked(tab.context.request!).mock.calls).toEqual([['save']])
    // the handle steps the same history
    expect(tab.handle.undo!()).toBe(true)
    flushSync()
    expect(tab.handle.undo!()).toBe(false)
    expect(states()).toEqual([true, true, false])
    // no Undo or Redo buttons of the editor's own elsewhere
    expect(tab.host.querySelectorAll('button[aria-label="Undo"]')).toHaveLength(1)
    tab.handle.dispose()
  })

  it('a drawing restored with unsaved edits can be saved before the next edit', async () => {
    const host = document.body.appendChild(document.createElement('div'))
    const ctx = { ...context(svgFile(SOURCE)), unsaved: true }
    const handle = await mountEditor(host, ctx)
    flushSync()
    const save = host.querySelector<HTMLButtonElement>('.gladoffice-quick-access button')!
    expect(save.disabled).toBe(false)
    // the copy is the document: it is saved byte for byte
    const file = (await handle.save())!
    expect(file.bytes).toBe(ctx.file!.bytes)
    handle.saved!(file)
    flushSync()
    expect(save.disabled).toBe(true)
    handle.dispose()
    host.remove()
  })

  it('follows language and theme live', async () => {
    const tab = await open(svgFile(SOURCE))
    const root = tab.host.querySelector<HTMLElement>('.gladoffice-svg')!
    const panelTab = () => {
      flushSync()
      return tab.host.querySelector('.panel-tab')?.textContent
    }
    tab.handle.setTheme?.('dark')
    tab.handle.setLang?.('zh')
    flushSync()
    expect(root.dataset.theme).toBe('dark')
    await vi.waitFor(() => expect(panelTab()).toBe('属性'))
    // the shell's region tag, so the browser picks the same face (svg-editor.md, Language)
    expect(root.lang).toBe('zh-CN')
    tab.handle.setLang?.('de')
    tab.handle.setTheme?.('light')
    flushSync()
    expect(root.dataset.theme).toBe('light')
    await vi.waitFor(() => expect(panelTab()).toBe('Eigenschaften'))
    expect(root.lang).toBe('de-DE')
    tab.handle.dispose()
  })

  it('a slower language fetch never overrides a later switch', async () => {
    const tab = await open(svgFile(SOURCE))
    tab.handle.setLang?.('ar')
    tab.handle.setLang?.('en')
    await vi.dynamicImportSettled()
    await new Promise((resolve) => setTimeout(resolve, 0))
    flushSync()
    expect(tab.host.querySelector('.panel-tab')?.textContent).toBe('Properties')
    tab.handle.dispose()
  })

  it('the export dialog and the shortcuts list load on first use', async () => {
    const tab = await open(svgFile(SOURCE))
    expect(tab.host.querySelector('.export-dialog-backdrop')).toBeNull()
    tab.host.querySelector<HTMLButtonElement>('.export-button')!.click()
    await vi.waitFor(
      () => {
        flushSync()
        expect(tab.host.querySelector('.export-dialog-backdrop')).not.toBeNull()
      },
      { timeout: 30000 },
    )
    expect(tab.host.querySelector('[data-shortcuts-dialog]')).toBeNull()
    key(tab, { key: '?' })
    await vi.waitFor(
      () => {
        flushSync()
        expect(tab.host.querySelector('[data-shortcuts-dialog]')).not.toBeNull()
      },
      { timeout: 30000 },
    )
    tab.handle.dispose()
  })

  it('offers the agent surface only for a shell-minted agent session', async () => {
    const plain = await open(svgFile(SOURCE))
    expect(plain.handle.agent).toBeUndefined()
    plain.handle.dispose()

    const host = document.body.appendChild(document.createElement('div'))
    const handle = await mountEditor(host, {
      ...context(svgFile(SOURCE)),
      agentSessionId: 'session-1',
    })
    flushSync()
    expect(handle.agent).toBeDefined()
    // the editor draws no AI control of its own, whatever the shell says
    handle.setAi?.(true, true)
    flushSync()
    expect(host.querySelector('[class*="agent"], [class*="ai-"]')).toBeNull()
    const inspected = await handle.agent!.inspect({})
    expect(inspected.ok).toBe(true)
    if (inspected.ok) {
      expect(inspected.value.manifest.domain).toBe('svg')
      // pictures follow setAi
      const read = inspected.value.manifest.tools.find((tool) => tool.name === 'svg_read')!
      expect(JSON.stringify(read.inputSchema)).toContain('picture')
      expect(JSON.parse(inspected.value.document).layers).toHaveLength(2)
    }
    handle.dispose()
    expect(await handle.agent!.inspect({})).toMatchObject({ ok: false, code: 'disposed' })
  }, 30_000)

  it('leaves no listener behind once disposed', async () => {
    const tab = await open(svgFile(SOURCE))
    tab.handle.dispose()
    flushSync()
    expect(tab.host.querySelector('.gladoffice-svg')).toBeNull()
    const event = new KeyboardEvent('keydown', {
      key: 's',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    tab.host.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(false)
    expect(tab.context.request).not.toHaveBeenCalled()
  })
})
