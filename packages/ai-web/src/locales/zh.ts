// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI服务商与本地密钥设置',
  byokTitle: '使用你自己的密钥',
  byokNote:
    'GladOffice没有AI服务器、账号或额度。只有点击“发送”和“测试连接”时才会联系你选择的服务商，服务商可能会收取使用费用。',
  provider: '服务商',
  customProvider: '自定义（兼容OpenAI）',
  customBaseUrl: '自定义API基础URL',
  hostsLabel: '允许连接的其他主机（每行一个）',
  hostsNote: '添加的主机在你刷新页面后生效。',
  hostNotAllowed: '此页面不能连接到{host}。请将其添加到“允许连接的其他主机”中，然后刷新页面。',
  modelId: '模型ID',
  modelPlaceholder: '填写服务商提供的模型ID',
  apiKey: 'API密钥',
  remember: '在此浏览器中记住我的密钥',
  rememberNote:
    '不勾选：仅保存在内存中，关闭或刷新页面即清除。勾选：以未加密形式保存在此浏览器配置文件中，直到你点击“忘记密钥”或清除网站数据。同源脚本和浏览器扩展可能读取它。切勿使用共享的密钥。',
  useSettings: '使用这些设置',
  forgetKey: '忘记密钥',
  askTitle: '询问AI',
  storageUnavailable: '浏览器存储不可用。在允许的情况下，密钥仍可仅在内存中使用。',
  savedRemembered: '已保存在此浏览器中。在你点击“发送”或“测试连接”之前，不会发送任何内容。',
  savedSession:
    '已就绪。密钥会保留到此页面关闭或刷新为止。在你点击“发送”或“测试连接”之前，不会发送任何内容。',
  sessionNotStored:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在浏览器存储中，并在重新加载后恢复。要删除它，请在浏览器设置中清除此网站的数据。',
  saveFailed: '无法保存设置。',
  forgotten: '密钥已清除。',
  forgetPartial:
    '此页面已停用该密钥，但之前保存的密钥可能仍留在浏览器存储中。要删除它，请在浏览器设置中清除此网站的数据。',
  forgetFailed: '无法清除浏览器存储。请在浏览器设置中清除此网站的数据。',
  help_anthropic: '请求会直接发送到api.anthropic.com。你的密钥和你发送的文字只会发到那里。',
  help_openai:
    '请求会直接发送到api.openai.com。密钥保存在此浏览器中，本站的其他脚本和扩展有可能读取它，所以请使用可以撤销的密钥。',
  help_gemini:
    '请求会直接发送到generativelanguage.googleapis.com。密钥通过请求头传送，绝不会出现在地址中。',
  help_custom:
    '适用于任何工作方式类似OpenAI聊天API的服务。请输入它的基础URL，通常以/v1结尾。服务必须接受来自网页的请求；如果不接受，“测试连接”会告诉你。普通的http://只能用于localhost。',
  error_provider: '请选择受支持的AI服务商。',
  error_key: '请输入你自己的API密钥。',
  error_model: '请输入服务商提供的模型ID。',
  error_modelSpaces: '模型ID不能包含空格。',
  error_baseUrl: '请输入服务的完整基础URL，例如https://api.example.com/v1。',
  error_ipv6:
    '本地HTTP端点请使用http://localhost或http://127.0.0.1。浏览器安全策略会阻止IPv6 HTTP。',
  error_https: '自定义端点必须使用HTTPS（localhost可用HTTP）。',
  error_endpointParts: '端点不能包含凭据、查询参数或片段。',
  instructionsTitle: '指令',
  instructionsNote:
    '在某个编辑器中AI始终遵循的指令，例如数字格式或品牌规范。它们保存在此浏览器中，并随该编辑器的每次请求一起发送。',
  instructionsEditor: '编辑器',
  instructionsText: '此编辑器的指令',
  instructionsPlaceholder: '例如：日期使用ISO格式，保留两位小数。',
  saveInstructions: '保存指令',
  instructionsSaved: '已保存在此浏览器中。',
  instructionsFailed: '无法保存指令。',
  editor_docs: '文档',
  editor_sheets: '表格',
  editor_slides: '演示文稿',
  editor_pdf: 'PDF',
  editor_design: '设计、网站和应用',
  editor_code: '代码与文本',
  editor_music: '音乐',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: '在系统钥匙串中记住我的密钥',
  rememberNoteDesktop:
    '不勾选：仅保存在内存中，关闭GladOffice或刷新此窗口即清除。勾选：保存在系统钥匙串（macOS为Keychain，Windows为凭据管理器，Linux为Secret Service）中，直到你点击“忘记密钥”。切勿使用共享的密钥。',
  storageUnavailableDesktop: '系统钥匙串不可用。密钥仍可仅在内存中使用。',
  savedRememberedDesktop:
    '已保存在系统钥匙串中。在你点击“发送”或“测试连接”之前，不会发送任何内容。',
  sessionNotStoredDesktop:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在系统钥匙串中，并在重启后恢复。要删除它，请在钥匙串应用中移除GladOffice的条目。',
  forgetPartialDesktop:
    '此窗口已停用该密钥，但之前保存的密钥可能仍留在系统钥匙串中。要删除它，请在钥匙串应用中移除GladOffice的条目。',
  forgetFailedDesktop: '无法清除系统钥匙串。请在钥匙串应用中移除GladOffice的条目。',
  help_customDesktop:
    '适用于任何工作方式类似OpenAI聊天API的服务。请输入它的基础URL，通常以/v1结尾。普通的http://只能用于localhost。',
  instructionsNoteApp:
    '在某个编辑器中AI始终遵循的指令，例如数字格式或品牌规范。它们保存在此设备上的GladOffice中，并随该编辑器的每次请求一起发送。',
  instructionsSavedApp: '已保存在此设备上。',
  rememberMobile: '在此设备上记住我的密钥',
  rememberNoteMobile:
    '不勾选：仅保存在内存中，关闭GladOffice即清除。勾选：保存在此设备的安全存储（Android Keystore或iOS Keychain）中，直到你点击“忘记密钥”。切勿使用共享的密钥。',
  storageUnavailableMobile: '此设备的安全存储不可用。密钥仍可仅在内存中使用。',
  savedRememberedMobile:
    '已保存在此设备的安全存储中。在你点击“发送”或“测试连接”之前，不会发送任何内容。',
  sessionNotStoredMobile:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在此设备上，并在重启后恢复。要删除它，请在设备设置中清除GladOffice的存储空间。',
  forgetPartialMobile:
    '该密钥暂时已停用，但之前保存的密钥可能仍留在此设备上。要删除它，请在设备设置中清除GladOffice的存储空间。',
  forgetFailedMobile: '无法清除此设备的安全存储。请在设备设置中清除GladOffice的存储空间。',
  help_customMobile:
    '适用于任何工作方式类似OpenAI聊天API的服务。请输入它的基础URL，通常以/v1结尾。普通的http://只能用于localhost。',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    '请求会直接发送到api.deepseek.com。请在platform.deepseek.com创建密钥。deepseek-flash能读取图片，所以可以查看渲染后的页面；deepseek-v4-pro只能读取文字。',
  help_openrouter:
    '请求会直接发送到openrouter.ai，由它转交给你选择的模型。请在openrouter.ai创建密钥；“测试连接”会列出它的模型ID。',
  thinkingMode: '思考',
  thinkingAuto: '自动（按编辑器）',
  thinkingOn: '始终开启',
  thinkingOff: '始终关闭',
  thinkingModeNote:
    '思考更慢，但出错更少。选择“自动”时，模型会在文档、表格、PDF和代码中思考，因为这些场景更看重准确性；在设计、网站、应用、演示文稿和音乐中则回答得更快。',
  pictures: '此模型能读取图片',
  picturesNote:
    '如果模型支持图片（渲染后的页面、附加的图片、标注），请勾选。服务商声明支持时，“测试连接”会自动勾选。',
  modelReadsPictures: '可读取图片',
  modelTextOnly: '仅文字',
  testConnection: '测试连接',
  testing: '正在测试连接…',
  testOk: '已连接。密钥有效，模型“{model}”可用。',
  testPictures: '它能读取图片，所以可以查看渲染后的页面。',
  testNoPictures: '它不能读取图片，所以无法查看渲染后的页面。',
  testModelMissing: '已连接且密钥有效，但此服务商没有列出模型“{model}”。请从它的模型ID中选择一个。',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key: '服务商拒绝了API密钥。请检查是否复制了完整的密钥，以及密钥是否仍然有效。',
  problem_rateLimit:
    '已达到服务商的速率限制或额度上限。请稍等片刻，或到服务商处查看你的套餐和余额。',
  problem_notFound:
    '此地址上没有找到任何内容。请检查基础URL：它通常以/v1结尾，后面不带/chat/completions。',
  problem_model: '服务商不认识这个模型ID。请在AI设置中检查模型ID。',
  problem_tooLarge: '请求对模型来说太大了。请开始新的对话，或附上更少、更小的文件。',
  problem_badRequest: '服务商拒绝了该请求。请在AI设置中检查模型ID；有些模型不接受图片或工具。',
  problem_server: '服务商那边出了问题。请稍后再试。',
  problem_unreachable: '无法连接到服务商。请检查网络连接和地址。有些服务不接受来自网页的请求。',
  problem_unreachableDesktop: '无法连接到服务商。请检查网络连接，以及AI设置中的地址。',
  problem_connectionLost: '回答结束前与服务商的连接中断了。请重试。',
  problem_invalidResponse:
    '服务商发来了GladOffice无法读取的回答。请重试；如果仍然出现，请换一个模型。',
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
} satisfies AiPanelStrings
