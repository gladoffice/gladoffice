// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI 服务商与本地密钥设置',
  byokTitle: '使用你自己的密钥',
  byokNote:
    'GladOffice 没有 AI 服务器、账号或额度。只有点击“发送”时才会联系你选择的服务商，并可能产生其 API 费用。',
  provider: '服务商',
  customProvider: '自定义（兼容 OpenAI）',
  customBaseUrl: '自定义 API 基础 URL',
  modelId: '模型 ID',
  modelPlaceholder: '填写服务商提供的模型 ID',
  apiKey: 'API 密钥',
  remember: '在此浏览器中记住我的密钥',
  rememberNote:
    '不勾选：仅保存在内存中，关闭或刷新页面即清除。勾选：以未加密形式保存在此浏览器配置文件中，直到你忘记密钥或清除网站数据。此来源上的脚本和浏览器扩展可能读取它。切勿使用共享的密钥。',
  useSettings: '使用这些设置',
  forgetKey: '忘记密钥',
  askTitle: '询问 AI',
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
    '直连请求会带上 Anthropic 要求的 direct-browser-access 请求头。你的密钥和所选文字只会发送到 api.anthropic.com。',
  help_openai:
    '直连请求发送到 api.openai.com。OpenAI 建议把密钥放在服务器端；在浏览器中使用个人密钥会让脚本和扩展有机会读取它。CORS 支持可能因端点或账号而异。',
  help_gemini:
    '直连请求发送到 generativelanguage.googleapis.com，密钥放在请求头中，绝不出现在 URL 里。Google 建议把生产密钥放在服务器端。',
  help_custom:
    '请使用你信任的端点。它必须支持 POST /chat/completions，以及允许你的来源、Content-Type 和 Authorization 的 OPTIONS 预检。GladOffice 无法绕过 CORS。HTTP 仅允许用于 localhost 或 127.0.0.1，并受浏览器本地网络权限限制。',
  error_provider: '请选择受支持的 AI 服务商。',
  error_key: '请输入你自己的 API 密钥。',
  error_model: '请输入服务商提供的模型 ID。',
  error_modelSpaces: '模型 ID 不能包含空格。',
  error_baseUrl: '请输入完整的自定义 API 基础 URL。',
  error_ipv6:
    '本地 HTTP 端点请使用 http://localhost 或 http://127.0.0.1。浏览器安全策略会阻止 IPv6 HTTP。',
  error_https: '自定义端点必须使用 HTTPS（localhost 可用 HTTP）。',
  error_endpointParts: '端点不能包含凭据、查询参数或片段。',
  decisionsTitle: '决策',
  decisionsNote:
    '有些步骤需要做选择，而不是写内容，例如选择合适的布局。默认由你的聊天模型处理，也可以选择通过 OpenRouter 使用决策模型 Jev。',
  decisionsChatModel: '使用聊天模型',
  decisionsJev: '通过 OpenRouter 使用 Jev',
  openRouterKey: 'OpenRouter API 密钥',
  help_jev:
    '只有步骤需要决策时，才会使用此密钥向 openrouter.ai 发送请求。密钥遵循上方的“记住密钥”设置。',
  error_decisionsKey: '请输入用于 Jev 的 OpenRouter API 密钥。',
  error_decisionsKeyRejected: 'OpenRouter 拒绝了用于 Jev 决策的密钥。请在 AI 设置中检查密钥。',
} satisfies AiPanelStrings
