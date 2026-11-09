// SPDX-License-Identifier: Apache-2.0
/**
 * Prompt fragments (docs/handoff/design/FRAGMENTS.md): data/design/fragments/<lang>/<dimension>/<id>.md,
 * compiled at build time into this shape. The compiler only concatenates fragments; it never
 * rewrites them.
 */
import type { DataLang, PromptLang } from './i18n'

export type FragmentDimension =
  | 'style'
  | 'temperament'
  | 'scheme'
  | 'tone'
  | 'finish'
  | 'voice'
  | 'layout'
  | 'density'
  | 'shape'
  | 'motion'
  | 'base'

export type SectionKey =
  | 'how'
  | 'texture'
  | 'accent'
  | 'avoid'
  | 'prompt'
  | 'code'
  | 'copyVoice'
  | 'beyond'
  | 'howToUse'
  | 'tone'
  | 'composition'
  | 'must'
  | 'defaults'

export interface Fragment {
  id: string
  dimension: FragmentDimension
  lang: DataLang
  name: string
  summary: string
  swatch?: string[]
  winsBack?: string[]
  finish?: string[]
  tier?: 'full' | 'short'
  /**
   * A translation's sources (stylepick.md 8.1, Style data translations): per translated field
   * (`name`, `summary` or a section key) a short hash of the English it was made from.
   */
  source?: Record<string, string>
  /** Sections in file order, keyed by their canonical name. */
  sections: { key: SectionKey; heading: string; body: string }[]
}

/** The fixed second-level headings per language (FRAGMENTS.md section 2). */
export const HEADINGS: Record<PromptLang, Record<SectionKey, string>> = {
  en: {
    how: 'How it works',
    texture: 'Texture and composition',
    accent: 'As an accent',
    avoid: 'Avoid',
    prompt: 'Image prompt template',
    code: 'Code notes',
    copyVoice: 'Copy voice',
    beyond: 'Beyond the convention',
    howToUse: 'How to use',
    tone: 'Tone and light',
    composition: 'Composition',
    must: 'Must',
    defaults: 'Defaults',
  },
  zh: {
    how: '做法',
    texture: '质感与构图',
    accent: '作为点缀时',
    avoid: '避免',
    prompt: '生图提示词模板',
    code: '代码实现提示',
    copyVoice: '文案口吻',
    beyond: '不落俗套的做法',
    howToUse: '怎么用',
    tone: '语气与光线',
    composition: '构图',
    must: '必须',
    defaults: '默认倾向',
  },
  fr: {
    how: 'Technique',
    texture: 'Matière et composition',
    accent: 'En appoint',
    avoid: 'À éviter',
    prompt: 'Modèle de prompt d’image',
    code: 'Notes pour le code',
    copyVoice: 'Ton des textes',
    beyond: 'Au-delà des codes',
    howToUse: 'Mode d’emploi',
    tone: 'Ton et lumière',
    composition: 'Composition',
    must: 'Obligatoire',
    defaults: 'Par défaut',
  },
  es: {
    how: 'Cómo funciona',
    texture: 'Textura y composición',
    accent: 'Como acento',
    avoid: 'Evita',
    prompt: 'Plantilla de prompt de imagen',
    code: 'Notas de código',
    copyVoice: 'Tono del texto',
    beyond: 'Más allá de lo convencional',
    howToUse: 'Cómo usarlo',
    tone: 'Tono y luz',
    composition: 'Composición',
    must: 'Obligatorio',
    defaults: 'Por defecto',
  },
  ja: {
    how: '表現方法',
    texture: '質感と構図',
    accent: 'アクセントとして',
    avoid: '避けること',
    prompt: '画像生成プロンプトのテンプレート',
    code: 'コードに関する注意',
    copyVoice: '文章の語り口',
    beyond: '定番から一歩進めるには',
    howToUse: '使い方',
    tone: 'トーンと光',
    composition: '構図',
    must: '必須',
    defaults: 'デフォルト',
  },
  ko: {
    how: '표현 방법',
    texture: '질감과 구도',
    accent: '포인트로 활용할 때',
    avoid: '피할 것',
    prompt: '이미지 프롬프트 템플릿',
    code: '코드 참고 사항',
    copyVoice: '카피의 어조',
    beyond: '관습에서 벗어나는 방법',
    howToUse: '사용 방법',
    tone: '톤과 빛',
    composition: '구성',
    must: '필수',
    defaults: '기본값',
  },
}

/** A language's headings; a data-only language's files use the English ones. */
export const headingsOf = (lang: DataLang): Record<SectionKey, string> =>
  (HEADINGS as Partial<Record<DataLang, Record<SectionKey, string>>>)[lang] ?? HEADINGS.en

/** Required sections per kind of fragment, in order. */
export function requiredSections(
  f: Pick<Fragment, 'dimension' | 'tier'> & { copyVoice?: boolean; profession?: boolean },
): SectionKey[] {
  switch (f.dimension) {
    case 'style': {
      const base: SectionKey[] =
        f.tier === 'full'
          ? ['how', 'texture', 'accent', 'avoid', 'prompt', 'code']
          : ['how', 'accent', 'avoid', 'prompt']
      if (f.copyVoice) base.push('copyVoice')
      if (f.profession) base.push('beyond')
      return base
    }
    case 'temperament':
      return ['tone', 'composition', 'copyVoice']
    case 'base':
      return ['must', 'defaults']
    default:
      return ['howToUse', 'avoid']
  }
}

/** Pole ids used as temperament fragment names: `<axis>-<pole>`. */
export const POLES: Record<string, [negative: string, positive: string]> = {
  luminance: ['dark', 'light'],
  nature: ['natural', 'artificial'],
  fidelity: ['realistic', 'distorted'],
  intensity: ['restrained', 'exaggerated'],
  maturity: ['mature', 'childlike'],
  boldness: ['gentle', 'bold'],
  sweetness: ['sweet', 'grotesque'],
  era: ['nostalgic', 'futuristic'],
}

export type FragmentLookup = (
  lang: PromptLang,
  dimension: FragmentDimension,
  id: string,
) => Fragment | null

export function section(f: Fragment | null | undefined, key: SectionKey): string | null {
  return f?.sections.find((s) => s.key === key)?.body ?? null
}
