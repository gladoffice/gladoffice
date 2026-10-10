// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/hi.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI जाँच',
    prompt:
      'इस शीट में समस्याएँ जाँचें: 1) सूत्र त्रुटियाँ (#REF!, #DIV/0! आदि), ऐसी रेंज जो पूरा डेटा कवर नहीं करतीं, योग पंक्तियों में छूटे कॉलम; 2) एक ही कॉलम में संख्या और टेक्स्ट का मिश्रण, असंगत दिनांक प्रारूप, स्पष्ट विषम मान और डुप्लिकेट पंक्तियाँ; 3) योग का विवरण से मेल न खाना, प्रतिशत कॉलम का जोड़ 100% न होना। मिली समस्याएँ सूचीबद्ध करें और सुधार सुझाएँ',
  },
  'sheets.analyze': {
    label: 'AI विश्लेषण',
    prompt: 'इस शीट के डेटा का विश्लेषण करें और मुख्य निष्कर्ष, रुझान और विसंगतियों का सारांश दें',
  },
  'sheets.translate': {
    label: 'अनुवाद करें',
    prompt: 'चयनित रेंज के पाठ का {language} में अनुवाद करें और अनुवाद उन्हीं सेल में लिखें।',
  },
} satisfies AgentPanelSheetsPresetStrings
