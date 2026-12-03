// SPDX-License-Identifier: MIT
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import './ts-imports.mjs'

/** Unpack one checked delivery. Return Info-ZIP's diagnostic when its CRC check fails. */
export async function unpackDelivery(work, zip, dir) {
  const { assertZipInflatesWithinLimits } = await import('@gladoffice/zip-gate')
  const temp = mkdtempSync(join(work, 'zip-'))
  try {
    const snapshot = join(temp, 'delivery.zip')
    copyFileSync(zip, snapshot)
    await assertZipInflatesWithinLimits(readFileSync(snapshot))
    const test = spawnSync('unzip', ['-tqq', snapshot], { encoding: 'utf8' })
    if (test.status !== 0) return test.stdout + test.stderr
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    execFileSync('unzip', ['-qq', '-o', snapshot, '-d', dir])
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}
