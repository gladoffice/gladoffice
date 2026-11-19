// SPDX-License-Identifier: Apache-2.0
// The asset checker's fixtures, shared by the library tests.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const FIXTURES = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../tools/svg-assets/tests/fixtures',
)

export const fixture = (name: string) => readFileSync(resolve(FIXTURES, name), 'utf8')
export const PERSON = fixture('people-walker-jacket-flat-cut.svg')
export const DOG = fixture('animals-dog-trot-flat-cut.svg')
export const COIN = fixture('objects-pf-coin-pixel.svg')
