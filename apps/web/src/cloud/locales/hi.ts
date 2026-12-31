// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive एक अलग विंडो में खुलता है.',
  cloudGoOn: 'आगे बढ़ें',
  cloudWaiting: 'Google की विंडो में आगे बढ़ें. वहाँ काम पूरा होते ही विंडो अपने आप बंद हो जाएगी.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'विंडो फिर से खोलें',
  cloudWindowDone: 'हो गया. आप यह विंडो बंद कर सकते हैं.',
  cloudSaveWhere: 'Google Drive में इसे कहाँ सहेजें?',
  cloudMyDrive: 'मेरी ड्राइव',
  cloudChooseFolder: 'फ़ोल्डर चुनें…',
  cloudChanged:
    'यहाँ खोलने के बाद {name} में Google Drive पर बदलाव हुए हैं. इसे अपने वर्शन से बदलें या अपना वर्शन एक कॉपी के रूप में सहेजें?',
  cloudSaveCopy: 'कॉपी के रूप में सहेजें',
  cloudKept: 'आपके बदलाव इस डिवाइस पर सुरक्षित हैं.',
  cloudError_offline: 'Google Drive से कनेक्ट नहीं हो सका. कनेक्शन जाँचें.',
  'cloudError_signed-out': 'Google Drive ने साइन-इन स्वीकार नहीं किया.',
  cloudError_gone: 'फ़ाइल अब Google Drive में नहीं है या इस Google खाते से उसे खोला नहीं जा सकता.',
  cloudError_denied: 'Google Drive इस फ़ाइल या फ़ोल्डर पर यह कार्रवाई करने की अनुमति नहीं देता.',
  cloudError_busy: 'Google Drive अभी व्यस्त है. कुछ मिनट बाद फिर कोशिश करें.',
  cloudError_full: 'इस Google Drive में जगह नहीं बची है.',
  'cloudError_google-format':
    'यह Google दस्तावेज़ है. Google Drive से इसे Office फ़ाइल के रूप में डाउनलोड करें, फिर डाउनलोड की गई फ़ाइल खोलें.',
  'cloudError_too-large':
    'इस ब्राउज़र में 5 MB से बड़ी फ़ाइलें Google Drive में नहीं सहेजी जा सकतीं.',
  cloudError_unconfirmed: 'Google Drive ने पूरी फ़ाइल मिलने की पुष्टि नहीं की.',
  cloudError_failed: 'Google Drive से त्रुटि संदेश मिला.',
} satisfies Record<keyof typeof en, string>
