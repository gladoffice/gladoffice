// SPDX-License-Identifier: Apache-2.0
/**
 * The listened font sets, and whether each has been seen to fire `loadingdone`. WebKit
 * collects a `document.fonts` nothing refers to, and its listeners with it (26.5: gone
 * within 5 s), though the document hands out a new one.
 */
const kept = new Map<FontFaceSet, { firesDone: boolean }>()

const LOOK_MS = 100

/**
 * Calls `loaded` when the page's fonts have finished loading, until the returned stop
 * (docs/spec/fonts.md, Late fonts). WebKit (26.5) fires `loading` but never `loadingdone`, so
 * until a set has fired one, its faces are looked at while it is "loading". A `loadingdone`
 * dispatched by hand counts too.
 */
export function onFontsLoaded(
  loaded: () => void,
  fonts: FontFaceSet | undefined = globalThis.document?.fonts,
): () => void {
  if (!fonts) return () => {}
  const engine = kept.get(fonts) ?? { firesDone: false }
  kept.set(fonts, engine)
  let stopped = false
  let looking = false
  const count = () => Array.from(fonts).filter((face) => face.status === 'loaded').length
  let counted = count()
  // Neither `fonts.ready` nor a face that is "loading" tells the end: WebKit can keep the set
  // "loading" for minutes with nothing to load, and a face it fetches reads "error" until it
  // is there. So a look calls when more faces have loaded, and no others since the look before.
  const loading = async () => {
    if (looking || engine.firesDone) return
    looking = true
    let called = false
    let last = counted
    let over = false
    while (!over) {
      await new Promise((resolve) => setTimeout(resolve, LOOK_MS))
      if (stopped || engine.firesDone) break
      over = fonts.status !== 'loading'
      const now = count()
      if (over ? now !== counted || !called : now !== counted && now === last) {
        counted = now
        called = true
        loaded()
      }
      last = now
    }
    looking = false
  }
  const done = (event: Event) => {
    engine.firesDone ||= event.isTrusted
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
