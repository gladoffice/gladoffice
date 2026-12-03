// SPDX-License-Identifier: Apache-2.0
/**
 * A file the user attached to a run, for an executing editor tool
 * (docs/spec/workspace-agent-host.md, Run attachments): the model names it
 * `attachment:<index>` (0-based, the attachment list's order) or `attachment:<id>`, and
 * the bytes come from the shell's `AgentHostPort.readAttachment`. One copy for every
 * editor. Imported as `@gladoffice/platform/agent-attachment`.
 */
import type { AgentAttachmentFile, AgentHostPort } from './agent'
import { AgentSurfaceError } from './agent-surface'
import { bytesToDataUrl } from './base64'

const PREFIX = 'attachment:'

/** The run attachment `reference` names, by index or by id; null when it names none. */
export function runAttachmentId(
  attachmentIds: readonly string[],
  reference: unknown,
): string | null {
  if (typeof reference !== 'string' || !reference.startsWith(PREFIX)) return null
  const named = reference.slice(PREFIX.length)
  if (attachmentIds.includes(named)) return named
  return /^\d{1,3}$/.test(named) ? (attachmentIds[Number(named)] ?? null) : null
}

/** Whether `value` is meant as an attachment reference (it may still name no file). */
export const isAttachmentReference = (value: unknown): boolean =>
  typeof value === 'string' && value.startsWith(PREFIX)

/**
 * The bytes of the run attachment `reference` names, read through the shell; an
 * `AgentSurfaceError` the model can act on when it names no file of the run, the file
 * is not one of `accept` (lower-case extensions) or it cannot be read.
 */
export async function readRunAttachment(
  read: AgentHostPort['readAttachment'] | undefined,
  run: { readonly id: string; readonly attachmentIds: readonly string[] },
  reference: unknown,
  accept: readonly string[],
): Promise<AgentAttachmentFile> {
  const attachmentId = runAttachmentId(run.attachmentIds, reference)
  if (!attachmentId)
    throw new AgentSurfaceError(
      'invalid',
      `${JSON.stringify(reference)} is not a file attached to this message: use "attachment:<index>", 0-based`,
    )
  if (!read) throw new AgentSurfaceError('unsupported', 'Attached files cannot be read here.')
  const reply = await read({ runId: run.id, attachmentId, accept: [...accept] })
  if (reply.ok) return reply.value
  throw new AgentSurfaceError(
    'invalid',
    reply.code === 'unsupported'
      ? `${String(reference)} is not a file this takes (${accept.join(', ')})`
      : `${String(reference)} could not be read: ${reply.message}`,
  )
}

/** The picture files an editor places from an attachment: raster pictures, never SVG markup. */
export const PICTURE_ATTACHMENTS: readonly string[] = ['png', 'jpg', 'jpeg', 'webp']
const PICTURE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/**
 * An attached picture as data: its bytes must be a PNG, JPEG or WebP picture by their
 * signature and decode in the browser; the result is those bytes as a data URL, with the
 * picture's size in pixels. An `AgentSurfaceError` otherwise.
 */
export async function attachmentPicture(
  file: AgentAttachmentFile,
): Promise<{ src: string; mime: string; width: number; height: number }> {
  // the signature table loads with the first picture, not with the editors that import this
  const { sniffMagic } = await import('./magic')
  const mime = PICTURE_TYPES[sniffMagic(file.bytes)?.id ?? '']
  const refused = (why: string) =>
    new AgentSurfaceError('invalid', `${JSON.stringify(file.name)} ${why}`)
  if (!mime) throw refused('is not a PNG, JPEG or WebP picture')
  let size: { width: number; height: number }
  try {
    const bitmap = await createImageBitmap(new Blob([file.bytes.slice()], { type: mime }))
    size = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
  } catch {
    throw refused('could not be decoded as a picture')
  }
  if (!size.width || !size.height) throw refused('has no pixels')
  return { src: bytesToDataUrl(file.bytes, mime), mime, ...size }
}
