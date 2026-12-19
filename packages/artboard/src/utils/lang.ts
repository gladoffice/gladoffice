// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { TemplateMeta } from '../types'

/** Display name of a language code in the UI locale ("ar" → "Arabic" in English, "Arabe" in French). */
export function languageName(code: string, uiLocale: string): string {
  try {
    const dn = new Intl.DisplayNames([uiLocale], { type: 'language' })
    return dn.of(code) ?? code
  } catch {
    return code
  }
}

/** The design language that matches a UI locale ('zh' UI prefers 'zh' designs, etc.) */
function preferredLang(uiLocale: string): string {
  return uiLocale.split('-')[0]
}

/**
 * Stable reorder: designs written in the user's language first, then
 * language-neutral ones (no text to speak of), then everything else.
 */
export function rankByLanguage<T extends Pick<TemplateMeta, 'lang'>>(
  list: T[],
  uiLocale: string,
): T[] {
  const want = preferredLang(uiLocale)
  const rank = (m: T) => (m.lang === want ? 0 : !m.lang || m.lang === 'und' ? 1 : 2)
  return list
    .map((m, i) => ({ m, i, r: rank(m) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.m)
}

/** Languages present in a catalog, most common first */
export function catalogLanguages(
  list: Pick<TemplateMeta, 'lang'>[],
): { code: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const m of list)
    if (m.lang && m.lang !== 'und') counts.set(m.lang, (counts.get(m.lang) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code, count]) => ({ code, count }))
}

/** Same aspect ratio within 2% */
export function sameAspect(
  a: { width: number; height: number },
  b: { width: number; height: number },
) {
  return Math.abs(a.width / a.height - b.width / b.height) / (b.width / b.height) < 0.02
}
