// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: isolate browser-safe OOXML processing from native I/O.
import { Buffer } from 'buffer'
import { closeSync, fsyncSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { sha256, applyPlanToXlsx, type XlsxMutation } from './xlsx-core'
import type { ChangePlan } from '../domain/workbook.types'
export async function syncFileBestEffort(path: string): Promise<void> {
  const tolerated = (error: unknown) =>
    ['EPERM', 'EACCES', 'EBUSY', 'EINVAL', 'ENOSYS'].includes(
      (error as NodeJS.ErrnoException).code ?? '',
    )
  let descriptor: number
  try {
    descriptor = openSync(path, 'r+')
  } catch (error: unknown) {
    if (tolerated(error)) return
    throw error
  }
  try {
    fsyncSync(descriptor)
  } catch (error: unknown) {
    if (!tolerated(error)) throw error
  } finally {
    closeSync(descriptor)
  }
}

export async function writeXlsxAtomically(path: string, buffer: Buffer): Promise<void> {
  const temporaryPath = join(dirname(path), `.${crypto.randomUUID()}.tmp.xlsx`)
  try {
    writeFileSync(temporaryPath, buffer, { flag: 'wx' })
    await syncFileBestEffort(temporaryPath)
    await rename(temporaryPath, path)
  } catch (error: unknown) {
    await rm(temporaryPath, { force: true })
    throw error
  }
}

export async function mutateXlsxFile(
  path: string,
  expectedSha256: string,
  plan: ChangePlan,
  sheetNamesById: Readonly<Record<string, string>>,
): Promise<XlsxMutation> {
  const source = readFileSync(path)
  if (sha256(source) !== expectedSha256) {
    throw new Error('The workbook changed on disk after preview.')
  }
  const mutation = await applyPlanToXlsx(source, plan, sheetNamesById)
  await writeXlsxAtomically(path, mutation.buffer)
  return mutation
}

