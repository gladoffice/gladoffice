// SPDX-License-Identifier: Apache-2.0
/** OCR languages offered in the UI (tessdata_fast codes); each one is served from our own origin. */
import type { Lang } from '@gladoffice/i18n';

export const OCR_LANGUAGES: { code: string; name: string }[] = [
  { code: 'eng', name: 'English' },
  { code: 'chi_sim', name: '简体中文' },
  { code: 'chi_tra', name: '繁體中文' },
  { code: 'jpn', name: '日本語' },
  { code: 'kor', name: '한국어' },
  { code: 'fra', name: 'Français' },
  { code: 'deu', name: 'Deutsch' },
  { code: 'spa', name: 'Español' },
  { code: 'por', name: 'Português' },
  { code: 'ita', name: 'Italiano' },
  { code: 'nld', name: 'Nederlands' },
  { code: 'pol', name: 'Polski' },
  { code: 'ces', name: 'Čeština' },
  { code: 'rus', name: 'Русский' },
  { code: 'ara', name: 'العربية' },
  { code: 'heb', name: 'עברית' },
  { code: 'hin', name: 'हिन्दी' },
  { code: 'tha', name: 'ไทย' },
  { code: 'vie', name: 'Tiếng Việt' },
  { code: 'ind', name: 'Bahasa Indonesia' },
  { code: 'msa', name: 'Bahasa Melayu' },
];

/** English plus the interface language; the OCR dialog can handle another source language. */
export function officeOcrLanguages(locale: string): string[] {
  const languages: Record<string, string> = {
    en: 'eng',
    zh: 'chi_sim',
    'zh-TW': 'chi_tra',
    ja: 'jpn',
    ko: 'kor',
    fr: 'fra',
    de: 'deu',
    es: 'spa',
    pt: 'por',
    it: 'ita',
    nl: 'nld',
    pl: 'pol',
    cs: 'ces',
    ru: 'rus',
    ar: 'ara',
    he: 'heb',
    hi: 'hin',
    th: 'tha',
    vi: 'vie',
    id: 'ind',
    ms: 'msa',
  } satisfies Record<Lang, string>;
  const language = languages[locale] ?? languages[locale.split('-')[0]!];
  return language && language !== 'eng' ? ['eng', language] : ['eng'];
}
