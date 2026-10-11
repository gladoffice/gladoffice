// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Video and audio on the canvas (docs/spec/editors.md, Video and audio).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { mediaUi } from '../../media/playing.svelte'
import { editor } from '../../store/editorStore.svelte'
import type { MediaElement, Page } from '../../types'
import { createDocument } from '../../utils/factory'
import PageRenderer from './PageRenderer.svelte'
import PageThumbnail from './PageThumbnail.svelte'

const clip = {
  id: 'clip',
  type: 'media',
  kind: 'video',
  src: 'data:video/mp4;base64,AAAA',
  mimeType: 'video/mp4',
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  rotation: 0,
  opacity: 1,
} as MediaElement

const apps: ReturnType<typeof mount>[] = []
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  mediaUi.playing = null
  document.body.replaceChildren()
})

function setup(): Page {
  const doc = createDocument({ width: 100, height: 100 })
  doc.pages[0]!.elements = [clip]
  editor.loadDoc(doc)
  return editor.doc.pages[0]!
}
const host = () => document.body.appendChild(document.createElement('div'))

describe('media on the canvas', () => {
  it('the play button plays a clip that is not selected', () => {
    const page = setup()
    const canvas = host()
    apps.push(mount(PageRenderer, { target: canvas, props: { page, width: 100, height: 100 } }))
    flushSync()
    canvas.querySelector<HTMLButtonElement>('[data-media-play]')!.click()
    flushSync()
    expect(editor.selection).toEqual(['clip'])
    expect(canvas.querySelector('video[autoplay]')).not.toBeNull()
  })

  it('a thumbnail never plays the clip the canvas plays', () => {
    const page = setup()
    const canvas = host()
    const thumb = host()
    apps.push(
      mount(PageRenderer, { target: canvas, props: { page, width: 100, height: 100 } }),
      mount(PageThumbnail, {
        target: thumb,
        props: { page, width: 100, height: 100, targetWidth: 50 },
      }),
    )
    flushSync()
    canvas.querySelector<HTMLButtonElement>('[data-media-play]')!.click()
    flushSync()
    expect(canvas.querySelectorAll('video')).toHaveLength(1)
    expect(thumb.querySelector('video, audio')).toBeNull()
  })
})
