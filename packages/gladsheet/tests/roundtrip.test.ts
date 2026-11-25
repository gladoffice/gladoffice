// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  checkGladsheet,
  gladsheetToXlsx,
  packGladsheet,
  unpackGladsheet,
  xlsxToGladsheet,
} from '../src/index'
import { facts } from './compare'
import { SAMPLES } from './samples'

const load = (p: string) => new Uint8Array(readFileSync(p))

describe('round trip', () => {
  it('every repo sample xlsx round-trips with equal normalised parts and values', () => {
    expect(SAMPLES.length).toBeGreaterThan(30)
    for (const p of SAMPLES) {
      const x = load(p)
      const files = xlsxToGladsheet(x)
      expect(checkGladsheet(files), basename(p)).toEqual([])
      const back = gladsheetToXlsx(files)
      expect(facts(back), basename(p)).toEqual(facts(x))
      // and the files are a fixed point
      const again = xlsxToGladsheet(back)
      expect([...again.keys()].sort(), basename(p)).toEqual([...files.keys()].sort())
      for (const [k, v] of files)
        expect(new TextDecoder().decode(again.get(k)), `${basename(p)} ${k}`).toBe(
          new TextDecoder().decode(v),
        )
    }
  })

  it('encoding is deterministic: the same xlsx gives the same bytes', () => {
    for (const p of SAMPLES.slice(0, 12)) {
      const x = load(p)
      expect(packGladsheet(xlsxToGladsheet(x))).toEqual(packGladsheet(xlsxToGladsheet(x)))
      expect(gladsheetToXlsx(xlsxToGladsheet(x))).toEqual(gladsheetToXlsx(xlsxToGladsheet(x)))
    }
  })

  it('the ZIP and the folder form hold the same entries', () => {
    for (const p of SAMPLES.slice(0, 12)) {
      const files = xlsxToGladsheet(load(p))
      const zip = packGladsheet(files)
      const back = unpackGladsheet(zip)
      expect([...back.keys()].sort()).toEqual([...files.keys()].sort())
      for (const [k, v] of files) expect(back.get(k)).toEqual(v)
      expect(gladsheetToXlsx(back)).toEqual(gladsheetToXlsx(files))
    }
  })
})
