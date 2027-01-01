// SPDX-License-Identifier: Apache-2.0
// The sample texts of generated standard pages, UI strings in the document's language
// (docs/spec/editors/website-app.md, Standard pages).
import type { MessageKey } from '../i18n/en'

const keys = [
  'Article',
  'Page not found',
  'Blog',
  'Category: {name}',
  'Tag: {name}',
  'Workshops|sample post category',
  'Make something with your hands',
  'The workshop team|sample post author',
  'A few hours at the workbench can change the pace of your week. Here is how to get started, even if you have never taken a workshop before.',
  'Start with one small project',
  'Choose something you can finish in one sitting. A small bowl, a folded notebook or a simple print gives you room to try a technique and see what happens.',
  'Leave a little time at the end to compare notes with the people around you. Ask what they would do again and what they would change next time.',
  'Bring clothes you can work in. • Choose one technique to try. • Take a photo of what you make.',
  'The best part is seeing how differently everyone uses the same tools.',
  'A first-time workshop participant|sample quote attribution',
  'A quiet moment between workshop sessions.',
  'Getting started|sample post tag',
  'Studio notes|sample post tag',
  'Previous|website post navigation',
  'Next|website post navigation',
  'Older posts',
  'Newer posts',
  'All posts',
  'What to bring to your first workshop',
  'A short list of what to pack and what you can borrow.',
  'A closer look at the workbench',
  'Meet the everyday tools we reach for again and again.',
  'Leave time to share what you made',
  'A quick round of show and tell can give everyone an idea for their next project.',
  'The page you are looking for is not here.',
  'Back to the home page',
  // the labels of a post's fields (../export/html/pages-cms.ts)
  'Title|document properties',
  'Date',
  'Author',
  'Category',
  'Description',
  'Picture|missing alt text',
  'Draft',
  'Text',
] as const satisfies readonly MessageKey[]

export type StandardStringKey = (typeof keys)[number]
export type StandardStrings = Record<StandardStringKey, string>

export async function standardStrings(lang: string): Promise<StandardStrings> {
  const { textIn } = await import('../i18n')
  const entries = await Promise.all(keys.map(async (key) => [key, await textIn(lang, key)]))
  return Object.fromEntries(entries) as StandardStrings
}
