// SPDX-License-Identifier: Apache-2.0
// What the command palette names and finds of the tools. It loads this when it opens: the palette
// itself is fetched on every visit, and these names bring the editors' File menu chunk, which holds
// the helpers of lazily loaded strings.
import { normalize, rank } from '@gladoffice/i18n/search-rank'

/** the commands `query` finds, best first, equals in the given order; `words` are search words */
export const findCommands = <T extends { label: string; words?: string }>(
  commands: readonly T[],
  query: string,
  lang: string,
): T[] => {
  const place = new Map(commands.map((command, index) => [command, -index]))
  return rank(
    commands,
    query,
    ({ label, words = '' }) => ({
      name: normalize(label),
      others: words
        .split(/[,，、،;；]/)
        .map(normalize)
        .filter(Boolean),
    }),
    { lang, first: (command) => place.get(command)! },
  )
}

export { tools } from './registry'
export { shortcuts } from './shortcuts'
export { t } from './strings'
