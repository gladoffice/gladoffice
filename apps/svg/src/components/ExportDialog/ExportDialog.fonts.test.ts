// SPDX-License-Identifier: Apache-2.0
// Text in exported SVGs › Embed fonts lists the drawing's families
// (docs/spec/font-embedding.md, 7; docs/spec/svg-editor.md, Text in exported SVGs).
import { fireEvent, render } from '@testing-library/svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EmbedFontRow, FontUse } from '@gladoffice/platform/font-embed'
import { createDefaultProject, createText } from '../../model/factories'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import ExportDialog from './ExportDialog.svelte'

const f = vi.hoisted(() => ({
  uses: [] as FontUse[][],
  prepared: [] as { mode: string; names: readonly string[]; scope?: string }[],
}))

/** The status logic: Inter a GladOffice font, Gill Sans a device font. */
vi.mock('@gladoffice/fonts/embed', () => ({
  fontEmbedRows: async (uses: FontUse[]): Promise<EmbedFontRow[]> => {
    f.uses.push(uses)
    return [
      {
        family: 'Inter',
        status: 'hosted',
        selectable: true,
        checked: true,
        star: false,
        styles: ['regular'],
      },
      {
        family: 'Gill Sans',
        status: 'device',
        selectable: true,
        checked: false,
        star: true,
        styles: ['bold'],
      },
    ]
  },
}))

/** The fonts without fetching: every family not kept as a name is carried. */
vi.mock('../../io/svg-text-export', async (actual) => ({
  ...(await actual<typeof import('../../io/svg-text-export')>()),
  prepareSvgText: async (
    _project: Project,
    mode: string,
    names: readonly string[] = [],
    scope?: string,
  ) => {
    f.prepared.push({ mode, names, ...(scope ? { scope } : {}) })
    return mode === 'embed'
      ? {
          fontCss: ['Inter', 'Gill Sans']
            .filter((family) => !names.includes(family))
            .map((family) => `@font-face{font-family:"${family}"}`)
            .join(''),
          missing: [...names],
        }
      : { outlines: new Map(), missing: [] }
  },
}))

function textProject(): Project {
  const project = { ...createDefaultProject(), id: 'drawing-1', name: 'Logo' }
  const hello = createText({ text: 'Hello', fontFamily: 'Inter, sans-serif' })
  const title = createText({ text: 'Title', fontFamily: '"Gill Sans"', fontWeight: 700 })
  return {
    ...project,
    nodes: { ...project.nodes, [hello.id]: hello, [title.id]: title },
    rootIds: [...project.rootIds, hello.id, title.id],
  }
}

function open(project: Project) {
  const editor = new Editor({
    host: {
      request: () => undefined,
      pickFile: async () => null,
      exportFile: async () => true,
      documentName: () => 'Logo',
    },
  })
  const view = render(ExportDialog, {
    props: { project, currentTime: 0, onClose: () => undefined },
    context: editorContext(editor),
  })
  const tab = (label: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (button) => button.textContent === label,
    )!
  return { ...view, tab }
}

const WAIT = { timeout: 20_000 }

afterEach(() => {
  f.uses = []
  f.prepared = []
  localStorage.removeItem('gladoffice-svg-export-text')
  document.body.replaceChildren()
})

describe('SVG export font list', () => {
  it('the SVG Embed fonts list leaves an unchecked family as a name', async () => {
    const dialog = open(textProject())
    await fireEvent.click(dialog.tab('Static SVG'))
    const row = (family: string) =>
      dialog.container.querySelector<HTMLElement>(
        `.export-font-embed .font-embed-row[data-family="${family}"]`,
      )
    await vi.waitFor(() => expect(row('Gill Sans')).not.toBeNull(), WAIT)
    // the drawing's families with the text each draws, per style
    expect(f.uses[0]).toEqual([
      { family: 'Inter', text: { regular: 'Hello' } },
      { family: 'Gill Sans', text: { bold: 'Title' } },
    ])
    // no switch: the Text choice is the switch
    expect(dialog.container.querySelector('.export-font-embed .font-embed-switch')).toBeNull()
    // the device font is starred, unchecked, and stays a name
    const box = (family: string) => row(family)!.querySelector<HTMLInputElement>('input')!
    expect(box('Inter').checked).toBe(true)
    expect(box('Gill Sans').checked).toBe(false)
    expect(row('Gill Sans')!.querySelector('.font-embed-star')).not.toBeNull()
    const choice = () =>
      dialog.container.querySelector('[role="radiogroup"][aria-label="Text"]')!.textContent
    const preview = () => dialog.container.querySelector('iframe')!.srcdoc
    await vi.waitFor(() => expect(preview()).toContain('font-family:"Inter"'), WAIT)
    expect(preview()).not.toContain('font-family:"Gill Sans"}')
    expect(choice()).toContain(
      'Kept as font names, so other devices may show another font: Gill Sans',
    )

    // checking it embeds it; unchecking Inter keeps Inter as a name
    await fireEvent.click(box('Gill Sans'))
    await fireEvent.click(box('Inter'))
    await vi.waitFor(() => expect(preview()).toContain('font-family:"Gill Sans"'), WAIT)
    expect(f.prepared.at(-1)).toEqual({ mode: 'embed', names: ['Inter'], scope: 'slices' })
    expect(choice()).toContain('Kept as font names, so other devices may show another font: Inter')
    dialog.unmount()

    // remembered for the drawing this session
    const again = open(textProject())
    await fireEvent.click(again.tab('Static SVG'))
    await vi.waitFor(
      () =>
        expect(
          again.container.querySelector<HTMLInputElement>(
            '.export-font-embed .font-embed-row[data-family="Inter"] input',
          )?.checked,
        ).toBe(false),
      WAIT,
    )
    again.unmount()

    // the raster exports and outlines carry every family, whatever the list says
    expect(f.prepared.filter((call) => call.mode !== 'embed').every((c) => !c.names.length)).toBe(
      true,
    )
  }, 30_000)

  it("the SVG export's scope defaults to Used slices and is remembered per drawing", async () => {
    const project = { ...textProject(), id: 'drawing-2' }
    const dialog = open(project)
    await fireEvent.click(dialog.tab('Static SVG'))
    const scopes = (view: typeof dialog) => [
      ...view.container.querySelectorAll<HTMLInputElement>('.export-font-embed .font-scope input'),
    ]
    await vi.waitFor(() => expect(scopes(dialog)).toHaveLength(3), WAIT)
    expect(scopes(dialog).find((input) => input.checked)!.value).toBe('slices')
    await fireEvent.click(scopes(dialog)[2]!)
    await vi.waitFor(() => expect(f.prepared.at(-1)).toMatchObject({ scope: 'characters' }), WAIT)
    dialog.unmount()
    const again = open(project)
    await fireEvent.click(again.tab('Static SVG'))
    await vi.waitFor(() => expect(scopes(again)).toHaveLength(3), WAIT)
    expect(scopes(again).find((input) => input.checked)!.value).toBe('characters')
    again.unmount()
  }, 30_000)
})
