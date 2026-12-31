// SPDX-License-Identifier: Apache-2.0
// English defines the panel's key set; other languages load on demand.
export const en = {
  helpAbout: 'About: {topic}',
  notReady: 'Saved, but the AI assistant stays off until the connection test passes.',
  byokNote:
    'GladOffice has no AI server, account, or credits. Only Use these settings, Test connection, Send and the AI commands you start contact your chosen provider, which may charge for its use.',
  provider: 'Provider',
  customProvider: 'Custom OpenAI-compatible',
  customBaseUrl: 'Custom API base URL',
  hostsLabel: 'Other hosts the app may connect to (one per line)',
  hostsNote: 'Added hosts take effect after you reload the page.',
  hostNotAllowed:
    'This page may not connect to {host}. Add it under “Other hosts the app may connect to”, then reload the page.',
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
  savedRemembered:
    'Saved in this browser. Nothing is sent until you press Send or Test connection, or start an AI command.',
  savedSession:
    'Ready. The key is kept until this page closes or reloads. Nothing is sent until you press Send or Test connection, or start an AI command.',
  sessionNotStored:
    'Ready for this session. The new key was not stored, but a previously saved key may remain in browser storage and return after reload. Clear this site’s data in browser settings to remove it.',
  saveFailed: 'Could not save settings.',
  forgotten: 'The key was cleared.',
  forgetPartial:
    'The key is disabled for this page, but a previously saved key may remain in browser storage. Clear this site’s data in browser settings to remove it.',
  forgetFailed: 'Browser storage could not be cleared. Clear this site’s data in browser settings.',
  help_anthropic:
    'Requests go straight to api.anthropic.com. Your key and the text you send go only there.',
  help_openai:
    'Requests go straight to api.openai.com. The key stays in this browser, where other scripts and extensions on this site could read it, so use a key you can revoke.',
  help_gemini:
    'Requests go straight to generativelanguage.googleapis.com. The key travels in a header, never in the address.',
  help_custom:
    'For any service that works like OpenAI’s chat API. Enter its base URL, which usually ends at /v1. The service must accept requests from web pages; Test connection tells you if it does not. Plain http:// works only for localhost.',
  error_provider: 'Choose a supported AI provider.',
  error_key: 'Enter your own API key.',
  error_model: 'Enter a model ID from your provider.',
  error_modelSpaces: 'A model ID cannot contain spaces.',
  error_baseUrl: 'Enter the service’s full base URL, such as https://api.example.com/v1.',
  error_ipv6:
    'For local HTTP endpoints, use http://localhost or http://127.0.0.1. IPv6 HTTP is blocked by the browser security policy.',
  error_https: 'Custom endpoints must use HTTPS (or HTTP on localhost).',
  error_endpointParts: 'The endpoint cannot contain credentials, query parameters, or a fragment.',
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
  editor_music: 'Music',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  // The desktop app: keys in the system keychain, requests sent by the app (no CORS).
  rememberDesktop: 'Remember my keys in the system keychain',
  rememberNoteDesktop:
    'Unchecked: memory only, cleared when GladOffice closes or this window reloads. Checked: stored in your system keychain (Keychain on macOS, Credential Manager on Windows, the Secret Service on Linux) until forgotten. Never use a shared key.',
  storageUnavailableDesktop:
    'The system keychain is unavailable. Keys can still be used in memory.',
  savedRememberedDesktop:
    'Saved in the system keychain. Nothing is sent until you press Send or Test connection, or start an AI command.',
  sessionNotStoredDesktop:
    'Ready for this session. The new key was not stored, but a previously saved key may remain in the system keychain and return after a restart. Remove the GladOffice entry in your keychain app to delete it.',
  forgetPartialDesktop:
    'The key is disabled in this window, but a previously saved key may remain in the system keychain. Remove the GladOffice entry in your keychain app to delete it.',
  forgetFailedDesktop:
    'The system keychain could not be cleared. Remove the GladOffice entry in your keychain app.',
  help_customDesktop:
    'For any service that works like OpenAI’s chat API. Enter its base URL, which usually ends at /v1. Plain http:// works only for localhost.',
  // The desktop and mobile apps keep the Instructions in the app, not in a browser.
  instructionsNoteApp:
    'Standing instructions the AI follows in one editor, such as number formats or brand rules. They are stored in GladOffice on this device and sent with every request from that editor.',
  instructionsSavedApp: 'Saved on this device.',
  // The mobile app: keys in the device's secure storage (the Android Keystore, the iOS
  // Keychain), requests sent by the app (no CORS).
  rememberMobile: 'Remember my keys on this device',
  rememberNoteMobile:
    'Unchecked: memory only, cleared when GladOffice closes. Checked: kept in this device’s secure storage (the Android Keystore or the iOS Keychain) until forgotten. Never use a shared key.',
  storageUnavailableMobile:
    'Secure storage on this device is unavailable. Keys can still be used in memory.',
  savedRememberedMobile:
    'Saved in this device’s secure storage. Nothing is sent until you press Send or Test connection, or start an AI command.',
  sessionNotStoredMobile:
    'Ready for this session. The new key was not stored, but a previously saved key may remain on this device and return after a restart. Clear GladOffice’s storage in your device settings to delete it.',
  forgetPartialMobile:
    'The key is disabled for now, but a previously saved key may remain on this device. Clear GladOffice’s storage in your device settings to delete it.',
  forgetFailedMobile:
    'Secure storage on this device could not be cleared. Clear GladOffice’s storage in your device settings.',
  help_customMobile:
    'For any service that works like OpenAI’s chat API. Enter its base URL, which usually ends at /v1. Plain http:// works only for localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'Requests go straight to api.deepseek.com. Create a key at platform.deepseek.com. deepseek-flash can read images, so it can look at rendered pages; deepseek-v4-pro reads text only.',
  help_openrouter:
    'Requests go straight to openrouter.ai, which passes them on to the model you choose. Create a key at openrouter.ai; Test connection lists its model IDs.',
  thinkingMode: 'Thinking',
  thinkingAuto: 'Auto (by editor)',
  thinkingOn: 'Always on',
  thinkingOff: 'Always off',
  thinkingModeNote:
    'Thinking is slower but makes fewer mistakes. Auto lets the model think in documents, spreadsheets, PDF and code, where accuracy matters, and answers faster in designs, websites, apps, presentations and music.',
  pictures: 'This model can read images',
  picturesNote:
    'Tick it if the model takes images (rendered pages, attached images, annotations). Test connection ticks it when the provider says.',
  modelReadsPictures: 'reads images',
  modelTextOnly: 'text only',
  testConnection: 'Test connection',
  testing: 'Testing the connection…',
  testOk: 'Connected. The key works and the model “{model}” is available.',
  testPictures: 'It can read images, so it can look at rendered pages.',
  testNoPictures: 'It cannot read images, so it cannot look at rendered pages.',
  testModelMissing:
    'Connected and the key works, but this provider does not list the model “{model}”. Choose one of its model IDs.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'The provider rejected the API key. Check that you copied the whole key and that it is still active.',
  problem_rateLimit:
    'The provider’s rate limit or quota was reached. Wait a moment, or check your plan and balance with the provider.',
  problem_quota:
    'The account with this provider has no balance or quota left. Check your plan and balance with the provider.',
  problem_notFound:
    'Nothing was found at this address. Check the base URL: it usually ends at /v1, without /chat/completions.',
  problem_model: 'The provider does not know this model ID. Check the model ID in AI settings.',
  problem_tooLarge:
    'The request was too large for the model. Start a new chat, or attach fewer or smaller files.',
  problem_badRequest:
    'The provider refused the request. Check the model ID in AI settings; some models take no images or tools.',
  problem_server: 'The provider had a problem on its side. Try again in a moment.',
  problem_unreachable:
    'The provider could not be reached. Check your connection and the address. Some services do not accept requests from web pages.',
  problem_offline:
    'Work fully offline is on in Settings, so nothing was sent. Turn it off to use this provider.',
  problem_unreachableDesktop:
    'The provider could not be reached. Check your connection and the address in AI settings.',
  problem_connectionLost:
    'The connection to the provider was lost before the answer finished. Try again.',
  problem_invalidResponse:
    'The provider sent an answer GladOffice could not read. Try again; if it keeps happening, try another model.',
  localAgent: 'Local agent (ACP)',
  help_acp:
    'Runs on a coding agent you installed and logged in to on this computer; its own subscription pays. GladOffice starts it only when you press Send.',
  acpAgent: 'Agent',
  acpCustomAgent: 'Custom agent',
  acpCommand: 'Command',
  acpTermsNote: 'The agent vendor’s own terms apply to using it here.',
  acpChecking: 'Looking for the agent…',
  acpFound: 'Found: {path}',
  acpNotFound: 'Not found on this computer. Install it:',
  acpLogin: 'Then log in:',
  acpNeedsExtension: 'Needs the GladOffice browser extension and connector.',
  acpConnectorLink: 'Get the extension and connector',
  acpSetup: 'Then set up the connector:',
  acpNeedsConnector: 'Needs the GladOffice connector. Set it up:',
  copyCommand: 'Copy',
  commandCopied: 'Copied',
  error_agent: 'Choose a local agent.',
  acpProblem_noHost:
    'Local agents need the GladOffice browser extension and connector, or the desktop app. See AI settings.',
  acpProblem_notFound: 'The agent’s command was not found on this computer. See AI settings.',
  acpProblem_noConnector:
    'The agent cannot reach GladOffice: the connector is not set up. See AI settings.',
  acpProblem_start: 'The agent did not start or did not answer.',
  acpProblem_offline:
    'Work fully offline is on in Settings, so local agents do not start. Turn it off to use one.',
  acpProblem_login: 'The agent needs a login. Log in in a terminal, then try again:',
  acpProblem_exited: 'The agent stopped unexpectedly. Try again.',
  acpProblem_refused: 'The agent refused the request.',
  acpProblem_protocol: 'The agent sent an answer GladOffice could not read.',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
  acpSaved: 'Saved.',
  acpSaveCancelled: 'Cancelled; nothing was changed.',
  copyPromptProvider: 'Copy the prompt to my AI tool (via MCP)',
  help_prompt:
    'Nothing is sent from here. Every AI action copies a prompt; paste it into your own AI tool that is connected to the GladOffice MCP server, and it edits the open document. Set up the connection with npx gladoffice setup.',
  encryptKey: 'Encrypt the API key with a passphrase',
  encryptKeyNote:
    'The key is stored encrypted, and the app asks for the passphrase once per page, before the first request. A forgotten passphrase cannot be recovered: forget the key and enter it again.',
  passphrase: 'Passphrase',
  passphraseConfirm: 'Confirm passphrase',
  passphraseKeep: 'Leave empty to keep the current passphrase',
  error_passphrase: 'Enter the same passphrase in both fields.',
  error_locked: 'The key is still locked. Enter its passphrase to change these settings.',
  unlockTitle: 'Unlock the API key',
  unlockText: 'Enter the passphrase that encrypts your API key in this browser.',
  unlockWrong: 'The passphrase is wrong.',
  unlockButton: 'Unlock',
  unlockCancel: 'Cancel',
}

export type AiPanelKey = keyof typeof en
export type AiPanelStrings = Record<AiPanelKey, string>
