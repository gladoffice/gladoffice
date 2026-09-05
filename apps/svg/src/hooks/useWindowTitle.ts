import { useEffect, useSyncExternalStore } from 'react'
import { getLocale, subscribeLocale, t } from '../i18n'
import { platform } from '../platform'
import { useDocumentStore } from '../store/document'

/** `● Name — SVG Editor` while the document is dirty, `Name — SVG Editor` once saved. */
export function documentWindowTitle(name: string, dirty: boolean, appName: string): string {
  return `${dirty ? '● ' : ''}${name} — ${appName}`
}

/** Keeps the browser tab or the native window titled after the document. */
export function useWindowTitle(): void {
  const name = useDocumentStore((state) => state.project.name)
  const dirty = useDocumentStore((state) => state.isDirty())
  const locale = useSyncExternalStore(subscribeLocale, getLocale, getLocale)

  useEffect(() => {
    platform.setWindowTitle(documentWindowTitle(name, dirty, t('app.name')))
  }, [dirty, locale, name])
}
