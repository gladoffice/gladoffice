// SPDX-License-Identifier: Apache-2.0
/**
 * Node only (tools, scripts, tests): the data files in `models/` read from disk
 * (docs/spec/music.md, Realism).
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import lexicon from '../sing/lexicon-en.json'
import { registerSinging } from '../sing/on-use'
import * as singing from '../sing/singing'
import { LEXICON, registerData, setDataSource } from './data'

export const DATA_DIR = join(import.meta.dirname, '../../models')

/** Registers every file in `dir` now and reads any later request from there too. */
export function loadDataFromDisk(dir = DATA_DIR) {
  setDataSource(async (file) => readFileSync(join(dir, file)))
  registerSinging(singing)
  registerData(LEXICON, new TextEncoder().encode(lexicon.words))
  for (const file of readdirSync(dir)) registerData(file, readFileSync(join(dir, file)))
}
