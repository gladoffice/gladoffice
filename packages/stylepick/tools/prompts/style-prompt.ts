// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/prompts/style-prompt.ts <style id> [--purpose template|user|ai] [--kind deck|poster|site|doc|social|card|designmd|picture] [--lang en] [--short] [--plan]
 * Prints a style prompt (docs/spec/stylepick.md 8.1).
 */
import { parseArgs } from 'node:util'
import type { PromptLang } from '../../src/core/i18n'
import { ownPromptStrings } from '../../src/prompt'
import { composeDesignMd } from '../../src/prompt/design-md'
import { composePrompt, type PromptKind, type PromptPurpose } from '../../src/prompt/style-prompt'
import { promptData } from './data'

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    purpose: { type: 'string', default: 'template' },
    kind: { type: 'string', default: 'deck' },
    lang: { type: 'string', default: 'en' },
    short: { type: 'boolean', default: false },
    plan: { type: 'boolean', default: false },
  },
})
const id = positionals[0]
if (!id) {
  console.error('usage: bun tools/prompts/style-prompt.ts <style id> [--purpose …] [--kind …]')
  process.exit(2)
}
const strings = await ownPromptStrings(values.lang!)
if (!strings) {
  console.error(`no prompt strings in ${values.lang}`)
  process.exit(2)
}
const data = promptData(id, values.lang as PromptLang)
const kind = values.kind as PromptKind
process.stdout.write(
  kind === 'designmd'
    ? composeDesignMd(data, strings, { fonts: { source: 'gladoffice' } })
    : composePrompt(data, strings, {
        purpose: values.purpose as PromptPurpose,
        kind,
        length: values.short ? 'short' : 'full',
        plan: values.plan,
      }),
)
