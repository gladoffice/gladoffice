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
  storageUnavailable:
    'Browser storage is unavailable. Keys can still be used in memory where permitted.',
  savedRemembered: 'Saved in this browser. No network request was made.',
  savedSession: 'Ready for this session. No network request was made.',
  sessionNotStored:
    'Ready for this session. The new key was not stored, but a previously saved key may remain in browser storage and return after reload. Clear this site’s data in browser settings to remove it.',
  saveFailed: 'Could not save settings.',
  forgotten: 'The key was cleared.',
  forgetPartial:
    'The key is disabled for this page, but a previously saved key may remain in browser storage. Clear this site’s data in browser settings to remove it.',
  forgetFailed: 'Browser storage could not be cleared. Clear this site’s data in browser settings.',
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
  decisionsTitle: 'Decisions',
  decisionsNote:
    'Some steps choose rather than write, such as which layout fits. Your chat model answers them unless you choose Jev, a decision model, through OpenRouter.',
  decisionsChatModel: 'Use the chat model',
  decisionsJev: 'Jev through OpenRouter',
  openRouterKey: 'OpenRouter API key',
  help_jev:
    'Decisions then go to openrouter.ai with this key, only when a step needs one. The key follows the Remember setting above.',
  error_decisionsKey: 'Enter your OpenRouter API key for Jev.',
  instructionsTitle: 'Instructions',
  instructionsNote:
    'Standing instructions the AI follows in one editor, such as number formats or brand rules. They are stored in this browser and sent with every request from that editor.',
  instructionsEditor: 'Editor',
  instructionsText: 'Instructions for this editor',
  instructionsPlaceholder: 'For example: use ISO dates and two decimal places.',
  saveInstructions: 'Save instructions',
  instructionsSaved: 'Saved in this browser.',
  instructionsFailed: 'The instructions could not be saved.',
  editor_docs: 'Documents',
  editor_sheets: 'Spreadsheets',
  editor_slides: 'Presentations',
  editor_pdf: 'PDF',
  editor_design: 'Designs, websites and apps',
  editor_code: 'Code and text',
  error_decisionsKeyRejected:
    'OpenRouter rejected the key for Jev decisions. Check the key in AI settings.',
}

export type AiPanelKey = keyof typeof en
export type AiPanelStrings = Record<AiPanelKey, string>
