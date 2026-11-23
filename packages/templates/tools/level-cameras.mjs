#!/usr/bin/env node
// SPDX-License-Identifier: MIT
// Scenery stays level (docs/spec/motion/checker.md, Scenery stays level): sets every small turn
// of the cameras' and scenery groups' keyframes to 0, spins and shakes kept (one that ends
// turned a little ends level)
// (tools/lib/level-cameras.mjs); every other byte of a template stays.
// usage: node tools/level-cameras.mjs [--write] [ids...]   (without --write: a preview)
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIGURE_PENDING } from './lib/figure-pending.mjs'
import { tiltedCameras } from './lib/level-cameras.mjs'
import { levelCamerasText } from './lib/level-cameras-text.mjs'

const TEMPLATES_DIR = fileURLToPath(new URL('../templates', import.meta.url))
const args = process.argv.slice(2)
const write = args.includes('--write')
const ids = args.filter((a) => !a.startsWith('--'))
const files = ids.length
  ? ids.map((id) => `${id}.json`)
  : readdirSync(TEMPLATES_DIR).filter((f) => f.endsWith('.json'))
let templates = 0
let cameras = 0
for (const f of files) {
  const file = join(TEMPLATES_DIR, f)
  const text = readFileSync(file, 'utf8')
  if (!text.includes('"kf"')) continue
  const hits = tiltedCameras(JSON.parse(text))
  if (!hits.length) continue
  if (FIGURE_PENDING.has(f.slice(0, -5))) {
    console.log(`pending ${f.slice(0, -5)}: ${hits.map(([c]) => c.id).join(' ')}`)
    continue
  }
  // each matched motion's keyframes set at its own path; nothing else changes
  const levelled = levelCamerasText(text)
  templates++
  cameras += levelled.ids.length
  console.log(`${write ? 'write' : 'preview'} ${f.slice(0, -5)}: ${levelled.ids.join(' ')}`)
  if (write) writeFileSync(file, levelled.text)
}
console.log(`${cameras} camera motion(s) in ${templates} template(s)`)
