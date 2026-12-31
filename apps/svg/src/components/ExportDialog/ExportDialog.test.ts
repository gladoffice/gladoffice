// SPDX-License-Identifier: Apache-2.0
import { fireEvent, render } from '@testing-library/svelte'
import { strFromU8, unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { bone, boneTrack, makeProject, rect } from '../../bones/testing'
import { createDefaultProject, createText } from '../../model/factories'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import ExportDialog from './ExportDialog.svelte'

/** Fake exporters: each export waits until the test settles it, or until it is cancelled. */
const fakes = vi.hoisted(() => {
  class VideoUnsupportedError extends Error {
    readonly key = 'export.video.unsupported'
  }
  class AnimationTooLargeError extends Error {
    readonly key = 'export.animated.tooLarge'
  }
  return {
    VideoUnsupportedError,
    AnimationTooLargeError,
    calls: [] as { kind: string; options: Record<string, unknown> }[],
    settle: null as null | ((outcome: 'done' | Error) => void),
    notice: undefined as string | undefined,
    realtime: false,
    /** no progress until the test settles: the exporter is still preparing */
    silent: false,
    /** whether this browser's canvas writes WebP frames */
    webp: true,
  }
})

vi.mock('@gladoffice/artboard/export/video/webp-probe', () => ({
  canEncodeWebpFrames: async () => fakes.webp,
}))

function fakeRun<T>(
  kind: string,
  options: {
    signal?: AbortSignal
    onProgress?: (frame: number, total: number, realtime: boolean) => void
  },
  result: T,
): Promise<T> {
  fakes.calls.push({ kind, options: options as Record<string, unknown> })
  if (!fakes.silent) options.onProgress?.(1, 3, fakes.realtime)
  return new Promise<T>((resolve, reject) => {
    options.signal?.addEventListener('abort', () =>
      reject(new DOMException('Export cancelled', 'AbortError')),
    )
    fakes.settle = (outcome) => (outcome === 'done' ? resolve(result) : reject(outcome))
  })
}

vi.mock('../../io/video-export', () => ({
  VideoUnsupportedError: fakes.VideoUnsupportedError,
  AnimationTooLargeError: fakes.AnimationTooLargeError,
  exportVideo: (_project: Project, options: { format: string; signal?: AbortSignal }) =>
    fakeRun(options.format, options, {
      bytes: new Uint8Array([1, 2]),
      mimeType: ['gif', 'apng', 'webp'].includes(options.format)
        ? `image/${options.format}`
        : `video/${options.format}`,
      extension: options.format === 'apng' ? 'png' : options.format,
      notice: fakes.notice,
    }),
}))

vi.mock('../../io/frames-export', () => ({
  exportFrameSequence: (_project: Project, options: Record<string, never>) =>
    fakeRun('frames', options, new Uint8Array([0x50, 0x4b])),
}))

// jsdom draws no PNG: the still picture's options are what the dialog asks for
vi.mock('../../io/png-export', async (actual) => ({
  ...(await actual<typeof import('../../io/png-export')>()),
  exportPng: async (_project: Project, options: Record<string, unknown>) => {
    fakes.calls.push({ kind: 'png', options })
    return new Uint8Array([0x89])
  },
}))

/** The fonts and outlines without fetching: what each choice was asked for. */
vi.mock('../../io/svg-text-export', async (actual) => ({
  ...(await actual<typeof import('../../io/svg-text-export')>()),
  prepareSvgText: async (_project: Project, mode: string) =>
    mode === 'embed'
      ? { fontCss: '@font-face{font-family:"Inter"}', missing: ['Device Font'] }
      : { outlines: new Map(), missing: [] },
}))

const MEDIA_TABS = [
  'Video (MP4)',
  'Video (WebM)',
  'Animated GIF',
  'Animated PNG (APNG)',
  'Animated WebP',
  'Frame sequence (ZIP)',
]

function animatedProject(): Project {
  const project = { ...createDefaultProject(), name: 'Logo' }
  return {
    ...project,
    tracks: [
      {
        id: 'fade',
        nodeId: project.rootIds[0]!,
        property: 'opacity',
        keyframes: [
          { id: 'a', time: 0, value: 1, easing: { kind: 'linear' } },
          { id: 'b', time: 1000, value: 0, easing: { kind: 'linear' } },
        ],
      },
    ],
  }
}

/** An animated drawing with one text layer. */
function textProject(): Project {
  const project = animatedProject()
  const text = createText({ text: 'Hello', fontFamily: 'Inter' })
  return {
    ...project,
    nodes: { ...project.nodes, [text.id]: text },
    rootIds: [...project.rootIds, text.id],
  }
}

function open(project: Project, documentName: string | null = 'Logo') {
  const exportFile = vi.fn(async () => true)
  const onBusy = vi.fn()
  const editor = new Editor({
    host: {
      request: () => undefined,
      pickFile: async () => null,
      exportFile,
      onBusy,
      documentName: () => documentName ?? undefined,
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
  const status = () => view.container.querySelector('.export-dialog-status')!.textContent
  const button = (label: string) =>
    [...view.container.querySelectorAll<HTMLButtonElement>('footer button')].find(
      (element) => element.textContent === label,
    )
  const filename = () =>
    view.container.querySelector<HTMLInputElement>('.export-filename-field input')!.value
  return { ...view, editor, exportFile, onBusy, tab, status, button, filename }
}

/** Loaded machines make the lazily loaded exporters slow to arrive. */
const WAIT = { timeout: 20_000 }
const SLOW = 30_000

it('Tab stays in the dialog and its close gives the focus back to the opener', async () => {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const { container, unmount } = open(createDefaultProject())
  // `*`: jsdom lists a selector list's matches group by group, not in document order
  const controls = [...container.querySelectorAll<HTMLElement>('*')].filter(
    (el) => el.matches(':is(button, input):not(:disabled)') && el.tabIndex >= 0,
  )
  controls.at(-1)!.focus()
  await fireEvent.keyDown(controls.at(-1)!, { key: 'Tab' })
  expect(document.activeElement).toBe(controls[0])
  await fireEvent.keyDown(controls[0]!, { key: 'Tab', shiftKey: true })
  expect(document.activeElement).toBe(controls.at(-1))
  unmount()
  expect(document.activeElement).toBe(opener)
  opener.remove()
})

beforeEach(() => {
  fakes.calls = []
  fakes.settle = null
  fakes.notice = undefined
  fakes.realtime = false
  fakes.silent = false
  fakes.webp = true
})

/** the dialog once it knows whether the browser writes WebP frames */
async function opened(...args: Parameters<typeof open>) {
  const dialog = open(...args)
  await vi.waitFor(() => expect(dialog.tab('Animated WebP') !== undefined).toBe(fakes.webp), WAIT)
  return dialog
}

describe('ExportDialog', () => {
  it('export tabs run SVG, PNG, then the animated formats, and say why video is off', async () => {
    const still = await opened(createDefaultProject())
    const tabs = [...still.container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)
    expect(tabs).toEqual([
      'Static SVG',
      'PNG',
      'PDF',
      'Animated SVG',
      'Optimized SVG',
      'Lottie',
      'dotLottie',
      ...MEDIA_TABS,
    ])
    const reason = 'Add animation to export video or GIF.'
    expect(MEDIA_TABS.map((label) => still.tab(label).title)).toEqual(MEDIA_TABS.map(() => reason))
    expect(still.container.querySelector('.export-dialog-reason')!.textContent).toBe(reason)
    still.unmount()

    const moving = open(animatedProject())
    expect(moving.tab('Animated GIF').title).toBe('')
    expect(moving.container.querySelector('.export-dialog-reason')).toBeNull()
  })

  it('export options that do not apply are hidden', async () => {
    const dialog = open(animatedProject())
    const loop = () => dialog.container.querySelector('.export-loop-option')
    await fireEvent.click(dialog.tab('Static SVG'))
    expect(loop()).toBeNull()
    expect(dialog.button('Copy to clipboard')).toBeDefined()
    await fireEvent.click(dialog.tab('Animated SVG'))
    expect(loop()).not.toBeNull()
    await fireEvent.click(dialog.tab('Lottie'))
    expect(loop()).toBeNull()
    await fireEvent.click(dialog.tab('PNG'))
    expect(dialog.button('Copy to clipboard')).toBeUndefined()
    await fireEvent.click(dialog.tab('Animated GIF'))
    expect(dialog.button('Copy to clipboard')).toBeUndefined()
  })

  it("the export file name is the tab's name, with -animated for the animated SVG", async () => {
    const dialog = open(animatedProject())
    // Animate opens on the animated SVG
    expect(dialog.filename()).toBe('Logo-animated.svg')
    await fireEvent.click(dialog.tab('Static SVG'))
    expect(dialog.filename()).toBe('Logo.svg')
    await fireEvent.click(dialog.tab('Animated SVG'))
    expect(dialog.filename()).toBe('Logo-animated.svg')
    await fireEvent.click(dialog.tab('Lottie'))
    expect(dialog.filename()).toBe('Logo.json')
    dialog.unmount()

    // a new drawing is named as its tab
    const untitled = open(createDefaultProject(), null)
    await fireEvent.click(untitled.tab('Static SVG'))
    expect(untitled.filename()).toBe('Untitled SVG.svg')
  })

  it(
    'the text choice shows only for the SVG tabs and is remembered',
    async () => {
      localStorage.removeItem('gladoffice.svg.exportText')
      const plain = open(animatedProject())
      expect(plain.container.querySelector('[aria-label="Text"]')).toBeNull()
      plain.unmount()

      const dialog = open(textProject())
      const choice = () => dialog.container.querySelector('[role="radiogroup"][aria-label="Text"]')
      const radios = () =>
        [...choice()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((radio) => [
          radio.closest('label')!.querySelector('strong')!.textContent,
          radio.checked,
        ])
      expect(radios()).toEqual([
        ['Embed fonts', true],
        ['Convert to outlines', false],
        ['Font names only', false],
      ])
      // Embed fonts: the fonts in the preview, the family it cannot carry named
      await vi.waitFor(
        () => expect(dialog.container.querySelector('iframe')!.srcdoc).toContain('@font-face'),
        WAIT,
      )
      expect(choice()!.textContent).toContain(
        'Kept as font names, so other devices may show another font: Device Font',
      )
      await fireEvent.click(dialog.tab('Static SVG'))
      expect(choice()).not.toBeNull()
      for (const other of ['PNG', 'Lottie', 'Animated GIF']) {
        await fireEvent.click(dialog.tab(other))
        expect(choice()).toBeNull()
      }
      await fireEvent.click(dialog.tab('Static SVG'))
      const outline = choice()!.querySelectorAll<HTMLInputElement>('input')[1]!
      await fireEvent.click(outline)
      expect(localStorage.getItem('gladoffice.svg.exportText')).toBe('outline')
      dialog.unmount()

      const again = open(textProject())
      expect(
        [...again.container.querySelectorAll<HTMLInputElement>('[aria-label="Text"] input')].map(
          (radio) => radio.checked,
        ),
      ).toEqual([false, true, false])
      localStorage.removeItem('gladoffice.svg.exportText')
    },
    SLOW,
  )

  it(
    'raster exports carry the embedded fonts',
    async () => {
      localStorage.setItem('gladoffice.svg.exportText', 'names')
      for (const tab of [...MEDIA_TABS, 'PNG']) {
        fakes.calls = []
        const dialog = await opened(textProject())
        await fireEvent.click(dialog.tab(tab))
        await fireEvent.click(dialog.button('Download')!)
        await vi.waitFor(() => expect(fakes.calls, tab).toHaveLength(1), WAIT)
        expect(fakes.calls[0]!.options.text, tab).toEqual(
          expect.objectContaining({ fontCss: '@font-face{font-family:"Inter"}' }),
        )
        fakes.settle?.('done')
        dialog.unmount()
      }
      localStorage.removeItem('gladoffice.svg.exportText')
    },
    SLOW,
  )

  it(
    'the dotLottie tab saves a .lottie with the Lottie warnings',
    async () => {
      const dialog = open(textProject())
      await fireEvent.click(dialog.tab('Lottie'))
      const warnings = () =>
        [...dialog.container.querySelectorAll('.export-warning-list li')].map(
          (item) => item.textContent,
        )
      const lottieWarnings = warnings()
      expect(lottieWarnings.length).toBeGreaterThan(0)
      await fireEvent.click(dialog.tab('dotLottie'))
      expect(dialog.filename()).toBe('Logo.lottie')
      expect(warnings()).toEqual(lottieWarnings)
      expect(dialog.button('Copy to clipboard')).toBeUndefined()
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledOnce(), WAIT)
      const [file] = dialog.exportFile.mock.calls[0] as unknown as [
        { name: string; mimeType: string; bytes: Uint8Array },
      ]
      expect(file.name).toBe('Logo.lottie')
      expect(file.mimeType).toBe('application/zip')
      const files = unzipSync(file.bytes)
      expect(JSON.parse(strFromU8(files['manifest.json']!))).toMatchObject({
        animations: [{ id: 'Logo' }],
      })
      expect(JSON.parse(strFromU8(files['animations/Logo.json']!))).toMatchObject({ nm: 'Logo' })
    },
    SLOW,
  )

  it('the export preview runs no script', () => {
    const dialog = open(animatedProject())
    const frame = dialog.container.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('')
    expect(frame.getAttribute('srcdoc')).not.toMatch(/<script/i)
  })

  it(
    'a frame export says Preparing until its first frame',
    async () => {
      fakes.silent = true
      const dialog = open(animatedProject())
      await fireEvent.click(dialog.tab('Animated GIF'))
      await fireEvent.click(dialog.button('Download')!)
      expect(dialog.status()).toBe('Preparing…')
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      expect(dialog.status()).toBe('Preparing…')
      await fireEvent.click(dialog.button('Cancel')!)
      await vi.waitFor(() => expect(dialog.button('Download')).toBeDefined(), WAIT)
    },
    SLOW,
  )

  it(
    'the PDF tab saves a PDF through the shell',
    async () => {
      const dialog = open(textProject())
      await fireEvent.click(dialog.tab('PDF'))
      expect(dialog.filename()).toBe('Logo.pdf')
      // no Copy for a binary file
      expect(dialog.button('Copy to clipboard')).toBeUndefined()
      await fireEvent.click(
        dialog.container.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!,
      )
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledOnce(), WAIT)
      const [file] = dialog.exportFile.mock.calls[0] as unknown as [
        { name: string; mimeType: string; bytes: Uint8Array },
      ]
      expect(file.name).toBe('Logo.pdf')
      expect(file.mimeType).toBe('application/pdf')
      expect(new TextDecoder().decode(file.bytes.subarray(0, 5))).toBe('%PDF-')
    },
    SLOW,
  )

  it(
    'the PDF tab shows the size of the PDF it saves',
    async () => {
      const dialog = open(textProject())
      await fireEvent.click(dialog.tab('PDF'))
      const size = () => dialog.container.querySelector('.export-file-meta output')!.textContent
      await vi.waitFor(() => expect(size()).not.toBe('Preparing…'), WAIT)
      await fireEvent.click(
        dialog.container.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!,
      )
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledOnce(), WAIT)
      const [file] = dialog.exportFile.mock.calls[0] as unknown as [{ bytes: Uint8Array }]
      expect(size()).toBe(`${(file.bytes.length / 1024).toFixed(1)} KB`)
    },
    SLOW,
  )

  it('the tab is busy while a video is written', async () => {
    const dialog = open(animatedProject())
    await fireEvent.click(dialog.tab('Video (MP4)'))
    await fireEvent.click(
      dialog.container.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!,
    )
    await vi.waitFor(() => expect(fakes.settle).not.toBeNull())
    expect(dialog.onBusy.mock.calls).toEqual([['Preparing…']])
    fakes.settle!('done')
    await vi.waitFor(() => expect(dialog.onBusy).toHaveBeenLastCalledWith(null))
    expect(dialog.exportFile).toHaveBeenCalledOnce()
  })

  it('a drawing still being imported, or whose import failed, is not saved or copied blank', async () => {
    const writeText = vi.fn(async () => undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    fakes.calls.length = 0
    for (const [tab, action] of [
      ['Static SVG', 'Download'],
      ['Static SVG', 'Copy to clipboard'],
      ['Animated GIF', 'Download'],
    ] as const) {
      const failed = open(textProject())
      failed.editor.host.imported = () => Promise.reject(new Error('locked'))
      await fireEvent.click(failed.tab(tab))
      await fireEvent.click(failed.button(action)!)
      await vi.waitFor(() => expect(failed.status()).toMatch(/^Unable to/), WAIT)
      expect(failed.exportFile).not.toHaveBeenCalled()
      failed.unmount()
    }
    expect(fakes.calls).toEqual([])
    expect(writeText).not.toHaveBeenCalled()
    // once it is there, the imported drawing is what is written
    const view = open(textProject())
    let ready!: () => void
    view.editor.host.imported = () => new Promise<void>((resolve) => (ready = resolve))
    await fireEvent.click(view.tab('Static SVG'))
    await fireEvent.click(view.button('Download')!)
    await view.rerender({ project: { ...textProject(), width: 123 } })
    expect(view.exportFile).not.toHaveBeenCalled()
    ready()
    await vi.waitFor(() => expect(view.exportFile).toHaveBeenCalledOnce(), WAIT)
    const [file] = view.exportFile.mock.calls[0] as unknown as [{ bytes: Uint8Array }]
    expect(new TextDecoder().decode(file.bytes)).toContain('width="123"')
  })

  it('an animation with too many frames to sample says so instead of closing the dialog', async () => {
    // a bone that aims at a moving one is written frame by frame
    const long: Project = {
      ...makeProject({
        bones: [bone('arm', null, 0, 0, 0, 50), bone('aim', null, 90, 0)],
        nodes: [rect('part', {}, 'arm')],
        tracks: [
          boneTrack('aim', 'y', [
            [0, 0],
            [4_000_000, 90],
          ]),
        ],
        ik: [{ id: 'ik', name: 'Aim', boneIds: ['arm'], targetId: 'aim', bend: 1 }],
      }),
      fps: 60,
      duration: 4_000_000,
    }
    const view = open(long)
    const message = 'The animation has too many frames to write out one by one.'
    for (const label of ['Animated SVG', 'Lottie', 'Animated SVG']) {
      await fireEvent.click(view.tab(label))
      expect(view.status()).toContain(message)
      await fireEvent.click(view.button('Download')!)
      await vi.waitFor(() => expect(view.button('Download')!.disabled).toBe(false))
      expect(view.status()).toContain(message)
    }
    expect(view.exportFile).not.toHaveBeenCalled()
    await fireEvent.click(view.button('Copy to clipboard')!)
    await fireEvent.click(view.tab('Optimized SVG'))
    await vi.waitFor(() => expect(view.status()).toContain(message), WAIT)
    // the frame at the playhead is still there to save
    await fireEvent.click(view.tab('PNG'))
    expect(view.status()).toBe('')
  })

  it('saves an export through the shell', async () => {
    const exportFile = vi.fn(async () => true)
    const editor = new Editor({
      host: {
        request: () => undefined,
        pickFile: async () => null,
        exportFile,
        documentName: () => 'Logo',
      },
    })
    const project = createDefaultProject()
    const { container } = render(ExportDialog, {
      props: { project, currentTime: 0, onClose: () => undefined },
      context: editorContext(editor),
    })

    await fireEvent.click(container.querySelector<HTMLButtonElement>('.gladoffice-dialog-primary')!)
    await vi.waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
    const [file] = exportFile.mock.calls[0] as unknown as [
      { name: string; mimeType: string; bytes: Uint8Array },
    ]
    expect(file.name).toBe('Logo-animated.svg')
    expect(file.mimeType).toBe('image/svg+xml')
    expect(new TextDecoder().decode(file.bytes)).toMatch(/^<svg[\s>]/)
    expect(new TextDecoder().decode(file.bytes)).not.toContain('gladoffice')
  })

  it(
    'the dialog offers video, GIF and frame sequence for an animated document',
    async () => {
      const still = await opened(createDefaultProject())
      // a document without animation shows them disabled, never hidden
      expect(MEDIA_TABS.map((label) => still.tab(label).disabled)).toEqual(
        MEDIA_TABS.map(() => true),
      )
      still.unmount()

      const dialog = await opened(animatedProject())
      expect(MEDIA_TABS.map((label) => dialog.tab(label).disabled)).toEqual(
        MEDIA_TABS.map(() => false),
      )
      await fireEvent.click(dialog.tab('Video (MP4)'))
      // the PNG options plus frames per second, the project's by default
      const fps = dialog.container.querySelector<HTMLInputElement>('input[type="number"]')!
      expect(fps.value).toBe('30')
      expect(dialog.container.querySelector('[role="combobox"]')).not.toBeNull()
      expect(dialog.container.querySelectorAll('[role="radio"]')).toHaveLength(3)
      expect(dialog.container.querySelector<HTMLInputElement>('input[type="text"]')!.value).toBe(
        'Logo.mp4',
      )

      // a frame sequence saves its ZIP through the shell, at the chosen rate and scale
      await fireEvent.click(dialog.tab('Frame sequence (ZIP)'))
      await fireEvent.click(dialog.container.querySelectorAll<HTMLElement>('[role="radio"]')[1]!)
      await fireEvent.input(fps, { target: { value: '12' } })
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      expect(fakes.calls[0]).toMatchObject({
        kind: 'frames',
        options: { fps: 12, scale: 2, name: 'Logo' },
      })
      fakes.settle!('done')
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledOnce(), WAIT)
      expect(dialog.exportFile.mock.calls[0]).toEqual([
        { name: 'Logo.zip', mimeType: 'application/zip', bytes: new Uint8Array([0x50, 0x4b]) },
      ])

      // a video written in the other container says so in a toast after saving
      fakes.notice = 'export.video.fallbackWebm'
      fakes.settle = null
      const toasts = vi.spyOn(dialog.editor, 'showToasts')
      await fireEvent.click(dialog.tab('Video (MP4)'))
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      expect(fakes.calls[1]).toMatchObject({ kind: 'mp4', options: { background: '#f2f4f8' } })
      fakes.settle!('done')
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledTimes(2), WAIT)
      expect(dialog.exportFile.mock.calls[1]).toEqual([
        expect.objectContaining({ name: 'Logo.mp4', mimeType: 'video/mp4' }),
      ])
      expect(toasts.mock.calls).toEqual([[[{ key: 'export.video.fallbackWebm' }], 'info']])
    },
    SLOW,
  )

  it(
    'APNG and animated WebP save beside GIF with its options, transparency kept',
    async () => {
      const dialog = await opened(animatedProject())
      await fireEvent.click(dialog.tab('Animated PNG (APNG)'))
      // named apart from the still PNG; the GIF's size, ground and frame rate options
      expect(dialog.filename()).toBe('Logo-animated.png')
      expect(dialog.container.querySelectorAll('[role="radio"]')).toHaveLength(3)
      expect(dialog.container.querySelector('[role="combobox"]')).not.toBeNull()
      const fps = dialog.container.querySelector<HTMLInputElement>('input[type="number"]')!
      await fireEvent.input(fps, { target: { value: '12' } })
      await fireEvent.click(dialog.container.querySelectorAll<HTMLElement>('[role="radio"]')[1]!)
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      expect(fakes.calls[0]).toMatchObject({ kind: 'apng', options: { fps: 12, scale: 2 } })
      fakes.settle!('done')
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledOnce(), WAIT)
      expect(dialog.exportFile.mock.calls[0]).toEqual([
        expect.objectContaining({ name: 'Logo-animated.png', mimeType: 'image/apng' }),
      ])

      // Transparent reaches the exporter as no ground (a GIF or video draws it white)
      fakes.settle = null
      await fireEvent.click(dialog.tab('Animated WebP'))
      expect(dialog.filename()).toBe('Logo.webp')
      await fireEvent.click(dialog.container.querySelector<HTMLElement>('[role="combobox"]')!)
      await fireEvent.click(
        [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
          (option) => option.textContent?.trim() === 'Transparent',
        )!,
      )
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      expect(fakes.calls[1]).toMatchObject({ kind: 'webp', options: { background: null } })
      fakes.settle!('done')
      await vi.waitFor(() => expect(dialog.exportFile).toHaveBeenCalledTimes(2), WAIT)
      expect(dialog.exportFile.mock.calls[1]).toEqual([
        expect.objectContaining({ name: 'Logo.webp', mimeType: 'image/webp' }),
      ])
    },
    SLOW,
  )

  it('a browser that writes no WebP frames is not offered the WebP tab', async () => {
    fakes.webp = false
    const dialog = await opened(animatedProject())
    expect(dialog.tab('Animated PNG (APNG)')).toBeDefined()
    expect(dialog.tab('Animated WebP')).toBeUndefined()
  })

  it(
    'export shows frame progress and Cancel saves nothing',
    async () => {
      const dialog = open(animatedProject())
      await fireEvent.click(dialog.tab('Animated GIF'))
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(dialog.status()).toBe('Frame 1 of 3'), WAIT)
      expect(dialog.button('Download')).toBeUndefined()
      expect(dialog.tab('PNG').disabled).toBe(true)

      await fireEvent.click(dialog.button('Cancel')!)
      await vi.waitFor(() => expect(dialog.button('Download')).toBeDefined(), WAIT)
      expect(dialog.status()).toBe('')
      expect(dialog.exportFile).not.toHaveBeenCalled()

      // MediaRecorder records on the wall clock: the progress line says so
      fakes.realtime = true
      await fireEvent.click(dialog.tab('Video (WebM)'))
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(
        () => expect(dialog.status()).toBe('Recording in real time, frame 1 of 3'),
        WAIT,
      )
      await fireEvent.click(dialog.button('Cancel')!)
      await vi.waitFor(() => expect(dialog.button('Download')).toBeDefined(), WAIT)
      expect(dialog.exportFile).not.toHaveBeenCalled()
    },
    SLOW,
  )

  it(
    'an APNG or WebP too large to hold says so and saves nothing',
    async () => {
      const dialog = await opened(animatedProject())
      await fireEvent.click(dialog.tab('Animated WebP'))
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      fakes.settle!(new fakes.AnimationTooLargeError('too large'))
      await vi.waitFor(() => expect(dialog.status()).toMatch(/^This animation is too large/), WAIT)
      expect(dialog.exportFile).not.toHaveBeenCalled()
    },
    SLOW,
  )

  it(
    'an unsupported browser shows the message',
    async () => {
      const dialog = open(animatedProject())
      await fireEvent.click(dialog.tab('Video (WebM)'))
      await fireEvent.click(dialog.button('Download')!)
      await vi.waitFor(() => expect(fakes.settle).not.toBeNull(), WAIT)
      fakes.settle!(new fakes.VideoUnsupportedError('no video'))
      await vi.waitFor(
        () =>
          expect(dialog.status()).toBe(
            'This browser cannot export video. Use a recent Chrome, Edge, Firefox or Safari.',
          ),
        WAIT,
      )
      expect(dialog.exportFile).not.toHaveBeenCalled()
    },
    SLOW,
  )
})

