// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding; the framework-free half
// (string tables, module-level language, t) moved to @gladoffice/docs-core.
// Modified by GladOffice: controlled locale for the temporary Svelte-hosted AI boundary.
import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { htmlDir, htmlLang, type Lang } from '@gladoffice/i18n'
import { DATE_LOCALES, setModuleLang, translate, type I18n } from '@gladoffice/docs-core/i18n/locale'

export * from '@gladoffice/docs-core/i18n/locale'

const LocaleContext = createContext<Lang>('zh')

export function ControlledLocaleProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LocaleContext.Provider value={lang}>{children}</LocaleContext.Provider>
}

export function LocaleProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLang] = useState<Lang>(initial)
  useEffect(
    () =>
      window.desktop.onLanguageChanged((next) => {
        setModuleLang(next)
        document.documentElement.lang = htmlLang(next)
        document.documentElement.dir = htmlDir(next)
        setLang(next)
      }),
    [],
  )
  return <LocaleContext.Provider value={lang}>{children}</LocaleContext.Provider>
}

export function useI18n(): I18n {
  const lang = useContext(LocaleContext)
  return {
    lang,
    t: (key, params) => translate(lang, key, params),
    dateLocale: DATE_LOCALES[lang],
  }
}
