// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved from apps/docs/src/renderer/ai/transport.ts.
// Modified by GladOffice: browser adaptation and branding.
import { createIpcTransport, type AgentTransport } from '@gladoffice/agent-core'
import type { AiSettings, DesktopApi } from '../shared/ipc'
import { t } from '../i18n/locale'

/** An injected streaming transport shared by browser and test hosts. */
export function createDocsTransport(
  getSettings: () => AiSettings,
  host: Pick<DesktopApi, 'onAiStream' | 'aiStream' | 'aiStreamCancel'>,
): AgentTransport {
  return createIpcTransport<AiSettings>({
    onStream: (listener) => host.onAiStream(listener),
    start: (request) => host.aiStream(request),
    cancel: (requestId) => void host.aiStreamCancel(requestId),
    getSettings,
    unknownErrorText: () => t('aiUnknownError'),
    timeoutErrorText: () => t('aiTimeoutError'),
    creditsErrorText: () => t('aiCreditsExhausted'),
    networkErrorText: () => t('aiNetworkError'),
    overloadedErrorText: () => t('aiOverloadedError'),
  })
}
