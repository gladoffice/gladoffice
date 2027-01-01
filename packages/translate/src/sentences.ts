// SPDX-License-Identifier: Apache-2.0
// How the engine cuts a text into sentences: the browser's own rule (Intl.Segmenter), which ends one
// after every `Dr.` before a name; those are joined again, as half a sentence is translated badly.

/** a title, an abbreviation before a name or number, or a single letter (`J. Smith`, `z. B.`) */
const OPEN =
  /(?<![\p{L}\p{N}])(?:\p{L}|Mrs?|Ms|Drs?|Prof|Sta?|Ste|Hr|Fr|Mme|Mlle|Sra?|Srta|Dra|Sig|Dott|Ing|Mgr|Nos?|Nr|Nº|Figs?|Abb|Bd|Vol|Art|Eq|Sec|vs|[Cc]a|cf|pp?|pág|str|ul|al)\.\s+$/u

const segmenters = new Map<string, Intl.Segmenter>()

export function sentences(lang: string, text: string): { segment: string }[] {
  let segmenter = segmenters.get(lang)
  if (!segmenter)
    segmenters.set(lang, (segmenter = new Intl.Segmenter(lang, { granularity: 'sentence' })))
  const cut: { segment: string }[] = []
  for (const { segment } of segmenter.segment(text)) {
    const last = cut.at(-1)
    if (last && OPEN.test(last.segment)) last.segment += segment
    else cut.push({ segment })
  }
  return cut
}
