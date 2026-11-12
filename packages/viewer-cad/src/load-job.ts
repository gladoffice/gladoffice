// SPDX-License-Identifier: Apache-2.0
/**
 * One read of a DXF file for the view, in the worker or inline: the drawing, or the reason
 * it cannot be shown (a value, so it crosses the worker's boundary as it is).
 */
import { CadError, parseDxf, type CadErrorCode, type Drawing } from './parse'

export type LoadResult = { drawing: Drawing } | { error: CadErrorCode }

export async function parseForView(bytes: Uint8Array): Promise<LoadResult> {
  try {
    return { drawing: await parseDxf(bytes) }
  } catch (error) {
    if (error instanceof CadError) return { error: error.code }
    throw error
  }
}
