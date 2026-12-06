// SPDX-License-Identifier: Apache-2.0
/**
 * Save As MP3 or Ogg Opus: the bitrate, in a dialog over the editor; null on Cancel
 * (docs/spec/audio.md, Formats). One chunk with its dialog, loaded on use: in the editor's
 * module it weighed on Audio's first open (docs/spec/audio.md, Budgets).
 */
import { mount, unmount } from 'svelte'
import BitrateDialog from './BitrateDialog.svelte'
import type { Key } from './i18n'

export async function askBitrate(
  container: HTMLElement,
  preset: { choices: readonly number[]; name: string },
  value: number,
  t: (key: Key, params?: Record<string, string | number>) => string,
  onProgress?: () => void,
): Promise<number | null> {
  const target = container.querySelector<HTMLElement>('.au-editor') ?? container
  // the shell's capture waits for an answer: the dialog keeps it alive
  const alive = setInterval(() => onProgress?.(), 20_000)
  let view: ReturnType<typeof mount> | undefined
  try {
    return await new Promise<number | null>((done) => {
      view = mount(BitrateDialog, {
        target,
        props: {
          title: t('bitrateTitle', { format: preset.name }),
          label: t('bitrate'),
          choices: preset.choices.map((kbps) => ({ kbps, text: t('kbps', { n: kbps }) })),
          value,
          save: t('save'),
          cancel: t('cancel'),
          close: t('close'),
          done,
        },
      })
    })
  } finally {
    clearInterval(alive)
    if (view) void unmount(view)
    // the keyboard back in the editor
    container.querySelector<HTMLElement>('.au-editor')?.focus()
  }
}
