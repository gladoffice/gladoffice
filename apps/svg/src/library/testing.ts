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
export const CAT = fixture('animals-cat-tabby-rounded-cartoon.svg')
export const GOBLIN = fixture('people-goblin-scout-shaded-game.svg')
// Fable's redraws (2026-11-19 joint audit): a drawn shoe past the foot bone's tip, round paws
export const ACCOUNTANT = fixture('motion/people-accountant-rounded-cartoon.svg')
export const FOX = fixture('motion/animals-fox-rounded-cartoon.svg')
export const COIN = fixture('objects-pf-coin-pixel.svg')
