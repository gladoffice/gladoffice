// SPDX-License-Identifier: Apache-2.0
/**
 * Edit in the Audio editor (docs/spec/audio.md, Linked tabs): an audio clip of the design,
 * background music or any other sound, opened as its own bytes in a linked Audio tab whose
 * Save replaces the clip's bytes and type in one undo step, keeping everything else (name,
 * place, volume, loop, effect, `music` record). Loaded when first used.
 */
import type { EditorContext } from '@gladoffice/platform'
import { t } from '../i18n'
import { editor, findElement } from '../store/editorStore.svelte'
import type { MediaElement } from '../types'
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { blobOf } from '@gladoffice/platform/base64'
import { elementById } from './linked'

/** the file extension of a clip's type, as the Audio editor opens it */
const EXTENSIONS: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/ogg': 'ogg',
  'audio/opus': 'opus',
  // the sound of an audio-only video file (media/import.ts): its container's own extension,
  // which the shell routes to the Audio editor
  'audio/quicktime': 'mov',
  'audio/webm': 'webm',
}

const clipById = (id: string): MediaElement | undefined => {
  const found = elementById(id)
  return found?.type === 'media' && found.kind === 'audio' ? found : undefined
}

export async function openLinkedAudio(
  openLinked: NonNullable<EditorContext['openLinked']>,
  id: string,
): Promise<void> {
  const clip = clipById(id)
  if (!clip?.src) return
  const blob = await blobOf(clip.src)
  const mimeType = clip.mimeType || blob.type
  const label = clip.music?.name ?? clip.name ?? t('Audio')
  const extension = EXTENSIONS[mimeType] ?? mimeType.split('/')[1] ?? 'wav'
  openLinked(
    {
      id: crypto.randomUUID(),
      name: `${label}.${extension}`,
      bytes: new Uint8Array(await blob.arrayBuffer()),
      mimeType,
      lastModified: Date.now(),
    },
    {
      label,
      async save(file) {
        if (!clipById(id)) return 'gone'
        const type = file.mimeType || mimeType
        const src = bytesToDataUrl(file.bytes, type)
        editor.mapDocument((doc) => {
          for (const page of doc.pages) {
            const target = findElement(page, id)
            if (target?.type === 'media') {
              target.src = src
              target.mimeType = type
            }
          }
        })
        return 'saved'
      },
    },
  )
}
