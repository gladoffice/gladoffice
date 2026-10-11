// SPDX-License-Identifier: Apache-2.0
/// <reference types="vite/client" />
import { setConfiguration, getConfiguration, forgetConfiguration } from '../../src/settings'
import { complete } from '../../src/client'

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
  async chat(): Promise<{ ok: boolean; content?: string }> {
    const config = await getConfiguration()
    if (!config) return { ok: false }
    try {
      const response = await complete(config, {
        system: '',
        messages: [{ role: 'user', text: 'Synthetic acceptance request' }],
      })
      return { ok: true, content: response.text }
    } catch {
      return { ok: false }
    }
  },
  addOpaquePreview() {
    const frame = document.createElement('iframe')
    frame.name = 'opaque-preview'
    frame.sandbox.add('allow-scripts')
    // A scripted but opaque-origin preview must not reach the parent's key vault.
    frame.srcdoc = '<h1>Untrusted preview</h1><script>parent.stolen=true</script>'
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
