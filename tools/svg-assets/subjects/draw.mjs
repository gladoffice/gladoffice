// SPDX-License-Identifier: Apache-2.0
// Writes the drawn subjects as library assets (docs/spec/svg-asset-library.md, 10):
// node tools/svg-assets/subjects/draw.mjs <out-dir>
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as bigAnimals from './animals-big.mjs'
import * as animals from './animals.mjs'
import * as buildings from './buildings.mjs'
import * as food from './food.mjs'
import * as people from './people.mjs'
import * as tools from './tools.mjs'
import * as vehicles from './vehicles.mjs'

/** every subject's SVG text, by asset id */
export const subjects = () =>
  new Map(
    [people, animals, bigAnimals, tools, vehicles, food, buildings]
      .flatMap((module) => Object.values(module))
      .map((make) => {
        const text = make()
        return [/"id":"([^"]+)"/.exec(text)[1], text]
      }),
  )

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [dir] = process.argv.slice(2)
  if (!dir) throw new Error('usage: node tools/svg-assets/subjects/draw.mjs <out-dir>')
  mkdirSync(dir, { recursive: true })
  for (const [id, text] of subjects()) writeFileSync(join(dir, `${id}.svg`), text)
}
