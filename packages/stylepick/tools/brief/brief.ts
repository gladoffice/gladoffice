// SPDX-License-Identifier: Apache-2.0
/**
 * A style's brief for the AI that writes a document's copy (docs/spec/stylepick.md 8): the style
 * in one line, the copy voice and layout tendency of its strongest temperament poles, and what to
 * avoid, from the byeskills fragments in the six languages they are written in.
 */
import { section } from '../../src/core/fragments'
import { STRINGS } from '../../src/core/strings'
import type { PromptLang } from '../../src/core/i18n'
import { ROOT, readJson } from '../lib/data'
import { loadFragments } from '../lib/fragments'

let fragments: ReturnType<typeof loadFragments> | undefined
const temperaments = () =>
  new Map(
    readJson<{ id: string; temperament: Record<string, number> }[]>('data/styles.json').map((s) => [
      s.id,
      s.temperament,
    ]),
  )
let byStyle: ReturnType<typeof temperaments> | undefined
const poles = () =>
  readJson<{ axes: { id: string; poles: { value: number; en: string }[] }[] }>(
    'data/temperament.json',
  ).axes

/** The style's temperament poles, strongest first (|value| ≥ 1), as fragment ids. */
function strongPoles(id: string): string[] {
  byStyle ??= temperaments()
  const t = byStyle.get(id) ?? {}
  return poles()
    .map((a) => ({ a, v: t[a.id] ?? 0 }))
    .filter(({ v }) => Math.abs(v) >= 1)
    .sort((x, y) => Math.abs(y.v) - Math.abs(x.v) || (x.a.id < y.a.id ? -1 : 1))
    .map(({ a, v }) => `${a.id}-${a.poles[v < 0 ? 0 : 1]!.en}`)
}

export function briefText(id: string, lang: PromptLang): string {
  fragments ??= loadFragments(ROOT)
  const get = (dim: string, key: string) =>
    fragments!.get(`${lang}/${dim}/${key}`) ?? fragments!.get(`en/${dim}/${key}`)
  const style = get('style', id)
  const s = STRINGS[lang]
  const strong = strongPoles(id)
  const voice = strong
    .slice(0, 2)
    .map((p) => section(get('temperament', p), 'copyVoice'))
    .filter(Boolean)
    .join(' ')
  const layout = strong.length ? section(get('temperament', strong[0]!), 'composition') : null
  const avoid = section(style, 'avoid')
  return [
    style ? `${style.name}${s.stop}${s.space}${style.summary}` : id,
    voice && `${s.sections.copy}${s.stop}${s.space}${voice}`,
    layout && `${s.sections.layout}${s.stop}${s.space}${layout}`,
    avoid && `${s.avoidLabel}${avoid}`,
  ]
    .filter(Boolean)
    .join('\n')
}
