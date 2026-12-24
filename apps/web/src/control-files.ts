// SPDX-License-Identifier: Apache-2.0
// The workspace control's files in and out as JSON (docs/spec/agent-rpc.md, Workspace control).
import type { OfficeFile } from '@gladoffice/platform'
import { fromBase64, toBase64 } from '@gladoffice/platform/base64'
import type { Json } from './control'
import { ControlError, MAX_FILE_BYTES } from './control-catalog'

/** A file as JSON, its bytes in base64. */
export function fileJson(file: OfficeFile): Json {
  if (file.bytes.byteLength > MAX_FILE_BYTES)
    throw new ControlError('unsupported', 'The file is larger than 64 MiB.')
  return {
    name: file.name,
    mimeType: file.mimeType,
    size: file.bytes.byteLength,
    base64: toBase64(file.bytes),
  }
}

/** Bytes from base64, or undefined when it is not base64. */
export function decodeBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) return undefined
  try {
    return fromBase64(text)
  } catch {
    return undefined
  }
}

/** A refusal unless `name` is a plain file name. */
export function checkFileName(name: string): void {
  if (/[/\\]/.test(name) || [...name].some((c) => c < ' ') || name === '.' || name === '..')
    throw new ControlError('invalid', 'name must be a file name without folders.')
}
