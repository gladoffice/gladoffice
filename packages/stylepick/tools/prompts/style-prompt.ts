// SPDX-License-Identifier: Apache-2.0
/**
 * bun tools/prompts/style-prompt.ts <style id> [--purpose template|user|ai] [--kind deck|poster|site|doc|social|card|designmd|picture] [--lang en] [--short] [--plan]
 * Prints a style prompt (docs/spec/stylepick.md 8.1).
 */
import { parseArgs } from 'node:util'
import type { PromptLang } from '../../src/core/i18n'
import { ownPromptStrings, stylePrompt } from '../../src/prompt'
import type { PromptKind, PromptPurpose } from '../../src/prompt/style-prompt'
import { promptData } from './data'

/**
 * A style's prompt from the source data, composed as the app composes it (the language's
 * strings with the English words it lacks, such as the final check's); undefined for a
 * language without prompt strings.
 */
export async function toolPrompt(
  id: string,
  o: { lang: string; purpose: PromptPurpose; kind: PromptKind; short?: boolean; plan?: boolean },
): Promise<string | undefined> {
  if (!(await ownPromptStrings(o.lang))) return undefined
  const data = promptData(id, o.lang as PromptLang)
  return stylePrompt({ [id]: data }, id, {
    lang: o.lang,
    purpose: o.purpose,
    kind: o.kind,
    length: o.short ? 'short' : 'full',
    plan: o.plan,
  })
}

if (import.meta.main) {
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
  const text = await toolPrompt(id, {
    lang: values.lang!,
    purpose: values.purpose as PromptPurpose,
    kind: values.kind as PromptKind,
    short: values.short,
    plan: values.plan,
  })
  if (text === undefined) {
    console.error(`no prompt strings in ${values.lang}`)
    process.exit(2)
  }
  process.stdout.write(text)
}
