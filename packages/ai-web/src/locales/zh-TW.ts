// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI 服務商與本機金鑰設定',
  byokTitle: '使用你自己的金鑰',
  byokNote:
    'GladOffice 沒有 AI 伺服器、帳號或額度。只有按下「傳送」時才會聯絡你選擇的服務商，並可能產生其 API 費用。',
  provider: '服務商',
  customProvider: '自訂（相容 OpenAI）',
  customBaseUrl: '自訂 API 基礎 URL',
  modelId: '模型 ID',
  modelPlaceholder: '填入服務商提供的模型 ID',
  apiKey: 'API 金鑰',
  remember: '在這個瀏覽器中記住我的金鑰',
  rememberNote:
    '未勾選：只存在記憶體中，關閉或重新載入頁面即清除。勾選：以未加密形式儲存在這個瀏覽器設定檔中，直到你忘記金鑰或清除網站資料。此來源上的指令碼和瀏覽器擴充功能可能讀取它。切勿使用共用的金鑰。',
  useSettings: '使用這些設定',
  forgetKey: '忘記金鑰',
  askTitle: '詢問 AI',
  askNote: '回答僅供參考，使用前請先核對。此面板不會自動編輯文件。',
  conversation: 'AI 對話',
  yourMessage: '你的訊息',
  promptPlaceholder: '寫下請求，或貼上需要協助的文字',
  includeContext: '在此請求中包含目前文件的文字',
  send: '傳送給服務商',
  stop: '停止',
  storageUnavailable: '無法使用瀏覽器儲存空間。在允許的情況下，金鑰仍可只在記憶體中使用。',
  savedRemembered: '已儲存在這個瀏覽器中。沒有發出任何網路請求。',
  savedSession: '本次工作階段可用。沒有發出任何網路請求。',
  sessionNotStored:
    '本次工作階段可用。新金鑰未被儲存，但先前儲存的金鑰可能仍留在瀏覽器儲存空間中，並在重新載入後恢復。若要移除，請在瀏覽器設定中清除此網站的資料。',
  saveFailed: '無法儲存設定。',
  forgotten: '金鑰和本次對話已清除。',
  forgetPartial:
    '此頁面已停用該金鑰，但先前儲存的金鑰可能仍留在瀏覽器儲存空間中。若要移除，請在瀏覽器設定中清除此網站的資料。',
  forgetFailed: '無法清除瀏覽器儲存空間。請在瀏覽器設定中清除此網站的資料。',
  chooseProviderFirst: '請先在上方選擇服務商並套用金鑰設定。',
  waitingFor: '正在等待 {provider}…',
  you: '你',
  ai: 'AI',
  noText: '沒有傳回任何文字。',
  maxTokens: '服務商在達到輸出 token 上限時停止了。',
  requestFailed: 'AI 請求失敗。',
  help_anthropic:
    '直連請求會帶上 Anthropic 要求的 direct-browser-access 標頭。你的金鑰和所選文字只會傳送到 api.anthropic.com。',
  help_openai:
    '直連請求傳送到 api.openai.com。OpenAI 建議把金鑰放在伺服器端；在瀏覽器中使用個人金鑰會讓指令碼和擴充功能有機會讀取它。CORS 支援可能因端點或帳號而異。',
  help_gemini:
    '直連請求傳送到 generativelanguage.googleapis.com，金鑰放在標頭中，絕不出現在 URL 裡。Google 建議把正式環境的金鑰放在伺服器端。',
  help_custom:
    '請使用你信任的端點。它必須支援 POST /chat/completions，以及允許你的來源、Content-Type 和 Authorization 的 OPTIONS 預檢。GladOffice 無法繞過 CORS。HTTP 只允許用於 localhost 或 127.0.0.1，並受瀏覽器本機網路權限限制。',
  error_provider: '請選擇支援的 AI 服務商。',
  error_key: '請輸入你自己的 API 金鑰。',
  error_model: '請輸入服務商提供的模型 ID。',
  error_modelSpaces: '模型 ID 不能包含空格。',
  error_baseUrl: '請輸入完整的自訂 API 基礎 URL。',
  error_ipv6:
    '本機 HTTP 端點請使用 http://localhost 或 http://127.0.0.1。瀏覽器安全性原則會封鎖 IPv6 HTTP。',
  error_https: '自訂端點必須使用 HTTPS（localhost 可用 HTTP）。',
  error_endpointParts: '端點不能包含認證資訊、查詢參數或片段。',
} satisfies AiPanelStrings
