// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'इस प्रकार की फ़ाइल संलग्न नहीं की जा सकती। टेक्स्ट, Word, Excel, PowerPoint या PDF फ़ाइलें संलग्न करें।',
  needsOcr: 'छवियाँ संलग्न करने के लिए टेक्स्ट पहचान (OCR) चालू करें।',
  fileTooLarge: 'यह फ़ाइल संलग्न करने के लिए बहुत बड़ी है।',
  totalTooLarge: 'संलग्न फ़ाइलें कुल मिलाकर बहुत बड़ी हैं। एक हटाएँ और फिर कोशिश करें।',
  tooMany: 'बहुत ज़्यादा फ़ाइलें संलग्न हैं। एक हटाएँ और फिर कोशिश करें।',
  unavailable: 'फ़ाइलें संलग्न करना अभी उपलब्ध नहीं है।',
  ocrToggle: 'छवियों और स्कैन किए गए पन्नों में टेक्स्ट पहचानें (OCR, इसी डिवाइस पर)',
} satisfies AgentAttachmentStrings
