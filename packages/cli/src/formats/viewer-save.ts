// SPDX-License-Identifier: Apache-2.0
/**
 * `archive read --out` and `email read --out` (docs/spec/viewers.md, AI › CLI and MCP): the
 * viewers' Extract and Save of an attachment, writing the file's own parts to disk with the
 * archive viewer's extractor (`extractTo`, paths sanitized so nothing lands outside the
 * folder). The source file is never changed; loaded only with --out.
 */
import { mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import type { Entry } from '@gladoffice/viewer-archive/archive'
import type { Folder } from '@gladoffice/viewer-archive/extract'
import {
  absolutePath,
  assertAllowed,
  isEmptyFolder,
  preflightWrite,
  resolveOutput,
  writeOutput,
} from '../fs'
import type { CommandContext } from '../registry'
import { CliError, EXIT } from '../result'

/** a folder on disk as the extractor's directory handle; every file checked before it is written */
function diskFolder(abs: string, ctx: CommandContext): Folder {
  return {
    async getDirectoryHandle(name) {
      const dir = join(abs, name)
      mkdirSync(dir, { recursive: true })
      return diskFolder(dir, ctx)
    },
    async getFileHandle(name) {
      const file = assertAllowed(join(abs, name), ctx.env, 'write')
      return {
        async createWritable() {
          return {
            async write(data) {
              await preflightWrite(file, { env: ctx.env })
              writeOutput(file, data)
            },
            async close() {},
          }
        },
      }
    },
  }
}

/** `out` as a folder to write into: new or empty, or any with --force */
function outFolder(out: string, ctx: CommandContext, force: boolean): string {
  const abs = absolutePath(out, ctx)
  resolveOutput(abs, ctx, { force, fresh: !isEmptyFolder(abs) })
  mkdirSync(abs, { recursive: true })
  return abs
}

/** every file of `entries` into the folder `out`; the ones that cannot be unpacked are named */
export async function extractEntries(
  entries: Entry[],
  out: string,
  ctx: CommandContext,
  force: boolean,
): Promise<Record<string, unknown>> {
  const folder = outFolder(out, ctx, force)
  const { extractTo } = await import('@gladoffice/viewer-archive/extract')
  const { written, skipped } = await extractTo(diskFolder(folder, ctx), entries)
  if (skipped.length)
    ctx.warn({
      code: 'entries_skipped',
      message: `${skipped.length} entr${skipped.length === 1 ? 'y' : 'ies'} could not be unpacked and ${skipped.length === 1 ? 'was' : 'were'} left out: ${skipped.slice(0, 3).join(', ')}${skipped.length > 3 ? ', …' : ''}`,
    })
  return { out: folder, written, ...(skipped.length ? { skipped } : {}) }
}

/** one entry's bytes, whatever its type, to the file `out` */
export async function extractEntry(
  entry: Entry,
  out: string,
  ctx: CommandContext,
  force: boolean,
): Promise<Record<string, unknown>> {
  if (entry.blocked)
    throw new CliError(
      EXIT.file,
      `${entry.path} is over the unpacking limits and is never unpacked`,
      undefined,
      { reason: 'resource_limit' },
    )
  const file = resolveOutput(out, ctx, { force, fresh: true })
  const bytes = await entry.read()
  await preflightWrite(file, { env: ctx.env })
  writeOutput(file, bytes)
  return { out: file, written: 1, size: bytes.length }
}

/**
 * every attachment as a file in the folder `out`, named as the message names it (a name
 * that comes twice gets its number: `photo (2).jpg`)
 */
export function attachmentEntries(attachments: { name: string; bytes: Uint8Array }[]): Entry[] {
  const seen = new Map<string, number>()
  return attachments.map(({ name, bytes }, i) => {
    const plain = basename(name.replace(/\\/g, '/')) || `attachment-${i + 1}`
    const count = (seen.get(plain) ?? 0) + 1
    seen.set(plain, count)
    const path = count === 1 ? plain : plain.replace(/(\.[^.]*)?$/, ` (${count})$1`)
    return { path, dir: false, size: bytes.length, read: async () => bytes }
  })
}
