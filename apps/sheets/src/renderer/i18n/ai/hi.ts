// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const hi = {
  aiOpenAssistant: 'AI सहायक खोलें',
  aiAskBtn: 'AI से पूछें',
  aiCheckBtn: 'AI जाँच',
  aiCheckPrompt:
    'इस शीट में समस्याएँ जाँचें: 1) सूत्र त्रुटियाँ (#REF!, #DIV/0! आदि), ऐसी रेंज जो पूरा डेटा कवर नहीं करतीं, योग पंक्तियों में छूटे कॉलम; 2) एक ही कॉलम में संख्या और टेक्स्ट का मिश्रण, असंगत दिनांक प्रारूप, स्पष्ट विषम मान और डुप्लिकेट पंक्तियाँ; 3) योग का विवरण से मेल न खाना, प्रतिशत कॉलम का जोड़ 100% न होना। मिली समस्याएँ सूचीबद्ध करें और सुधार सुझाएँ',
  aiAnalyzeBtn: 'AI विश्लेषण',
  aiAnalyzePrompt:
    'इस शीट के डेटा का विश्लेषण करें और मुख्य निष्कर्ष, रुझान और विसंगतियों का सारांश दें',
  aiComposerPlaceholder: 'AI से इस कार्यपुस्तिका का विश्लेषण या संशोधन करने को कहें…',
  aiSend: 'भेजें',
  aiCancel: 'रद्द करें',
  aiToolWorkbookContext: 'कार्यपुस्तिका की जानकारी पढ़ें',
  aiToolReadRange: 'रेंज पढ़ें',
  aiToolReadRangeOf: 'रेंज {range} पढ़ें',
  aiToolAggregate: 'रेंज की सांख्यिकी निकालें',
  aiToolAggregateOf: 'रेंज {range} की सांख्यिकी निकालें',
  aiToolLoadGuide: 'मार्गदर्शिका लोड करें',
  aiToolLoadGuideOf: 'मार्गदर्शिकाएँ {names} लोड करें',
  aiToolReadFormats: 'स्वरूप पढ़ें',
  aiToolReadFormatsOf: 'स्वरूप {range} पढ़ें',
  aiToolSheetFeatures: 'शीट सुविधाओं की स्थिति पढ़ें',
  aiToolReadCells: 'सेल पढ़ें',
  aiToolReadCellsCount: '{count} सेल पढ़ें',
  aiToolPropose: 'बदलाव की योजना बनाएँ',
  aiToolCreateDocument: 'नई फ़ाइल बनाएँ',
  aiToolFindCells: 'सेल खोजें',
  aiToolFindCellsOf: '"{query}" खोजा गया ({count} मिलान)',
  aiToolFindErrors: 'सूत्र त्रुटियों की जाँच ({count})',
  aiToolSelectRange: 'रेंज चुनें',
  aiToolSelectRangeOf: '{range} चुना गया',
  aiToolTracePrecedents: 'पूर्ववर्ती सेल ट्रेस करें',
  aiToolTracePrecedentsOf: '{address} के पूर्ववर्ती सेल ट्रेस किए गए',
  aiToolTraceDependents: 'आश्रित सेल ट्रेस करें',
  aiToolTraceDependentsOf: '{address} के आश्रित सेल ट्रेस किए गए ({count})',
} satisfies Record<keyof typeof zh, string>
