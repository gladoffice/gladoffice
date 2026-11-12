// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Batch convert… (docs/spec/conversions.md, 4): the dialog, with the codecs faked (no
// canvas here); the run itself is tested in batch.test.ts.
import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { unzipSync } from 'fflate'
import { afterEach, describe, expect, it, vi } from 'vitest'

const webp = vi.hoisted(() => ({ yes: true }))
// the progress line as each file starts to be read
const reading = vi.hoisted(() => [] as string[])
vi.mock('../src/convert', async (original) => ({
  ...(await original<typeof import('../src/convert')>()),
  canEncode: async (format: string) => format !== 'webp' || webp.yes,
  decode: async (file: File) => {
    reading.push(document.querySelector('[data-pe-batch-progress]')?.textContent?.trim() ?? 'none')
    const m = /^(\d+)x(\d+)$/.exec(await file.text())
    if (!m) throw new Error('bad')
    const [width, height] = [Number(m[1]), Number(m[2])]
    return {
      pixels: { width, height, data: new Uint8ClampedArray(width * height * 4) },
      type: 'image/png',
    }
  },
  resizePixels: (_p: unknown, width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  }),
  encodeAs: async (p: { width: number; height: number }, format: string, quality?: number) =>
    new Blob([`${format} ${p.width}x${p.height} ${quality ?? '-'}`]),
}))

import BatchDialog from '../src/batch/BatchDialog.svelte'
import { BATCH_ACCEPT } from '../src/batch/batch'
import { en } from '../src/i18n'
import { openBatch } from '../src/batch/open'
import { ACCEPT } from '../src/shell.svelte'

afterEach(() => {
  document.body.innerHTML = ''
  webp.yes = true
})

const ctx = {
  t: (key: keyof typeof en, params?: Record<string, string | number>) =>
    en[key].replace(/\{(\w+)\}/g, (_, k: string) => String(params?.[k] ?? '')),
}

function choose(input: HTMLInputElement, files: File[]) {
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  return fireEvent.change(input)
}

