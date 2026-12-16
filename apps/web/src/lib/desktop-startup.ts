// SPDX-License-Identifier: Apache-2.0
// What the desktop app's window starts at startup (docs/spec/desktop-electron.md): loaded only
// there, so the web app's initial JavaScript carries none of it. The window's close stays in
// main.ts: it guards unsaved work, so it is registered before any document opens.
// A chunk of its own, an exception to "a new lazy module joins an existing chunk" (AGENTS.md,
// pitfall 9): only the shell's page imports it, so the update prompts and notices it shares
// with the page stay in the page's chunks; in the git-folder chunk, which editors reach too,
// Rollup cut the update prompts out of the shell's entry into a chunk of their own (424 B).
import { appCommand, onQuickBarOpenRecent, platform } from '@gladoffice/platform'
import { t } from '../i18n/runtime.svelte'
import { notify } from './notices.svelte'
import { askFirstRunIfUnanswered, followUpdates } from './update-prompts.svelte'
import { openFile } from './workspace/open'

export function startDesktop(): void {
  // a recent file the quick bar picked opens here (desktop-electron.md, The quick bar window):
  // the one it picked before this page listened, then each later one; listen before asking
  const openRecent = (id: string | null) =>
    id &&
    void platform.files.get(id).then((file) => {
      if (file) void openFile(file)
    })
  onQuickBarOpenRecent(openRecent)
  void appCommand<string | null>('quickbar_recent').then(openRecent, () => undefined)
  // the default Region follows the system's regional format (shell.md, Settings › Region)
  void Promise.all([
    appCommand<string | null>('system_region'),
    import('@gladoffice/platform/region'),
  ]).then(
    ([locale, regions]) => regions.learnSystemRegion(locale),
    () => undefined,
  )
  // the app's own update checks (docs/spec/desktop.md, Updates), and the first-run question
  // until it is answered (docs/spec/desktop-electron.md, First run)
  askFirstRunIfUnanswered().catch((error: unknown) =>
    console.error('GladOffice could not read the update setting', error),
  )
  void followUpdates(({ key, version, button }) =>
    notify(
      () => t(key, { version: version ?? '' }),
      false,
      button && {
        label: () => t(button.key),
        run: () => void import('./desktop-updates').then((m) => m.runUpdateCommand(button.command)),
      },
    ),
  ).catch((error: unknown) => console.error('GladOffice could not follow updates', error))
}
