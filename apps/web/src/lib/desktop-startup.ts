// SPDX-License-Identifier: Apache-2.0
// What the desktop app's window starts at startup (docs/spec/desktop-electron.md): loaded only
// there, so the web app's initial JavaScript carries none of it. The window's close stays in
// main.ts: it guards unsaved work, so it is registered before any document opens. So do the
// update checks: here they cut the update prompts, which the shell's page reads, into a chunk
// of their own.
import { appCommand, onQuickBarOpenRecent, platform } from '@gladoffice/platform'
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
}
