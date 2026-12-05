// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'चौड़ाई के हिसाब से फ़िट करें (100% तक)',
  regions: 'ऊपरी बार और एडिटर के बीच जाएँ',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'धुन रिकॉर्ड करें',
  humCountIn: 'शुरुआती गिनती के बाद गाएँ: {beats}',
  humRecording: 'रिकॉर्डिंग चालू है। एक बार में धुन की एक ही पंक्ति गाएँ या गुनगुनाएँ।',
  humLevel: 'इनपुट स्तर',
  humStop: 'रोकें',
  humAnalysing: 'धुन सुनी जा रही है…',
  humSummary: '{bars} बार में {notes} नोट, गाने का स्केल: {key}',
  humPreview: 'सुनाई दिए नोट, बार के क्रम में',
  humGrid: 'ग्रिड',
  humEighths: 'आठवें नोट',
  humSixteenths: 'सोलहवें नोट',
  humOctave: 'सप्तक',
  humOctaveDown: 'एक सप्तक नीचे',
  humOctaveUp: 'एक सप्तक ऊपर',
  humAsSung: 'जैसा गाया',
  humAsSungTooltip: 'नोट जैसे गाए गए हैं वैसे ही लिखें, उन्हें स्केल के स्वरों में न बदलें',
  humToKey: 'स्वरलिपि के स्केल ({key}) में ट्रांसपोज़ करें',
  humInsert: 'सम्मिलित करें',
  humAgain: 'फिर रिकॉर्ड करें',
  humDenied:
    'माइक्रोफ़ोन की अनुमति नहीं मिली। ब्राउज़र की साइट सेटिंग में इस साइट को माइक्रोफ़ोन इस्तेमाल करने दें, फिर कोशिश करें।',
  humNoMicrophone: 'कोई माइक्रोफ़ोन नहीं मिला। माइक्रोफ़ोन कनेक्ट करके फिर कोशिश करें।',
  humUnsupported: 'यह ब्राउज़र माइक्रोफ़ोन से रिकॉर्ड नहीं कर सकता।',
  humNothing:
    'कोई धुन सुनाई नहीं दी। थोड़ी ऊँची आवाज़ में गाएँ या गुनगुनाएँ, एक बार में एक ही स्वर।',
  humFailed: 'धुन रिकॉर्ड नहीं हो सकी: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
