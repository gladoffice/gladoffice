// SPDX-License-Identifier: Apache-2.0
/**
 * Images in tool results (docs/spec/agent-rpc.md, Images in tool results): which
 * images a result may carry and how many of them stay in the conversation.
 */
import type { AgentImage } from './types'

/** Formats every provider accepts as an image input. */
export const TOOL_IMAGE_MIMES: readonly string[] = ['image/png', 'image/jpeg', 'image/webp']
/** At most this many images per tool result. */
export const MAX_TOOL_IMAGES = 4
/** Base64 characters per image: under Anthropic's 5 MB per-image limit. */
export const MAX_TOOL_IMAGE_BASE64 = 4 * 1024 * 1024
/** Base64 characters of all images of one tool result. */
export const MAX_TOOL_IMAGES_BASE64 = 8 * 1024 * 1024
/** Tool pictures the conversation keeps; an older one becomes a note when a newer one arrives. */
export const MAX_HISTORY_IMAGES = 2
/** Appended to a tool output whose images were left out of the conversation. */
export const IMAGE_DROPPED_NOTE =
  '[image no longer in the conversation; render again to see the current state]'

/** The note on a tool output whose pictures `boundToolImages` left out. */
export const imagesLeftOut = (omitted: number): string =>
  `[${omitted} image(s) left out: not PNG, JPEG or WebP, or over the size or count limit]`

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

/**
 * The images of a tool result that a provider may receive: known formats, valid
 * base64, within the per-image and per-result budgets. `omitted` counts the rest.
 */
export function boundToolImages(images: unknown): { images: AgentImage[]; omitted: number } {
  if (!Array.isArray(images)) return { images: [], omitted: 0 }
  const kept: AgentImage[] = []
  let total = 0
  let omitted = 0
  for (const image of images) {
    const { base64, mime } = (image ?? {}) as Partial<AgentImage>
    const valid =
      typeof base64 === 'string' &&
      typeof mime === 'string' &&
      TOOL_IMAGE_MIMES.includes(mime) &&
      base64.length > 0 &&
      base64.length % 4 === 0 &&
      base64.length <= MAX_TOOL_IMAGE_BASE64 &&
      total + base64.length <= MAX_TOOL_IMAGES_BASE64 &&
      kept.length < MAX_TOOL_IMAGES &&
      BASE64.test(base64)
    if (!valid) {
      omitted++
      continue
    }
    total += base64.length
    kept.push({ base64, mime })
  }
  return { images: kept, omitted }
}
