import { t } from '../i18n'
import { platform } from '../platform'
import { documentState } from '../store/reactive.svelte'

/** `● Name — SVG Editor` while the document is dirty, `Name — SVG Editor` once saved. */
export function documentWindowTitle(name: string, dirty: boolean, appName: string): string {
  return `${dirty ? '● ' : ''}${name} — ${appName}`
}

/** Keeps the browser tab or the native window titled after the document. */
export function useWindowTitle(): void {
  const name = $derived(documentState.current.project.name)
  const dirty = $derived(documentState.current.isDirty())

  $effect(() => {
    platform.setWindowTitle(documentWindowTitle(name, dirty, t('app.name')))
  })
}
