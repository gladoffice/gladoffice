// SPDX-License-Identifier: Apache-2.0
// Which e2e/web specs each CI run leaves out (docs/testing/ci.md). The one list:
// playwright.config.ts reads it through GLADOFFICE_E2E_SET, and the workflows set that.
//   push  the push tier (web.yml; every push to main and every pull request): a sparse
//         build (no template pictures), Chromium, sharded, within its time budget
//   full  the release suites (full.yml, release-lite.yml; started by hand): a build with the
//         picture packs, three browsers on three systems (lite: fewer on macOS and Windows),
//         sharded; the load-sensitive specs run alone in a serial job after the shards
// Without GLADOFFICE_E2E_SET nothing is left out (local runs, and the suites' jobs that
// name their spec files: the template, picture and font sites, the render harness, the
// visual diff and the load-sensitive specs).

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

/** specs that need a server besides the preview: their own release-suite job starts it */
export const NEEDS_SERVERS = [
  // the artboard render harness at GLADOFFICE_RENDER_URL (AGENTS.md, Commands)
  'flow-export.spec.ts',
  'video-glyphs.spec.ts',
  'video-look.spec.ts',
  'video-strokes.spec.ts',
]

/** specs that compare a build with baselines recorded locally against another build */
export const NEEDS_BASELINES = [
  // screenshots and computed styles of the PDF and artboard editors (e2e/web/visual-baselines/)
  'visual-diff.spec.ts',
]

/**
 * Spec files that take over a minute on their own: the push tier's E2E shards have about
 * five minutes each (docs/testing/ci.md, Push tier budget), and Playwright keeps a file in
 * one shard. They run in the release suites. Measured from the per-test durations of the push
 * set's Firefox run of 2026-11-17 (1,632 tests in 16 shards, one worker each, load under
 * 26), the only complete timing of today's push set; editor-performance.spec.ts from the
 * Chromium run of 2026-11-10, as it skips Firefox. Longest first, with its minutes.
 * Re-measure from a push run's merged JSON report (docs/testing/ci.md) and move files in
 * or out; a file that is split below a minute may come back. Measured in the push tier on
 * purpose (Chromium, one worker, 2026-11-18): the dialog frame's dialog-frame-shell (9 s),
 * -office (26 s), -artboard (7 s) and -page (16 s) specs.
 */
export const SLOW = [
  'docs-layout.spec.ts', // 17.6
  'file-menu.spec.ts', // 12.8
  'docs-mobile.spec.ts', // 8.1
  'no-third-party-hostile.spec.ts', // 7.6 (Chromium, local, 2026-12-09)
  'conversion-matrix.spec.ts', // 7.4
  'file-menu-actions.spec.ts', // 6.3
  'site-pages.spec.ts', // 5.0
  'narrow.spec.ts', // 4.8
  'pdf-mobile.spec.ts', // 4.6
  'narrow-sheets-dialogs.spec.ts', // 4.0
  'layout.spec.ts', // 3.5
  'editor-performance.spec.ts', // 3.4 (Chromium)
  'focus-on-open.spec.ts', // 2.9
  'narrow-pdf-dialogs.spec.ts', // 2.6
  'video-shortcuts.spec.ts', // 2.5
  'shell.spec.ts', // 2.3
  'design.spec.ts', // 2.2
  'home-layout.spec.ts', // 2.1
  'music.spec.ts', // 2.1
  'sheets-large-csv.spec.ts', // 2.0
  'corpus.spec.ts', // 1.8
  'slides-editing.spec.ts', // 1.6
  'narrow-docs-dialogs.spec.ts', // 1.6
  'batch-convert-dialog-exports.spec.ts', // 1.5
  'agent-dock.spec.ts', // 1.4
  'design-panel.spec.ts', // 1.4
  'menus-in-window.spec.ts', // 1.4
  'quick-access.spec.ts', // 1.4
  'video-export.spec.ts', // 1.3
  'motion-showcase.spec.ts', // 1.3
  'narrow-design-dialogs.spec.ts', // 1.2
  'offline.spec.ts', // 1.2
  'data-safety.spec.ts', // 1.1
  'narrow-slides-dialogs.spec.ts', // 1.1
  'remote-content-privacy.spec.ts', // 1.1
  'code.spec.ts', // 1.0
  'template-card-shapes.spec.ts', // 1.0
  'interactive-slides.spec.ts', // 1.0
  'template-search-time.spec.ts', // over 1 min
  // measured on Chromium, one worker, load about 20 (2026-11-22)
  'a11y-keyboard.spec.ts', // 2.5
  'label-in-name.spec.ts', // 1.1
]

/**
 * Spec files whose time budget fails when the machine is busy: the release suites' parallel
 * shards leave them out, and their `load-sensitive` job runs each alone with one worker after
 * the shards, on every system and browser (lite: Linux only; docs/testing/ci.md, Load-sensitive specs). The
 * push tier leaves them out as `SLOW`. Owner decision, 2026-11-18: the 40 MB CSV's save has
 * a 60 s no-progress limit (apps/sheets/src/web/bridge.ts), and Playwright's slow Firefox
 * WebAssembly trips it under load; the limit, the timeouts and the browsers stay as they are.
 */
export const LOAD_SENSITIVE = ['sheets-large-csv.spec.ts']

/**
 * specs named `*.nightly.spec.ts`: long round trips kept out of the push tier by name; the
 * release suites run them (docs/testing/ci.md). Already Playwright globs.
 */
export const NIGHTLY = ['**/*.nightly.spec.ts']

/** measurements and campaigns started by hand */
export const MANUAL = ['big-files-measure.spec.ts', 'long-session.spec.ts']

const SETS: Record<string, string[]> = {
  push: [...NEEDS_PICTURES, ...NEEDS_SERVERS, ...NEEDS_BASELINES, ...SLOW, ...MANUAL],
  full: [...NEEDS_SERVERS, ...NEEDS_BASELINES, ...LOAD_SENSITIVE, ...MANUAL],
}

/** globs each set leaves out besides its spec files */
const SET_GLOBS: Record<string, string[]> = { push: NIGHTLY, full: [] }

/**
 * The spec files a run leaves out, as Playwright `testIgnore` globs.
 * `set` is GLADOFFICE_E2E_SET: `push`, `full`, or unset for none.
 */
export function ignoredSpecs(set: string | undefined): string[] {
  if (!set) return []
  if (!Object.hasOwn(SETS, set))
    throw new Error(`GLADOFFICE_E2E_SET is ${Object.keys(SETS).join(' or ')}, not ${set}`)
  return [...SETS[set]!.map((spec) => `**/${spec}`), ...SET_GLOBS[set]!]
}
