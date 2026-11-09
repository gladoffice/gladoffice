// SPDX-License-Identifier: Apache-2.0
// A style page's prompt and similar styles (docs/spec/styles-site.md, Style page): the app's
// picker's own, read from the data the build gathered.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { browse } from '../../../packages/stylepick/src/picker/browse'
import { packBrowse } from '../../../packages/stylepick/src/picker/pack'
import { stylePrompt } from '../../../packages/stylepick/src/prompt/index'
import { browseData } from '../../../packages/stylepick/tools/picker/data'
import { promptData } from '../../../packages/stylepick/tools/prompts/data'
import { CACHE } from '../src/lib/paths.mjs'
import type { SiteData } from '../src/lib/types'

const DATA = join(CACHE, 'site-data.json')
const PROMPTS = join(CACHE, 'prompts.json')

it.skipIf(!existsSync(DATA) || !existsSync(PROMPTS))(
  "a style page's prompt is the picker's and its similar styles the picker's",
  async () => {
    const data = JSON.parse(readFileSync(DATA, 'utf8')) as SiteData
    const prompts = JSON.parse(readFileSync(PROMPTS, 'utf8')) as Record<
      string,
      Record<string, string>
    >
    const picker = browse(packBrowse(browseData('en')))
    // the picker's prompt with the Fonts section of the box's default, the font site to come
    const fonts = { source: 'gladoffice', base: '{FONTS}' } as const
    for (const id of ['woodcut', 'bauhaus', 'vaporwave']) {
      const style = data.styles.find((s) => s.id === id)!
      expect(style.similar).toEqual(picker.similar(id, 8))
      expect(style.similar).toHaveLength(8)
      // the page's language and its own style data (English per field until translated), with
      // no English-fallback note (styles-site.md: no site prompt needs one)
      expect(prompts.fr![id]).toBe(
        await stylePrompt({ [id]: promptData(id, 'fr') }, id, {
          lang: 'fr',
          purpose: 'user',
          fonts,
        }),
      )
      expect(prompts.de![id]).toBe(
        await stylePrompt({ [id]: promptData(id, 'de') }, id, {
          lang: 'de',
          purpose: 'user',
          fonts,
        }),
      )
      expect(prompts.de![id]).not.toContain("Answer in the user's language.")
      expect(prompts.en![id]!.length).toBeGreaterThan(500)
      expect(prompts.en![id]).toContain('href="{FONTS}')
    }
  },
)
