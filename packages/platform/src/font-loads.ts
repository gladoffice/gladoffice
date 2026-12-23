// SPDX-License-Identifier: Apache-2.0
/**
 * The listened font sets. WebKit collects a `document.fonts` nothing refers to, and its
 * listeners with it (26.5: gone within 5 s), though the document hands out a new one.
 */
const kept = new Set<FontFaceSet>()

/**
 * Calls `loaded` each time the page's fonts have finished loading, until the returned stop
 * (docs/spec/fonts.md, Late fonts). WebKit (26.5) fires `loading` but never `loadingdone`, so
 * there the end is `fonts.ready`. A `loadingdone` dispatched by hand counts too.
 */
export function onFontsLoaded(
  loaded: () => void,
  fonts: FontFaceSet | undefined = globalThis.document?.fonts,
): () => void {
  if (!fonts) return () => {}
  kept.add(fonts)
  let stopped = false
  let firesDone = false
  let awaited: Promise<unknown> | undefined
  const loading = async () => {
    const { ready } = fonts
    if (firesDone || ready === awaited) return
    awaited = ready
    await ready
    // Chromium and Firefox have fired `loadingdone` by now
    if (!firesDone && !stopped) loaded()
  }
  const done = (event: Event) => {
    firesDone ||= event.isTrusted
    loaded()
  }
  fonts.addEventListener('loading', loading)
  fonts.addEventListener('loadingdone', done)
  // no `loading` comes for a load that began before
  if (fonts.status === 'loading') void loading()
  return () => {
    stopped = true
    fonts.removeEventListener('loading', loading)
    fonts.removeEventListener('loadingdone', done)
  }
}
