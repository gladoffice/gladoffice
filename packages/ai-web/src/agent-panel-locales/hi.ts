// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'AI सहायक',
  close: 'AI पैनल बंद करें',
  conversation: 'बातचीत',
  you: 'आप',
  assistant: 'सहायक',
  empty: 'सवाल पूछें या इस दस्तावेज़ में किए जाने वाले बदलाव का वर्णन करें।',
  prompt: 'आपका संदेश',
  placeholder: 'आप क्या करना चाहेंगे?',
  send: 'भेजें',
  stop: 'रोकें',
  preparing: 'आपका अनुरोध तैयार किया जा रहा है…',
  running: 'काम जारी है…',
  stopping: 'रोका जा रहा है और पूरे हुए बदलावों की जाँच की जा रही है…',
  indeterminate: 'बदलावों की स्थिति अनिश्चित है। आगे बढ़ने से पहले जाँच करें।',
  disposed: 'इस दस्तावेज़ का सत्र बंद हो गया है।',
  reconcile: 'बदलावों की स्थिति जाँचें',
  attach: 'फ़ाइलें संलग्न करें',
  attaching: 'अटैचमेंट तैयार किए जा रहे हैं…',
  attachments: 'अटैचमेंट',
  removeAttachment: '{name} हटाएँ',
  selection: 'चुना गया संदर्भ',
  clearSelection: 'चुना गया संदर्भ साफ़ करें',
  queue: 'चयनों की कतार',
  useSelection: '{name} इस्तेमाल करें',
  removeSelection: 'कतार से चयन {name} हटाएँ',
  presets: 'सुझाए गए प्रॉम्प्ट',
  restorePrompt: 'पिछला प्रॉम्प्ट इस्तेमाल करें',
  changes: 'बदलाव',
  changeCount: 'बदलाव: {count}',
  undoTool: 'बदलाव पूर्ववत करें',
  undoRun: 'इस बार किए गए बदलाव पूर्ववत करें',
  undoPending: 'पूर्ववत किया जा रहा है…',
  undone: 'पूर्ववत किया गया',
  undoConflict: 'ये बदलाव बाद के काम से टकराते हैं। कुछ भी पूर्ववत नहीं किया गया।',
  undoExpired: 'इन बदलावों को अब पूर्ववत नहीं किया जा सकता।',
  undoIndeterminate: 'पूर्ववत करने की स्थिति अनिश्चित है। आगे बढ़ने से पहले जाँच करें।',
  undoTailOnly: 'इन बदलावों को तभी पूर्ववत किया जा सकता है जब ये सबसे हाल के संपादन हों।',
  requestFailed: 'अनुरोध पूरा नहीं किया जा सका। आपका न भेजा गया ड्राफ़्ट सुरक्षित है।',
  attachmentFailed: 'अटैचमेंट तैयार नहीं किए जा सके।',
  actionFailed: 'कार्रवाई पूरी नहीं की जा सकी।',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'नया अनुरोध भेजने के लिए सेटिंग में प्रदाता कॉन्फ़िगर करें।',
  tools: 'टूल गतिविधि',
  toolRunning: '{name} चलाया जा रहा है…',
  toolFailed: 'टूल विफल हुआ',
  keyboardHint: 'भेजने के लिए Enter · नई पंक्ति के लिए Shift+Enter · रोकने के लिए Esc',
  noSaveNote: 'AI के बदलाव अपने-आप सहेजे नहीं जाते।',
  copyReply: 'उत्तर कॉपी करें',
  copied: 'कॉपी किया गया',
  continue: 'जारी रखें',
  incomplete: 'उत्तर पूरा होने से पहले ही रुक गया।',
  trackRevisions: 'AI के संपादनों को परिवर्तन के रूप में ट्रैक करें',
} satisfies AgentPanelStrings
