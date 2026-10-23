// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI服务商与本地密钥设置',
  byokTitle: '使用你自己的密钥',
  byokNote:
    'GladOffice没有AI服务器、账号或额度。只有点击“发送”时才会联系你选择的服务商，并可能产生其API费用。',
  provider: '服务商',
  customProvider: '自定义（兼容OpenAI）',
  customBaseUrl: '自定义API基础URL',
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
  savedRemembered: '已保存在此浏览器中。没有发出任何网络请求。',
  savedSession: '本次会话可用。没有发出任何网络请求。',
  sessionNotStored:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在浏览器存储中，并在重新加载后恢复。要删除它，请在浏览器设置中清除此网站的数据。',
  saveFailed: '无法保存设置。',
  forgotten: '密钥已清除。',
  forgetPartial:
    '此页面已停用该密钥，但之前保存的密钥可能仍留在浏览器存储中。要删除它，请在浏览器设置中清除此网站的数据。',
  forgetFailed: '无法清除浏览器存储。请在浏览器设置中清除此网站的数据。',
  help_anthropic:
    '直连请求会带上Anthropic要求的direct-browser-access请求头。你的密钥和所选文字只会发送到api.anthropic.com。',
  help_openai:
    '直连请求发送到api.openai.com。OpenAI建议把密钥放在服务器端；在浏览器中使用个人密钥会让脚本和扩展有机会读取它。CORS支持可能因端点或账号而异。',
  help_gemini:
    '直连请求发送到generativelanguage.googleapis.com，密钥放在请求头中，绝不出现在URL里。Google建议把生产密钥放在服务器端。',
  help_custom:
    '请使用你信任的端点。它必须支持POST /chat/completions，以及允许你的来源、Content-Type和Authorization的OPTIONS预检。GladOffice无法绕过CORS。HTTP仅允许用于localhost或127.0.0.1，并受浏览器本地网络权限限制。',
  error_provider: '请选择受支持的AI服务商。',
  error_key: '请输入你自己的API密钥。',
  error_model: '请输入服务商提供的模型ID。',
  error_modelSpaces: '模型ID不能包含空格。',
  error_baseUrl: '请输入完整的自定义API基础URL。',
  error_ipv6:
    '本地HTTP端点请使用http://localhost或http://127.0.0.1。浏览器安全策略会阻止IPv6 HTTP。',
  error_https: '自定义端点必须使用HTTPS（localhost可用HTTP）。',
  error_endpointParts: '端点不能包含凭据、查询参数或片段。',
  decisionsTitle: '决策',
  decisionsNote:
    '有些步骤需要做选择，而不是写内容，例如选择合适的布局。默认由你的聊天模型处理，也可以选择通过OpenRouter使用决策模型Jev。',
  decisionsChatModel: '使用聊天模型',
  decisionsJev: '通过OpenRouter使用Jev',
  openRouterKey: 'OpenRouter API密钥',
  help_jev:
    '只有步骤需要决策时，才会使用此密钥向openrouter.ai发送请求。密钥遵循上方的“记住密钥”设置。',
  error_decisionsKey: '请输入用于Jev的OpenRouter API密钥。',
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
  editor_slides: '幻灯片',
  editor_pdf: 'PDF',
  editor_design: '设计、网站和应用',
  editor_code: '代码与文本',
  editor_music: 'Music',
  error_decisionsKeyRejected: 'OpenRouter拒绝了用于Jev决策的密钥。请在AI设置中检查密钥。',
  rememberDesktop: '在系统钥匙串中记住我的密钥',
  rememberNoteDesktop:
    '不勾选：仅保存在内存中，关闭GladOffice或刷新此窗口即清除。勾选：保存在系统钥匙串（macOS为Keychain，Windows为凭据管理器，Linux为Secret Service）中，直到你点击“忘记密钥”。切勿使用共享的密钥。',
  storageUnavailableDesktop: '系统钥匙串不可用。密钥仍可仅在内存中使用。',
  savedRememberedDesktop: '已保存在系统钥匙串中。没有发出任何网络请求。',
  sessionNotStoredDesktop:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在系统钥匙串中，并在重启后恢复。要删除它，请在钥匙串应用中移除GladOffice的条目。',
  forgetPartialDesktop:
    '此窗口已停用该密钥，但之前保存的密钥可能仍留在系统钥匙串中。要删除它，请在钥匙串应用中移除GladOffice的条目。',
  forgetFailedDesktop: '无法清除系统钥匙串。请在钥匙串应用中移除GladOffice的条目。',
  help_customDesktop:
    '请使用你信任的端点。它必须支持POST /chat/completions。桌面应用会自行发送请求，因此不受CORS限制。HTTP仅允许用于localhost或127.0.0.1。',
  decisionsNoteDesktop:
    '有些步骤需要做选择，而不是写内容，例如选择合适的布局。默认由你的聊天模型处理，也可以选择通过OpenRouter或TypeSafe使用决策模型Jev。',
  decisionsJevTypeSafe: '通过TypeSafe使用Jev',
  typeSafeKey: 'TypeSafe API密钥',
  help_jevTypeSafe:
    '只有步骤需要决策时，才会使用此密钥向api.typesafe.ai发送请求。密钥遵循上方的“记住密钥”设置。',
  error_decisionsKeyTypeSafe: '请输入用于Jev的TypeSafe API密钥。',
  error_decisionsKeyRejectedTypeSafe: 'TypeSafe拒绝了用于Jev决策的密钥。请在AI设置中检查密钥。',
  instructionsNoteApp:
    '在某个编辑器中AI始终遵循的指令，例如数字格式或品牌规范。它们保存在此设备上的GladOffice中，并随该编辑器的每次请求一起发送。',
  instructionsSavedApp: '已保存在此设备上。',
  rememberMobile: '在此设备上记住我的密钥',
  rememberNoteMobile:
    '不勾选：仅保存在内存中，关闭GladOffice即清除。勾选：保存在此设备的安全存储（Android Keystore或iOS Keychain）中，直到你点击“忘记密钥”。切勿使用共享的密钥。',
  storageUnavailableMobile: '此设备的安全存储不可用。密钥仍可仅在内存中使用。',
  savedRememberedMobile: '已保存在此设备的安全存储中。没有发出任何网络请求。',
  sessionNotStoredMobile:
    '本次会话可用。新密钥未被保存，但之前保存的密钥可能仍留在此设备上，并在重启后恢复。要删除它，请在设备设置中清除GladOffice的存储空间。',
  forgetPartialMobile:
    '该密钥暂时已停用，但之前保存的密钥可能仍留在此设备上。要删除它，请在设备设置中清除GladOffice的存储空间。',
  forgetFailedMobile: '无法清除此设备的安全存储。请在设备设置中清除GladOffice的存储空间。',
  help_customMobile:
    '请使用你信任的端点。它必须支持POST /chat/completions。应用会自行发送请求，因此不受CORS限制。HTTP仅允许用于localhost或127.0.0.1。',
} satisfies AiPanelStrings
