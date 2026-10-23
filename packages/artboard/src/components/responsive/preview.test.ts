// SPDX-License-Identifier: Apache-2.0
import { afterEach, describe, expect, it } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument } from '../../utils/factory'
import { clampPreview, presetsFor, preview } from './preview.svelte'

const site = () => ({ ...createDocument({ width: 1440, height: 1024 }), kind: 'site' as const })

afterEach(() => preview.reset())

describe('preview width', () => {
  it('the preview width clamps to 320–1920 and names its breakpoint', () => {
    expect(clampPreview(100)).toBe(320)
    expect(clampPreview(5000)).toBe(1920)
    expect(clampPreview(767.6)).toBe(768)
    editor.loadDoc(site())
    expect(preview.bp).toBe('desktop')
    preview.set(presetsFor('site', 1440)[2]!.width)
    expect([preview.width, preview.bp, preview.active]).toEqual([768, 'tablet', true])
    preview.set(200)
    expect([preview.width, preview.bp]).toEqual([320, 'phone'])
    preview.set(1200)
    expect([preview.width, preview.bp, preview.active]).toEqual([1200, 'desktop', true])
    // the document's own width is no preview
    preview.set(1440)
    expect(preview.active).toBe(false)
  })

  it('an app offers its phone sizes and a tablet, whose override starts at 600 px', () => {
    editor.loadDoc({ ...createDocument({ width: 390, height: 844 }), kind: 'app' })
    expect(preview.presets.map((p) => p.width)).toEqual([360, 390, 430, 768])
    preview.set(360)
    expect([preview.active, preview.bp]).toEqual([true, 'desktop'])
    preview.set(768)
    expect(preview.bp).toBe('tablet')
  })

  it('is offered for websites and apps only', () => {
    editor.loadDoc(createDocument({ width: 1080, height: 1080 }))
    preview.set(768)
    expect(preview.offered).toBe(false)
    expect(preview.active).toBe(false)
    expect(preview.bp).toBe('desktop')
  })
})
