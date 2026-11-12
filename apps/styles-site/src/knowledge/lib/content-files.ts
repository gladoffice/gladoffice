// SPDX-License-Identifier: Apache-2.0
// The Knowledge site's content files, read at build time (docs/spec/knowledge-site.md,
// Content files): every `content/<lang>/**.json`, validated once.
import { makeContent, type Content } from './content'

const raw = import.meta.glob('../content/**/*.json', { eager: true, import: 'default' })

/** the content of this build */
export const CONTENT: Content = makeContent(
  Object.fromEntries(Object.entries(raw).map(([path, data]) => [path.replace(/^\.\.\/content\//, ''), data])),
)
