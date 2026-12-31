// SPDX-License-Identifier: Apache-2.0
/**
 * addImage on the dock path (docs/spec/sheets-agent.md): `path` names a picture the
 * user attached to the run, `attachment:<index>` (0-based in the Send's attachment
 * list). The bytes come only from the shell host's `readAttachment`, are checked like
 * a picked picture (PNG/JPEG/GIF, at most 20 MB) and measured before the plan applies;
 * the insert itself is the app's picture insert. A picture the workbook has
 * (`visual:`, `cell:`) is read by the executor. Local paths and URLs are refused.
 */
import type { AgentHostPort, Reply } from '@gladoffice/platform'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { isOwnPicture } from '../workbook-picture'
import { PICTURE_MAX_BYTES } from '../picture-paste'
import type { LoadedImage } from '../op-executor'
import { bytesToDataUrl } from '@gladoffice/platform/base64'

const ATTACHMENT = /^attachment:(\d{1,3})$/
const MEDIA_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
}

/** The attachment paths of a batch's addImage ops, or why the batch is refused. */
export function attachmentImagePaths(
  operations: readonly WorkbookOperation[],
): { ok: true; paths: string[] } | { ok: false; error: string } {
  const paths = new Set<string>()
  for (const op of operations) {
    if (op.op !== 'add_image' || isOwnPicture(op.path)) continue
    if (!ATTACHMENT.test(op.path))
      return {
        ok: false,
        error:
          'addImage inserts a picture the user attached to this message: path "attachment:<index>" (0-based in the attachment list), or one the workbook has: "visual:<id>", "cell:<address>". Local paths and URLs are unavailable.',
      }
    paths.add(op.path)
  }
  return { ok: true, paths: [...paths] }
}

/** Reads and measures the attached pictures; throws a model-facing reason. */
export async function readAttachmentImages(
  paths: readonly string[],
  run: { id: string; attachmentIds: readonly string[] },
  readAttachment: AgentHostPort['readAttachment'] | undefined,
  measure: (dataUrl: string) => Promise<{ width: number; height: number }>,
): Promise<Map<string, LoadedImage>> {
  const images = new Map<string, LoadedImage>()
  for (const path of paths) {
    const index = Number(ATTACHMENT.exec(path)?.[1])
    const attachmentId = run.attachmentIds[index]
    if (!attachmentId || !readAttachment)
      throw new Error(`${path}: there is no attachment ${index} in this message.`)
    let reply: Reply<{ name: string; bytes: Uint8Array }>
    try {
      reply = await readAttachment({
        runId: run.id,
        attachmentId,
        accept: Object.keys(MEDIA_TYPES),
      })
    } catch {
      reply = { ok: false, code: 'invalid', message: 'the attachment could not be read' }
    }
    if (!reply.ok)
      throw new Error(
        reply.code === 'unsupported'
          ? `${path} is not a PNG, JPEG or GIF picture.`
          : `${path}: ${reply.message}`,
      )
    const { name, bytes } = reply.value
    if (bytes.length > PICTURE_MAX_BYTES) throw new Error(`${path} is larger than 20 MB.`)
    const mediaType = MEDIA_TYPES[name.split('.').pop()?.toLowerCase() ?? '']
    if (!mediaType) throw new Error(`${path} is not a PNG, JPEG or GIF picture.`)
    const { stripPictureMetadata } = await import('@gladoffice/ooxml-repair/picture')
    const dataUrl = bytesToDataUrl(stripPictureMetadata(bytes), mediaType)
    images.set(path, { dataUrl, mediaType, name, ...(await measure(dataUrl)) })
  }
  return images
}
