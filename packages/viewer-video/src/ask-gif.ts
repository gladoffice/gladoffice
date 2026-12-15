// SPDX-License-Identifier: Apache-2.0
/**
 * Save As GIF: the width and frame rate, in a dialog over the viewer; null on Cancel
 * (docs/spec/viewers.md, Video › Save As GIF options). Loaded on its Save As, with gif.ts.
 */
import { mount, unmount } from 'svelte'
import type { GifSettings } from './gif-settings'
import GifDialog from './GifDialog.svelte'
import type { Key } from './i18n'

export async function askGif(
  target: HTMLElement,
  value: GifSettings,
  t: (key: Key, params?: Record<string, string>) => string,
  onProgress?: () => void,
  stop?: AbortSignal,
): Promise<GifSettings | null> {
  // the shell's capture waits for an answer: the dialog keeps it alive
  const alive = setInterval(() => onProgress?.(), 20_000)
  let view: ReturnType<typeof mount> | undefined
  try {
    return await new Promise<GifSettings | null>((done) => {
      // the viewer closing answers Cancel
      stop?.addEventListener('abort', () => done(null), { once: true })
      view = mount(GifDialog, { target, props: { value, t, done } })
    })
  } finally {
    clearInterval(alive)
    if (view) void unmount(view)
    target.querySelector<HTMLElement>('[data-vv-play]')?.focus()
  }
}
