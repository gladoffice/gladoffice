// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'שינויים בתור',
  count: '{count} / {max}',
  locate: 'איתור הקטע',
  edit: 'עריכת ההנחיה',
  instruction: 'הנחיה',
  discard: 'הסרת השינוי מהתור',
  clear: 'ניקוי התור',
  confirmClear: 'להסיר את כל השינויים מהתור? מספר: {count}',
  send: 'שליחת השינויים שבתור',
  orphan: 'הקטע המקורי אינו זמין עוד.',
  unavailable: 'לא ניתן היה להכין את השינויים שבתור. יש לבדוק את התור ולנסות שוב.',
  fold: 'הצגה או הסתרה של השינויים שבתור',
} satisfies AgentPanelQueueStrings
