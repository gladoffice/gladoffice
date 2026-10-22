// SPDX-License-Identifier: Apache-2.0
import { mount } from 'svelte'
// Own the shared converter runner before any editor iframe imports it.
import '@gladoffice/office-convert'
import '../../../packages/ui/src/tokens.css'
import './styles.css'
import App from './App.svelte'
import { readHashRoute, showcaseRoute, templateRoute } from './file-kind'
import { setLanguage, t } from './i18n/runtime.svelte'
import { applyDocumentLanguage, resolveLanguage } from './language'
import { messageForError } from './lib/error-message'
import { notify } from './lib/notices.svelte'
import { ui } from './lib/ui.svelte'
import {
  ai,
  confirmReload,
  prepareReload,
  openFile,
  restoreSession,
  startWorkspace,
} from './lib/workspace.svelte'
import { startIdlePrefetch } from './prefetch'
import {
  desktopBridgeChannel,
  onDesktopOpen,
  platform,
  type BrowserFileHandle,
} from '@gladoffice/platform'
import { registerServiceWorker } from './service-worker'
import { listenForBridge, listenForDesktopBridge } from './page-bridge-listener'

const startupRoute = readHashRoute(location.hash)
// a template link opens on Home, whatever tab the session had in front
const startupLink = templateRoute(startupRoute)
// the motion showcase's address opens its documents once the session is back (motion.md, 9.12)
const startupShowcase = showcaseRoute(startupRoute)
// Strings load before anything renders; English needs no extra request.
applyDocumentLanguage(await setLanguage(resolveLanguage()))
mount(App, { target: document.querySelector('#app')! })
startWorkspace()
// An outside AI's messages (docs/spec/browser-bridge.md): through the extension in a
// browser, from the app's own endpoint on the desktop. The bridge loads on the first one.
// The mobile app has no bridge (docs/spec/mobile.md).
if (platform.app === 'desktop')
  void listenForDesktopBridge(desktopBridgeChannel(), (channel) =>
    import('./lib/page-bridge.svelte').then((bridge) => bridge.loadDesktopBridge(channel)),
  ).catch((error: unknown) => console.error('GladOffice could not start the bridge', error))
else if (!platform.app)
  listenForBridge(window, () =>
    import('./lib/page-bridge.svelte').then((bridge) => bridge.loadWindowBridge()),
  )

registerServiceWorker(
  (apply) =>
    notify(() => t('updateReady'), false, {
      label: () => t('reload'),
      run: () => {
        if (confirmReload()) void prepareReload().then(apply)
      },
    }),
  (error) =>
    notify(
      () => (error === undefined ? t('offlineCacheFull') : t('offlineCacheFailed', { error })),
      true,
    ),
)
startIdlePrefetch()

// Loaded after first paint: the shell bundle never carries the AI client.
void import('@gladoffice/ai-web/settings')
  .then(({ getConfiguration, onConfigurationChange }) => {
    const refresh = () =>
      void getConfiguration()
        .then((configuration) => (ai.available = configuration !== null))
        .catch(() => (ai.available = false))
    onConfigurationChange(refresh)
    refresh()
  })
  .catch(() => {
    /* AI stays hidden if its settings cannot load. */
  })
if (startupLink) ui.templateLink = startupLink
void restoreSession(startupLink || startupShowcase ? 'home' : startupRoute).then(() => {
  if (startupShowcase)
    void import('./lib/showcase').then((m) => m.openMotionShowcase(startupShowcase.key))
})

/** Files the operating system hands over: a PWA file handler or a desktop file association. */
async function openFromSystem(handles: BrowserFileHandle[]): Promise<void> {
  try {
    for (const file of await platform.files.openHandles(handles)) await openFile(file)
  } catch (error) {
    notify(() => t('openFailed', { error: messageForError(error) }), true)
  }
}
if (platform.app === 'desktop') void onDesktopOpen(openFromSystem)
;(
  window as Window & {
    launchQueue?: { setConsumer(consumer: (params: { files: BrowserFileHandle[] }) => void): void }
  }
).launchQueue?.setConsumer(({ files }) => void openFromSystem(files))
