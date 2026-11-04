// SPDX-License-Identifier: Apache-2.0
// Trusted Docs presets for the shell agent dock (docs/spec/docs-legacy-ai-boundary.md,
// Dock parity contract). Identity, scope and parameters come from code; labels and
// prompts are the Docs dictionary strings the old AI panel sent, in the UI language.
import { format, normalizeLang, type Lang } from '@gladoffice/i18n'
import { TRANSLATE_LANGS } from './translate-langs'

export interface DocsAgentPreset {
  readonly id: string
  readonly label: string
  readonly prompt: string
  readonly requiresSelection: boolean
  /** `{text}` in the prompt takes the captured selection, filled in by the launcher. */
  readonly selectionText?: boolean
}
type Dictionary = Record<string, string>

/** Each dictionary shard exports its dictionary under the language's name. */
async function shard(kind: 'ai' | 'app' | 'ribbon', lang: Lang): Promise<Dictionary> {
  const module = (await (kind === 'ai'
    ? import(`../i18n/ai/${lang}.ts`)
    : kind === 'app'
      ? import(`../i18n/app/${lang}.ts`)
      : import(`../i18n/ribbon/${lang}.ts`))) as Record<string, Dictionary>
  return module[lang === 'zh-TW' ? 'zhTW' : lang]!
}
async function dictionary(lang: Lang): Promise<Dictionary> {
  const [ai, app, ribbon] = await Promise.all([
    shard('ai', lang),
    shard('app', lang),
    shard('ribbon', lang),
  ])
  return { ...ai, ...app, ...ribbon }
}

/** Load every Docs preset for a UI language; unknown languages load English. */
export async function loadDocsAgentPresets(
  rawLanguage: string,
): Promise<readonly DocsAgentPreset[]> {
  const lang = normalizeLang(rawLanguage)
  const [english, local] = await Promise.all([
    dictionary('en'),
    lang === 'en' ? Promise.resolve({}) : dictionary(lang),
  ])
  const strings: Dictionary = { ...english, ...local }
  const t = (key: string, params?: Record<string, string>) => format(strings[key] ?? '', params)
  const preset = (
    id: string,
    label: string,
    prompt: string,
    requiresSelection = false,
    selectionText = false,
  ): DocsAgentPreset =>
    Object.freeze({
      id,
      label,
      prompt,
      requiresSelection,
      ...(selectionText ? { selectionText: true } : {}),
    })
  return Object.freeze([
    preset('docs.summarize', t('aiSummarizeBtn'), t('aiSummarizePrompt')),
    preset('docs.polish', t('aiPolishBtn'), t('aiPolishPrompt')),
    preset('docs.polish-selection', t('aiPolishBtn'), t('aiPolishSelectionPrompt'), true),
    preset('docs.tidy', t('aiTidyBtn'), t('aiTidyPrompt')),
    preset('docs.proofread', t('ribbonEditorBtn'), t('ribbonEditorPrompt')),
    preset(
      'docs.proofread-selection',
      t('ribbonEditorBtn'),
      t('ribbonEditorSelectionPrompt'),
      true,
    ),
    preset('docs.comments', t('ribbonAiComments'), t('ribbonAiCommentsPrompt')),
    preset('docs.revisions', t('ribbonAiRevisions'), t('ribbonAiRevisionsPrompt')),
    // The old context menu quoted the selected word; the launcher fills `{text}`.
    preset('docs.synonyms', t('appSynonyms'), t('appSynonymsPrompt'), true, true),
    ...TRANSLATE_LANGS.flatMap(({ code, key }) => {
      const ribbon = { lang: t(`ribbonLang${key}`) }
      const menu = { lang: t(`appLang${key}`) }
      return [
        preset(
          `docs.translate:${code}`,
          t('ribbonTranslateTo', ribbon),
          t('ribbonTranslatePrompt', ribbon),
        ),
        preset(
          `docs.translate-selection:${code}`,
          t('ribbonTranslateTo', ribbon),
          t('ribbonTranslateSelectionPrompt', ribbon),
          true,
        ),
        preset(
          `docs.translate-replace:${code}`,
          t('appTranslateTo', menu),
          t('appTranslateSelectionPrompt', menu),
          true,
          true,
        ),
      ]
    }),
  ])
}
