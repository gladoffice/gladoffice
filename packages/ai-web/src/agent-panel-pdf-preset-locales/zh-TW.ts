// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: '摘要',
    prompt:
      '為已擷取的選取範圍製作摘要；如果未擷取任何選取範圍，則為PDF製作摘要。只有在範圍允許時才能讀取更多頁面。保持PDF不變。',
  },
  'pdf.key-points': {
    label: '重點',
    prompt: '列出已擷取選取範圍的重點；如果未擷取任何選取範圍，則列出PDF的重點。保持PDF不變。',
  },
  'pdf.review-summary': {
    label: '審閱摘要',
    prompt:
      '彙整已擷取選取範圍中的問題、疑問和後續事項。沒有選取範圍時，讀取PDF及其審閱註解。保持PDF不變。',
  },
  'pdf.process-notes': {
    label: '處理註解',
    prompt:
      '在目前範圍內讀取PDF的審閱註解，並提出下一步行動建議。在套用使用者未要求的文件變更前，先詢問使用者。',
  },
  'pdf.fill-form': {
    label: '填寫表單',
    prompt:
      '檢查可編輯的表單欄位。詢問缺少的答案，絕不編造個人資訊。只填寫使用者明確提供的值。絕不簽名、儲存或匯出。',
  },
  'pdf.explain': {
    label: '解釋選取範圍',
    prompt: '只解釋已擷取的所選文字。保持PDF不變。',
  },
  'pdf.translate': {
    label: '翻譯選取範圍',
    prompt:
      '只將已擷取的所選文字翻譯成使用者要求的語言。如果未指定目標語言，先詢問使用者。在對話中顯示譯文，並保持PDF不變，除非使用者明確要求取代文字。',
  },
  'pdf.rewrite': {
    label: '改寫選取範圍',
    prompt:
      '在不編造事實或改變原意的前提下，提高已擷取所選文字的清晰度。使用選取範圍取代工具，僅在該已擷取選取範圍內套用改寫。絕不儲存或匯出。',
  },
  'pdf.redact': {
    label: '塗黑選取範圍',
    prompt:
      '使用選取範圍塗黑工具，僅對已擷取的所選文字套用真正移除內容的塗黑操作。不要塗黑任何其他內容。絕不儲存或匯出。告知使用者：只有當該操作仍是最新編輯時才能復原。',
  },
} satisfies AgentPanelPdfPresetStrings
