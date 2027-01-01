// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: '{service} से साइन इन करें',
  useToken: 'इसके बजाय ऐक्सेस टोकन इस्तेमाल करें',
  signedInAs: '{name} के रूप में साइन इन',
  signedIn: 'साइन इन है',
  signOut: 'साइन आउट करें',
  enterCode: 'यह कोड GitHub पर डालें:',
  copy: 'कॉपी करें',
  copied: 'कॉपी हो गया',
  openService: '{service} खोलें',
  waiting: '{service} की प्रतीक्षा है…',
  cancel: 'रद्द करें',
  goBack: 'GladOffice पर वापस जाएँ। आप यह पेज बंद कर सकते हैं।',
  session: 'सिस्टम कीचेन उपलब्ध नहीं है: साइन-इन GladOffice बंद करने तक ही रखा जाएगा।',
  failedDenied: 'साइन-इन अस्वीकार कर दिया गया।',
  failedExpired: 'साइन-इन का समय खत्म हो गया। फिर से कोशिश करें।',
  failedPort:
    'इस कंप्यूटर का कोई दूसरा प्रोग्राम साइन-इन रोक रहा है। उसे बंद करें या ऐक्सेस टोकन इस्तेमाल करें।',
  failedOffline: '{service} तक पहुँचा नहीं जा सका। अपना कनेक्शन जाँचें।',
  failedBusy: '{service} व्यस्त है। बाद में फिर से कोशिश करें।',
  failed: 'साइन-इन विफल रहा: {error}',
  signedOut: 'आपका साइन-इन समाप्त हो गया है। फिर से साइन इन करें।',
  repository: 'रिपॉज़िटरी',
  chooseRepository: 'रिपॉज़िटरी चुनें',
  loading: 'लोड हो रहा है…',
  createRepository: 'रिपॉज़िटरी बनाएँ',
  allowRepository: 'GladOffice को रिपॉज़िटरी इस्तेमाल करने दें',
  noRepository:
    'GladOffice को अभी किसी रिपॉज़िटरी की अनुमति नहीं है। GitHub पर कोई चुनें या पहले एक बनाएँ।',
  repositoryRefused:
    'GladOffice को इस रिपॉज़िटरी में लिखने की अनुमति नहीं है। इसे “GladOffice को रिपॉज़िटरी इस्तेमाल करने दें” से चुनें।',
  account: 'खाता',
  chooseAccount: 'खाता चुनें',
  accountRefused:
    'Cloudflare ने इसकी अनुमति नहीं दी। साइन आउट करें, फिर सही खाते में साइन इन करें।',
  tokenPage: 'GitHub पर टोकन पेज खोलें',
  tokenRepository: 'वहाँ रिपॉज़िटरी चुनें और टोकन बनाएँ।',
  tokenPaste: 'टोकन यहाँ पेस्ट करें।',
  importSteps: 'वहाँ GitHub और {repository} चुनें, फिर Save and Deploy दबाएँ।',
} satisfies Record<keyof typeof en, string>
