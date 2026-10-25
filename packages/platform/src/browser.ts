// SPDX-License-Identifier: Apache-2.0
import { UnsupportedCapabilityError } from './errors'
import type { OfficeFile, OpenOptions, PickerType } from './types'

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
  glad: 'application/vnd.gladoffice+json',
  // the format's name before GladOffice (docs/spec/editors.md, Design)
  gladoffice: 'application/vnd.gladoffice+json',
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
  wav: 'audio/wav',
  musicxml: 'application/vnd.recordare.musicxml+xml',
  mxl: 'application/vnd.recordare.musicxml',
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

/** Resolves cancellation through the native cancel event; focus fallback supports older engines. */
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
    let settled = false
    let focusTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (files: File[]) => {
      if (settled) return
      settled = true
      clearTimeout(focusTimer)
      window.removeEventListener('focus', onFocus)
      input.remove()
      resolve(files)
    }
    const onFocus = () => {
      // Engines dispatch change after focus; never treat focus synchronously as cancellation.
      focusTimer = setTimeout(() => finish(Array.from(input.files ?? [])), 1000)
    }
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])), { once: true })
    input.addEventListener('cancel', () => finish([]), { once: true })
    window.addEventListener('focus', onFocus)
    try {
      input.click()
    } catch (error) {
      settled = true
      clearTimeout(focusTimer)
      window.removeEventListener('focus', onFocus)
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
export async function downloadFile(file: OfficeFile): Promise<void> {
  if (typeof document === 'undefined' || !URL.createObjectURL)
    throw new UnsupportedCapabilityError('File download')
  const bytes = new Uint8Array(file.bytes)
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
