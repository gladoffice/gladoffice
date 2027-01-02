// SPDX-License-Identifier: Apache-2.0
import { UnsupportedCapabilityError } from './errors'
import type { OfficeFile, OpenOptions, PickerType } from './types'

export function browserId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  if (!globalThis.crypto?.getRandomValues)
    throw new UnsupportedCapabilityError('Secure file identifiers')
  return Array.from(globalThis.crypto.getRandomValues(new Uint8Array(24)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

const mimeTypes: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  docm: 'application/vnd.ms-word.document.macroEnabled.12',
  dotx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template',
  dotm: 'application/vnd.ms-word.template.macroEnabled.12',
  doc: 'application/msword',
  odt: 'application/vnd.oasis.opendocument.text',
  rtf: 'application/rtf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ppt: 'application/vnd.ms-powerpoint',
  odp: 'application/vnd.oasis.opendocument.presentation',
  pdf: 'application/pdf',
  glad: 'application/vnd.gladoffice.design+zip',
  // the format's name before GladOffice (docs/spec/editors.md, Design)
  md: 'text/markdown',
  markdown: 'text/markdown',
  html: 'text/html',
  htm: 'text/html',
  txt: 'text/plain',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  webp: 'image/webp',
  gladmusic: 'application/vnd.gladoffice.music+json',
  gladsound: 'application/vnd.gladoffice.sound+json',
  wav: 'audio/wav',
  musicxml: 'application/vnd.recordare.musicxml+xml',
  mxl: 'application/vnd.recordare.musicxml',
  mscz: 'application/x-musescore',
  mscx: 'application/x-musescore+xml',
  mid: 'audio/midi',
  midi: 'audio/midi',
  abc: 'text/vnd.abc',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  flac: 'audio/flac',
}
export function mimeTypeForName(name: string): string {
  return mimeTypes[name.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'
}
export function pickerTypes(accept?: string[]): PickerType[] | undefined {
  if (!accept?.length) return undefined
  const types: Record<string, string[]> = {}
  for (const entry of accept) {
    if (/^\.[a-zA-Z0-9]{1,16}$/.test(entry)) {
      const mime = mimeTypeForName(entry)
      ;(types[mime] ??= []).push(entry)
    } else if (/^[a-zA-Z0-9][\w.+-]*\/[a-zA-Z0-9*][\w.+*-]*$/.test(entry)) {
      // A MIME-only picker type is legal; extension lists are optional restrictions.
      types[entry] ??= []
    } else throw new TypeError(`Unsupported file accept pattern: ${entry}`)
  }
  return [{ description: 'Files', accept: types }]
}

/**
 * The files picked, none when the picker is cancelled. The window's focus says nothing: a
 * phone's cloud file may arrive long after the window has it back.
 */
export function inputFiles(options: OpenOptions = {}): Promise<File[]> {
  if (typeof document === 'undefined')
    return Promise.reject(new UnsupportedCapabilityError('File picker'))
  return new Promise((resolve, reject) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = options.multiple ?? false
    input.accept = options.accept?.join(',') ?? ''
    input.style.display = 'none'
    document.body.append(input)
    const finish = (files: File[]) => {
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])), { once: true })
    input.addEventListener('cancel', () => finish([]), { once: true })
    try {
      input.click()
    } catch (error) {
      input.remove()
      reject(error)
    }
  })
}

export function safeDownloadName(name: string): string {
  return (
    Array.from(name, (char) =>
      char === '/' || char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127
        ? '_'
        : char,
    )
      .join('')
      .trim() || 'Untitled'
  )
}

/** A successful click only starts a download. It does not prove the user saved the file. */
export async function downloadFile(
  file: Pick<OfficeFile, 'name' | 'mimeType' | 'bytes'>,
): Promise<void> {
  if (typeof document === 'undefined' || !URL.createObjectURL)
    throw new UnsupportedCapabilityError('File download')
  // the Blob is the copy: a file may be half a gigabyte
  const bytes = file.bytes as Uint8Array<ArrayBuffer>
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = safeDownloadName(file.name)
  anchor.style.display = 'none'
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    // WebKit may consume the URL asynchronously after the click returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
}
