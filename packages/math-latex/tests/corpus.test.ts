// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { ommlToLatex, ommlToMathML } from '../src/index'
import { latexToOmml } from '../src/parse'
import { CORPUS } from './corpus'
import { measureCase, summarize } from './measure'

const api = { latexToOmml, ommlToLatex, ommlToMathML }

describe('coverage corpus', () => {
  const results = CORPUS.map((c) => measureCase(api, c))

  it('every corpus formula parses, draws and reads back the same', () => {
    const failures = results.filter((r) => !r.parses || !r.draws || !r.roundTrips)
    if (process.env.MATH_CORPUS_REPORT) {
      console.log(JSON.stringify(summarize(results)))
      for (const f of failures) console.log(`${f.group}\t${f.latex}\t${f.why}`)
    }
    expect(failures.map((f) => `${f.latex} — ${f.why}`)).toEqual([])
  })

  it('the corpus holds at least 200 formulas', () => {
    expect(CORPUS.length).toBeGreaterThanOrEqual(200)
  })
})
