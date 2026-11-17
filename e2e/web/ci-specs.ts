// SPDX-License-Identifier: Apache-2.0
// Which e2e/web specs each CI run leaves out (docs/spec/quality.md, CI). The one list:
// playwright.config.ts reads it through GLADOFFICE_E2E_SET, and the workflows set that.
//   push  every push to main and every pull request: a sparse build (no template
//         pictures), Chromium, sharded
//   full  the nightly run: a build with the picture packs, three browsers, sharded
// Without GLADOFFICE_E2E_SET nothing is left out (local runs, and the nightly jobs that
// name their spec files: the template, picture and font sites and the render harness).

/** specs that need the template pictures (a sparse build has none) */
export const NEEDS_PICTURES = [
  // read a template picture from packages/templates/assets/img/
  'image-editor.spec.ts',
  'remove-background.spec.ts',
  // copy a library picture into the document
  'picture-library.spec.ts',
  'image-editor-library.spec.ts',
  // gallery previews and opened templates load their pictures
  'template-site.spec.ts',
  // cuts a template picture mid-download
  'bad-networks.spec.ts',
]

/** specs that need a server besides the preview: their own nightly job starts it */
export const NEEDS_SERVERS = [
  // the artboard render harness at GLADOFFICE_RENDER_URL (AGENTS.md, Commands)
  'flow-export.spec.ts',
  'video-glyphs.spec.ts',
  'video-strokes.spec.ts',
]

/** specs that compare a build with baselines recorded locally against another build */
export const NEEDS_BASELINES = [
  // screenshots and computed styles of the PDF and artboard editors (e2e/web/visual-baselines/)
  'visual-diff.spec.ts',
]

const SETS: Record<string, string[]> = {
  push: [...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES],
  full: [...NEEDS_SERVERS, ...NEEDS_BASELINES],
}

/**
 * The spec files a run leaves out, as Playwright `testIgnore` globs.
 * `set` is GLADOFFICE_E2E_SET: `push`, `full`, or unset for none.
 */
export function ignoredSpecs(set: string | undefined): string[] {
  if (!set) return []
  if (!Object.hasOwn(SETS, set))
    throw new Error(`GLADOFFICE_E2E_SET is ${Object.keys(SETS).join(' or ')}, not ${set}`)
  return SETS[set]!.map((spec) => `**/${spec}`)
}
