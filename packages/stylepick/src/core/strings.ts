// SPDX-License-Identifier: Apache-2.0
/** The fixed words of a style brief (tools/brief/brief.ts), in every prompt language. */
import type { PromptLang } from './i18n'

interface BriefStrings {
  sections: { copy: string; layout: string }
  stop: string
  space: string
  avoidLabel: string
}

export const STRINGS: Record<PromptLang, BriefStrings> = {
  en: {
    sections: { copy: 'Copy voice', layout: 'Layout and spacing' },
    stop: '.',
    space: ' ',
    avoidLabel: 'Avoid: ',
  },
  zh: {
    sections: { copy: '文案口吻', layout: '版式与间距' },
    stop: '。',
    space: '',
    avoidLabel: '避免：',
  },
  fr: {
    sections: { copy: 'Ton des textes', layout: 'Mise en page et espacements' },
    stop: '.',
    space: ' ',
    avoidLabel: 'À éviter\u00a0: ',
  },
  es: {
    sections: { copy: 'Tono de los textos', layout: 'Composición y espaciado' },
    stop: '.',
    space: ' ',
    avoidLabel: 'Evita: ',
  },
  ja: {
    sections: { copy: '文章の語り口', layout: 'レイアウトと余白' },
    stop: '。',
    space: '',
    avoidLabel: '避けること：',
  },
  ko: {
    sections: { copy: '글의 어조', layout: '레이아웃과 간격' },
    stop: '.',
    space: ' ',
    avoidLabel: '피할 요소: ',
  },
}
