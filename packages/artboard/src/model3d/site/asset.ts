// SPDX-License-Identifier: Apache-2.0
/**
 * The website viewer's script (docs/spec/scene3d-embed.md, Live 3D on exported websites):
 * `./viewer.ts` built by Vite's worker pipeline into one self-contained ES module file of
 * the app (three.js inside, content-hashed under `assets/`), read back from our own origin
 * when a website folder with an interactive 3D model is exported.
 */
import viewerUrl from './viewer.ts?worker&url'

export async function viewerScript(): Promise<string> {
  const response = await fetch(viewerUrl)
  if (!response.ok) throw new Error(`The 3D viewer script did not load (${response.status}).`)
  return response.text()
}
