// SPDX-License-Identifier: Apache-2.0
// English defines the panel's key set; other languages load on demand.
export const en = {
  settingsSummary: 'AI provider and local key settings',
  byokTitle: 'Bring your own key',
  byokNote:
    'GladOffice has no AI server, account, or credits. Only clicking Send contacts your chosen provider and may incur its API charges.',
  provider: 'Provider',
  customProvider: 'Custom OpenAI-compatible',
  customBaseUrl: 'Custom API base URL',
  modelId: 'Model ID',
  modelPlaceholder: 'Use a model ID from your provider',
  apiKey: 'API key',
  remember: 'Remember my key in this browser',
  rememberNote:
    'Unchecked: memory only, cleared when this page closes or reloads. Checked: stored unencrypted in this browser profile until forgotten or site data is cleared. Scripts on this origin and browser extensions may access it. Never use a shared key.',
  useSettings: 'Use these settings',
  forgetKey: 'Forget key',
  askTitle: 'Ask AI',
  askNote:
    'Answers are suggestions. Check them before using them. This panel does not edit documents automatically.',
  conversation: 'AI conversation',
  yourMessage: 'Your message',
  promptPlaceholder: 'Write a request or paste the text you want help with',
  includeContext: 'Include current document text in this request',
  send: 'Send to provider',
  stop: 'Stop',
  storageUnavailable:
    'Browser storage is unavailable. Keys can still be used in memory where permitted.',
  savedRemembered: 'Saved in this browser. No network request was made.',
  savedSession: 'Ready for this session. No network request was made.',
  sessionNotStored:
    'Ready for this session. The new key was not stored, but a previously saved key may remain in browser storage and return after reload. Clear this site’s data in browser settings to remove it.',
  saveFailed: 'Could not save settings.',
  forgotten: 'Key and this conversation were cleared.',
  forgetPartial:
    'The key is disabled for this page, but a previously saved key may remain in browser storage. Clear this site’s data in browser settings to remove it.',
  forgetFailed: 'Browser storage could not be cleared. Clear this site’s data in browser settings.',
  chooseProviderFirst: 'Choose a provider and use your key settings above first.',
  waitingFor: 'Waiting for {provider}…',
  you: 'You',
  ai: 'AI',
  noText: 'No text was returned.',
  maxTokens: 'The provider stopped at the output token limit.',
  requestFailed: 'AI request failed.',
  help_anthropic:
    'Direct requests include Anthropic’s required direct-browser-access header. Your key and chosen text go only to api.anthropic.com.',
  help_openai:
    'Direct requests go to api.openai.com. OpenAI recommends keeping keys server-side; personal BYOK in a browser exposes your key to scripts and extensions. CORS may vary by endpoint or account.',
  help_gemini:
    'Direct requests go to generativelanguage.googleapis.com, with the key in a header, never in the URL. Google recommends keeping production keys server-side.',
  help_custom:
    'Use an endpoint you trust. It must support POST /chat/completions and OPTIONS preflight with your origin, Content-Type, and Authorization allowed. GladOffice cannot bypass CORS. HTTP is allowed only for localhost or 127.0.0.1, subject to browser local-network permissions.',
  error_provider: 'Choose a supported AI provider.',
  error_key: 'Enter your own API key.',
  error_model: 'Enter a model ID from your provider.',
  error_modelSpaces: 'A model ID cannot contain spaces.',
  error_baseUrl: 'Enter the full custom API base URL.',
  error_ipv6:
    'For local HTTP endpoints, use http://localhost or http://127.0.0.1. IPv6 HTTP is blocked by the browser security policy.',
  error_https: 'Custom endpoints must use HTTPS (or HTTP on localhost).',
  error_endpointParts: 'The endpoint cannot contain credentials, query parameters, or a fragment.',
}

export type AiPanelKey = keyof typeof en
export type AiPanelStrings = Record<AiPanelKey, string>