/** The declarations a selector ends up with in the editor stylesheet (later blocks win). */
function declarations(selector: string): Record<string, string> {
  const file = resolve(dirname(fileURLToPath(import.meta.url)), '../../styles/global.css')
  const css = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const result: Record<string, string> = {}
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors!.split(',').some((item) => item.trim() === selector)) continue
    for (const declaration of body!.split(';')) {
      const colon = declaration.indexOf(':')
      if (colon > 0)
        result[declaration.slice(0, colon).trim()] = declaration.slice(colon + 1).trim()
    }
  }
  return result
}

describe('ExportDialog layout', () => {
  it('the export dialog fits the window with its footer in sight', () => {
    // docs/spec/svg-editor.md, Editing and animation: Fits a laptop
    const backdrop = declarations('.gladoffice-svg .export-dialog-backdrop')
    expect(backdrop).toMatchObject({ 'place-items': 'center', padding: 'var(--space-5)' })
    const dialog = declarations('.gladoffice-svg .export-dialog')
    expect(dialog['max-height']).toContain('calc(100dvh - 32px)')
    expect(dialog['min-height']).toBeUndefined()
    // header, tabs (one row or more), the body takes what is left and scrolls, the footer keeps its height
    expect(dialog['grid-template-rows']).toBe('auto auto minmax(0, 1fr) auto')
    expect(declarations('.gladoffice-svg .export-dialog-body').overflow).toBe('auto')
  })
})
