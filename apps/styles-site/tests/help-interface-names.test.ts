// SPDX-License-Identifier: Apache-2.0
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { assert, expect, it } from 'vitest'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { GuidePage, IndexPages, Section } from '../src/help/lib/schema'
import { renderText } from '../src/help/lib/text'

/**
 * A language's "AI on your own coding agent" section: in its AI guide where the language has
 * one, else in its hub, where the section was until the guides (help-site.md, Guide pages).
 */
function localAgentSection(content: URL, lang: string): Section | undefined {
  const guide = new URL(`${lang}/guides/ai.json`, content)
  if (existsSync(guide)) {
    const page: GuidePage = JSON.parse(readFileSync(guide, 'utf8'))
    return page.sections?.find((s) => s.h2 === 'AI on your own coding agent') ?? page.sections?.[4]
  }
  const pages: IndexPages = JSON.parse(readFileSync(new URL(`${lang}/pages.json`, content), 'utf8'))
  return pages.hub.sections[2]
}

it("the local-agent section names the interface's own labels in every language", () => {
  const content = new URL('../src/help/content/', import.meta.url)
  const locales = new URL('../../../packages/ai-web/src/locales/', import.meta.url)
  const keys = ['localAgent', 'acpOpenSettings', 'acpSwitch', 'acpLocalTitle', 'acpUnderstand']

  for (const dir of readdirSync(content, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const lang = dir.name
    const section = localAgentSection(content, lang)
    assert(section, `${lang}: missing local-agent section`)
    const lines = [...(section.paragraphs ?? []), ...(section.list ?? []).map((item) => item.text)]
    const html = lines.map((text) => renderText(text, { page: () => undefined })).join('\n')

    const dictionary = readFileSync(new URL(lang + '.ts', locales), 'utf8')
    for (const key of keys) {
      const match = new RegExp(`^\\s*${key}:\\s*'((?:\\\\.|[^'\\\\])*)'`, 'm').exec(dictionary)
      assert(match, `${lang}: missing interface string ${key}`)
      const label = match[1]!.replace(/\\(['\\])/g, '$1')
      expect(html, `${lang}: missing bold label "${label}" (${key})`).toContain(
        `<b>${escapeMarkup(label)}</b>`,
      )
    }
  }
})
