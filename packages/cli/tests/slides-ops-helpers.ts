// SPDX-License-Identifier: Apache-2.0
// Shared set-up for the slides op tests (docs/testing/coverage/ai-design.json, slides-op.*):
// each test copies a deck, runs `slides apply` on it as slides_apply does, and reads the saved
// file back with the pptx engine's reader.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { expect } from 'vitest'
import { openPptx, type SlideElement } from '@gladoffice/pptx-engine'
import { run, tempDir } from './helpers'

export const INCH = 914400
export const REPO = join(__dirname, '../../..')
/** five slides: a title slide, a bulleted agenda, a shape and a picture, a table, a closing slide */
export const BUSINESS = join(REPO, 'packages/pptx-engine/tests/fixtures/01_standard_business.pptx')

/** a copy of the business deck in a fresh folder */
export function businessDeck(): { dir: string; file: string } {
  const dir = tempDir()
  const file = join(dir, 'deck.pptx')
  copyFileSync(BUSINESS, file)
  return { dir, file }
}

let batch = 0
/** runs `slides apply` with the ops; returns the JSON envelope and the exit code */
export async function applyOps(file: string, ops: unknown[], extra: string[] = []) {
  const path = join(file, '..', `ops-${++batch}.json`)
  writeFileSync(path, JSON.stringify(ops))
  const r = await run(['slides', 'apply', file, '--ops', path, ...extra, '--json'])
  return { code: r.code, json: r.json(), stdout: r.stdout }
}

/** applies the ops and expects them all applied */
export async function applyOk(file: string, ops: unknown[]) {
  const r = await applyOps(file, ops)
  expect(r.code, r.stdout).toBe(0)
  expect(r.json.detail.applied).toBe(true)
  return r.json.detail
}

/** `slides read --full --json` of the file */
export async function readDeck(file: string, extra: string[] = []) {
  const r = await run(['slides', 'read', file, '--full', ...extra, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return r.json().detail
}

/** the saved deck parsed by the pptx engine */
export async function model(file: string) {
  return (await openPptx(new Uint8Array(readFileSync(file)))).deck
}

/** an element of a parsed slide by its name */
export function named(els: SlideElement[], name: string): SlideElement {
  const el = els.find((e) => e.name === name)
  expect(el, `no element ${name}`).toBeDefined()
  return el!
}

/** a part of the saved package as text */
export async function part(file: string, path: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(file))
  const entry = zip.file(path)
  expect(entry, `no part ${path}`).not.toBeNull()
  return entry!.async('string')
}
