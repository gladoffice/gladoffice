// SPDX-License-Identifier: Apache-2.0
/** Picture subjects (docs/spec/stylepick.md 6): mapping a text to a subject, and similar subjects. */

/** data/subjects.json */
export interface SubjectData {
  groups: {
    id: string
    name: Record<string, string>
    subjects: { id: string; name: Record<string, string>; keywords: string[] }[]
  }[]
}

/** Lower-case words, a final plural "s" dropped (flowers → flower). */
const words = (text: string) =>
  (text.toLowerCase().match(/[a-z]+(?:-[a-z]+)*/g) ?? []).map((w) =>
    w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w,
  )

/**
 * The subject a "Subject:" sentence or a description names, by keywords, each counting by how
 * early it comes (the main subject is named first); ties go to the earlier subject, null when no
 * keyword is used. A rough fallback (about a third agree with the reviewed labels): pictures get
 * their subject from data/picture-subjects.json, labelled by tools/subjects/label-shards.ts.
 */
export function subjectOf(text: string, data: SubjectData): string | null {
  const at = new Map<string, number>()
  words(text).forEach((w, i) => at.has(w) || at.set(w, i))
  let best: string | null = null
  let most = 0
  for (const g of data.groups)
    for (const s of g.subjects) {
      let score = 0
      for (const k of s.keywords) {
        const i = at.get(words(k)[0] ?? k)
        if (i !== undefined) score += 1 / (1 + i / 4)
      }
      if (score > most) [best, most] = [s.id, score]
    }
  return best
}

/** Lower-case words of any script. */
const anyWords = (text: string) => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []

/**
 * The subjects a text names by their name in any language, in list order: the text holds a
 * whole name (a Chinese name inside a longer phrase), or a word of four or more letters of one
 * ("Berge" in "Berge im Winter"). Lets a topic in another language find pictures by subject.
 */
export function subjectsNamed(text: string, data: SubjectData): string[] {
  const lower = text.toLowerCase()
  const own = new Set(anyWords(text))
  if (!own.size) return []
  return data.groups.flatMap((g) =>
    g.subjects
      .filter((s) =>
        Object.values(s.name).some((name) => {
          const n = name.toLowerCase()
          return lower.includes(n) || anyWords(n).some((w) => w.length >= 4 && own.has(w))
        }),
      )
      .map((s) => s.id),
  )
}

/** The other subjects of the same group, in list order: the ranking's "similar subject" tier. */
export function similarSubjects(id: string, data: SubjectData): string[] {
  const group = data.groups.find((g) => g.subjects.some((s) => s.id === id))
  return group ? group.subjects.map((s) => s.id).filter((s) => s !== id) : []
}