describe('batch dialog', () => {
  it('the batch dialog lists the chosen files and hands one ZIP to the export', async () => {
    expect(BATCH_ACCEPT).toBe(ACCEPT)
    const exportFile = vi.fn(async () => true)
    const close = vi.fn()
    const { container } = render(BatchDialog, { props: { ctx, close, exportFile } })
    const $ = <T extends HTMLElement = HTMLElement>(s: string) => container.querySelector<T>(s)!
    const input = $<HTMLInputElement>('[data-pe-batch-input]')
    expect(input.multiple).toBe(true)
    expect(input.accept).toBe(ACCEPT)
    expect($<HTMLButtonElement>('[data-pe-batch-run]').disabled).toBe(true)

    await choose(input, [
      new File(['40x20'], 'a.png'),
      new File(['10x10'], 'b.png'),
      new File(['x'], 'c.png'),
    ])
    await choose(input, [new File(['8x8'], 'd.png')])
    const names = () =>
      [...container.querySelectorAll('[data-pe-batch-files] .pe-batch-name')].map(
        (n) => n.textContent,
      )
    expect(names()).toEqual(['a.png', 'b.png', 'c.png', 'd.png'])
    await fireEvent.click(container.querySelector('[aria-label="Remove d.png"]')!)
    expect(names()).toEqual(['a.png', 'b.png', 'c.png'])

    // the formats; the quality only where the format has one (and for Keep: compress only)
    await waitFor(() =>
      expect($('[data-pe-batch-format]').querySelectorAll('option')).toHaveLength(8),
    )
    const options = [...$('[data-pe-batch-format]').querySelectorAll('option')].map(
      (o) => o.textContent,
    )
    expect(options).toEqual(['Keep', 'PNG', 'JPEG', 'WebP', 'AVIF', 'TIFF', 'BMP', 'ICO'])
    expect($('[data-pe-batch-quality]')).not.toBeNull()
    await fireEvent.change($('[data-pe-batch-format]'), { target: { value: 'png' } })
    expect($('[data-pe-batch-quality]')).toBeNull()
    await fireEvent.change($('[data-pe-batch-format]'), { target: { value: 'avif' } })
    expect(($('[data-pe-batch-quality]') as HTMLInputElement).value).toBe('60')
    await fireEvent.change($('[data-pe-batch-format]'), { target: { value: 'webp' } })
    expect(($('[data-pe-batch-quality]') as HTMLInputElement).value).toBe('90')

    // resize: none, percent, fit within width × height
    expect($('[data-pe-batch-percent]')).toBeNull()
    await fireEvent.change($('[data-pe-batch-resize]'), { target: { value: 'fit' } })
    await fireEvent.input($('[data-pe-batch-width]'), { target: { value: '20' } })
    await fireEvent.input($('[data-pe-batch-height]'), { target: { value: '20' } })

    await fireEvent.click($('[data-pe-batch-run]'))
    await waitFor(() => expect(exportFile).toHaveBeenCalledTimes(1))
    const [file] = exportFile.mock.calls[0] as unknown as [
      { name: string; bytes: Uint8Array; mimeType: string },
    ]
    expect(file.name).toBe('images.zip')
    expect(file.mimeType).toBe('application/zip')
    const entries = unzipSync(file.bytes)
    expect(Object.keys(entries)).toEqual(['a.webp', 'b.webp'])
    expect(new TextDecoder().decode(entries['a.webp'])).toBe('webp 20x10 90')
    // the unreadable one is listed with its reason; the dialog stays open for it
    await waitFor(() => expect($('[data-pe-batch-skipped]')).not.toBeNull())
    expect($('[data-pe-batch-skipped]').textContent).toContain('c.png')
    expect($('[data-pe-batch-skipped]').textContent).toContain(en.batchUnreadable)
    expect($('[data-pe-batch-progress]').textContent).toBe('3 of 3')
    expect(close).not.toHaveBeenCalled()
  })

  it('WebP is not offered where the browser cannot write it', async () => {
    webp.yes = false
    const { container } = render(BatchDialog, {
      props: { ctx, close: () => {}, exportFile: async () => true },
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    const options = [...container.querySelectorAll('[data-pe-batch-format] option')].map(
      (o) => o.textContent,
    )
    expect(options).toEqual(['Keep', 'PNG', 'JPEG', 'AVIF', 'TIFF', 'BMP', 'ICO'])
  })
  it('the batch dialog opens outside the editor in a modal and closes on Escape', async () => {
    // jsdom has no modal dialogs
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true
    }
    openBatch({ lang: () => 'en', exportFile: async () => true })
    await waitFor(() =>
      expect(document.querySelector('dialog[data-pe-batch-modal]')).not.toBeNull(),
    )
    const dialog = document.querySelector<HTMLDialogElement>('dialog[data-pe-batch-modal]')!
    expect(dialog.open).toBe(true)
    expect(dialog.querySelector('h3')!.textContent).toBe('Batch convert')
    await fireEvent(dialog, new Event('cancel', { cancelable: true }))
    await waitFor(() => expect(document.querySelector('[data-pe-batch-modal]')).toBeNull())
  })

  it("the batch Convert shows each file's progress before that file is read", async () => {
    const exportFile = vi.fn(async () => true)
    const { container } = render(BatchDialog, { props: { ctx, close: vi.fn(), exportFile } })
    await choose(container.querySelector<HTMLInputElement>('[data-pe-batch-input]')!, [
      new File(['4x4'], 'a.png'),
      new File(['2x2'], 'b.png'),
    ])
    reading.length = 0
    const run = container.querySelector<HTMLButtonElement>('[data-pe-batch-run]')!
    await waitFor(() => expect(run.disabled).toBe(false))
    await fireEvent.click(run)
    await waitFor(() => expect(exportFile).toHaveBeenCalledOnce())
    expect(reading).toEqual(['1 of 2', '2 of 2'])
  })
})
