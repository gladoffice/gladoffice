// SPDX-License-Identifier: Apache-2.0
/**
 * The three coverage measures of the corpus (docs/spec/equations.md, Coverage corpus), for
 * any implementation of the converters (the report compares the old one):
 * (a) LaTeX → OMML parses into well-formed OMML;
 * (b) OMML → MathML draws: well-formed, no LaTeX left in it, the expected elements there;
 * (c) LaTeX → OMML → LaTeX → OMML gives the same OMML.
 */
import { XMLValidator } from 'fast-xml-parser'
import type { CorpusCase } from './corpus'

export interface Converters {
  latexToOmml(latex: string): string
  ommlToMathML(omml: string): string
  ommlToLatex(omml: string): string | null
}

export interface CaseResult {
  latex: string
  group: string
  parses: boolean
  draws: boolean
  roundTrips: boolean
  why: string
}

const NS = 'xmlns:m="m" xmlns:w="w"'

export function measureCase(api: Converters, c: CorpusCase): CaseResult {
  const result: CaseResult = {
    latex: c.latex,
    group: c.group,
    parses: false,
    draws: false,
    roundTrips: false,
    why: '',
  }
  let omml: string
  try {
    omml = `<m:oMath>${api.latexToOmml(c.latex)}</m:oMath>`
  } catch (e) {
    result.why = `(a) ${e instanceof Error ? e.message : String(e)}`
    return result
  }
  if (XMLValidator.validate(omml.replace('<m:oMath>', `<m:oMath ${NS}>`)) !== true) {
    result.why = '(a) OMML is not well-formed'
    return result
  }
  result.parses = true
  const mathml = api.ommlToMathML(omml)
  const missing = c.mathml.filter((s) => !mathml.includes(s))
  if (!mathml) result.why = '(b) no MathML'
  else if (XMLValidator.validate(mathml) !== true) result.why = '(b) MathML is not well-formed'
  else if (/\\[A-Za-z]/.test(mathml.replace(/<[^>]*>/g, '')))
    result.why = '(b) LaTeX left in the MathML'
  else if (missing.length) result.why = `(b) missing ${missing.join(' ')}`
  else result.draws = true
  const back = api.ommlToLatex(omml)
  if (back === null) {
    result.why ||= '(c) no LaTeX back'
    return result
  }
  let again: string
  try {
    again = `<m:oMath>${api.latexToOmml(back)}</m:oMath>`
  } catch (e) {
    result.why ||= `(c) ${back} → ${e instanceof Error ? e.message : String(e)}`
    return result
  }
  if (again !== omml) result.why ||= `(c) ${back} reads back differently`
  else result.roundTrips = true
  return result
}

export function summarize(results: CaseResult[]): {
  total: number
  a: number
  b: number
  c: number
} {
  return {
    total: results.length,
    a: results.filter((r) => r.parses).length,
    b: results.filter((r) => r.draws).length,
    c: results.filter((r) => r.roundTrips).length,
  }
}
