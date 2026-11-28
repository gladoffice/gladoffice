// SPDX-License-Identifier: Apache-2.0
import { readdirSync, readFileSync } from 'node:fs'
import { assert, expect, it } from 'vitest'
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { IndexPages } from '../src/knowledge/lib/schema'
import { renderText } from '../src/knowledge/lib/text'

it("the hub's local-agent section names the interface's own labels in every language", () => {
  const content = new URL('../src/knowledge/content/', import.meta.url)
  const locales = new URL('../../../packages/ai-web/src/locales/', import.meta.url)
  const keys = ['localAgent', 'acpOpenSettings', 'acpSwitch', 'acpLocalTitle', 'acpUnderstand']

  for (const dir of readdirSync(content, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const lang = dir.name
    const pages: IndexPages = JSON.parse(
      readFileSync(new URL(lang + '/pages.json', content), 'utf8'),
    )
    const section = pages.hub.sections[2] // "AI on your own coding agent" in every language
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
