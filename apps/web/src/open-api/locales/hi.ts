// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'यह पेज वे फ़ाइलें खोलता है जो दूसरी वेबसाइटें GladOffice को भेजती हैं। अभी कोई वेबसाइट फ़ाइल नहीं भेज रही है।',
  openHome: 'GladOffice पर जाएँ',
  openWaiting: '{site} से फ़ाइल का इंतज़ार…',
  openAsk: '{site}, {name} को GladOffice में खोलना चाहती है',
  openAskMore:
    'फ़ाइल इस डिवाइस पर खुलती है। जब आप इसे GladOffice में सहेजते हैं, तो संपादित फ़ाइल वापस {site} को जाती है।',
  openOpen: 'खोलें',
  openCancel: 'रद्द करें',
  openDone: 'हो गया। आप यह टैब बंद कर सकते हैं।',
  openKeep: 'संपादन करते समय यह टैब खुला रखें',
  openKeepMore:
    '{name} नए टैब में खुल गई। वहाँ सहेजने पर यह इस टैब के ज़रिए {site} को वापस जाती है।',
  openAgain: 'फिर खोलें',
  openDownloadAsk: '{site} से {name} डाउनलोड करके GladOffice में खोलें?',
  openDownloadMore:
    '{site} को पता चलेगा कि आपने फ़ाइल डाउनलोड की। आपके संपादन वहाँ वापस नहीं जाते।',
  openDownload: 'डाउनलोड करें',
  openLoading: '{site} से {name} डाउनलोड हो रही है…',
  openReady: '{name} डाउनलोड हो गई',
  openKeepHere: '{name} नए टैब में खुल गई। आप यह टैब बंद कर सकते हैं।',
  openFailed:
    '{name} डाउनलोड नहीं हो सकी। हो सकता है वह अब मौजूद न हो, या {site} दूसरी वेबसाइटों को उसे पढ़ने न देती हो।',
  openTryAgain: 'फिर कोशिश करें',
  sentGone: 'फ़ाइल अब वहाँ नहीं है। उसे वेबसाइट से फिर खोलें।',
  sentSavesBack: '{name} सहेजने पर वह वापस {site} को भेजी जाती है।',
  send_closed:
    'इस फ़ाइल को {site} से जोड़ने वाला टैब बंद है, इसलिए इसे वापस नहीं भेजा जा सकता। आपके बदलाव इस डिवाइस पर सुरक्षित हैं।',
  send_refused: '{site} ने फ़ाइल नहीं ली। आपके बदलाव इस डिवाइस पर सुरक्षित हैं।',
  send_silent: '{site} ने फ़ाइल मिलने की पुष्टि नहीं की। आपके बदलाव इस डिवाइस पर सुरक्षित हैं।',
} satisfies Record<keyof typeof en, string>
