// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { setConfiguration, getConfiguration, forgetConfiguration } from '../../src/settings'
import { createLegacyAiBridge } from '../../src/legacy'
import { safePreviewHtml } from '../../../../apps/html/src/web/safe-preview'

const bridge = createLegacyAiBridge()
let storageAttempts = 0
const harness = {
  set: setConfiguration,
  get: getConfiguration,
  forget: forgetConfiguration,
  denyStorage() {
    const denied = () => {
      storageAttempts += 1
      throw new DOMException('Storage blocked by browser acceptance fixture', 'SecurityError')
    }
    Object.defineProperty(IDBFactory.prototype, 'open', { value: denied, configurable: true })
    Object.defineProperty(IDBDatabase.prototype, 'transaction', {
      value: denied,
      configurable: true,
    })
  },
  storageAttempts: () => storageAttempts,
  chat: () =>
    bridge.aiChat({ system: '', user: 'Synthetic acceptance request', settings: {} as never }),
  addOpaquePreview() {
    const frame = document.createElement('iframe')
    frame.name = 'opaque-preview'
    frame.sandbox.add('allow-scripts')
    frame.srcdoc = safePreviewHtml(
      '<h1>Untrusted preview</h1><script>parent.stolen=true</script>',
      1,
    )
    document.querySelector('#frames')!.append(frame)
  },
}
Object.assign(window, { aiVaultHarness: harness })
if (!new URL(location.href).searchParams.has('frame')) {
  for (const name of ['editor-a', 'editor-b']) {
    const frame = document.createElement('iframe')
    frame.name = name
    frame.src = `./index.html?frame=${name}`
    document.querySelector('#frames')!.append(frame)
  }
}
declare global {
  interface Window {
    aiVaultHarness: typeof harness
  }
}
