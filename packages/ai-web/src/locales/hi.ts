// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'AI प्रदाता और लोकल कुंजी सेटिंग',
  byokTitle: 'अपनी कुंजी इस्तेमाल करें',
  byokNote:
    'GladOffice का कोई AI सर्वर, खाता या क्रेडिट नहीं है। केवल “भेजें” और “कनेक्शन जाँचें” आपके चुने हुए प्रदाता से संपर्क करते हैं, और प्रदाता अपने उपयोग के लिए शुल्क ले सकता है।',
  provider: 'प्रदाता',
  customProvider: 'कस्टम OpenAI-संगत',
  customBaseUrl: 'कस्टम API बेस URL',
  hostsLabel: 'अन्य होस्ट जिनसे ऐप कनेक्ट हो सकता है (प्रति पंक्ति एक)',
  hostsNote: 'जोड़े गए होस्ट पेज को पुनः लोड करने के बाद लागू होते हैं।',
  hostNotAllowed:
    'इस पेज को {host} से कनेक्ट करने की अनुमति नहीं है। इसे “अन्य होस्ट जिनसे ऐप कनेक्ट हो सकता है” में जोड़ें, फिर पेज को पुनः लोड करें।',
  modelId: 'मॉडल ID',
  modelPlaceholder: 'अपने प्रदाता का मॉडल ID डालें',
  apiKey: 'API कुंजी',
  remember: 'इस ब्राउज़र में मेरी कुंजी याद रखें',
  rememberNote:
    'अनचेक: कुंजी केवल मेमोरी में रहती है और पेज बंद या रीलोड होने पर मिट जाती है। चेक: इस ब्राउज़र प्रोफ़ाइल में बिना एन्क्रिप्शन के तब तक रहती है जब तक आप “कुंजी हटाएँ” नहीं चुनते या साइट डेटा साफ़ नहीं करते। इस ओरिजिन की स्क्रिप्ट और ब्राउज़र एक्सटेंशन इसे पढ़ सकते हैं। कभी भी साझा कुंजी इस्तेमाल न करें।',
  useSettings: 'ये सेटिंग इस्तेमाल करें',
  forgetKey: 'कुंजी हटाएँ',
  askTitle: 'AI से पूछें',
  storageUnavailable:
    'ब्राउज़र स्टोरेज उपलब्ध नहीं है। जहाँ अनुमति हो, कुंजियाँ अब भी मेमोरी में इस्तेमाल की जा सकती हैं।',
  savedRemembered:
    'इस ब्राउज़र में सहेजा गया। जब तक आप “भेजें” या “कनेक्शन जाँचें” नहीं दबाते, कुछ नहीं भेजा जाता।',
  savedSession:
    'तैयार। यह पेज बंद या रीलोड होने तक कुंजी बनी रहती है। जब तक आप “भेजें” या “कनेक्शन जाँचें” नहीं दबाते, कुछ नहीं भेजा जाता।',
  sessionNotStored:
    'इस सत्र के लिए तैयार। नई कुंजी सहेजी नहीं गई, लेकिन पहले सहेजी गई कुंजी ब्राउज़र स्टोरेज में रह सकती है और रीलोड के बाद लौट सकती है। उसे हटाने के लिए ब्राउज़र सेटिंग में इस साइट का डेटा साफ़ करें।',
  saveFailed: 'सेटिंग सहेजी नहीं जा सकीं।',
  forgotten: 'कुंजी मिटा दी गई।',
  forgetPartial:
    'इस पेज के लिए कुंजी बंद कर दी गई है, लेकिन पहले सहेजी गई कुंजी ब्राउज़र स्टोरेज में रह सकती है। उसे हटाने के लिए ब्राउज़र सेटिंग में इस साइट का डेटा साफ़ करें।',
  forgetFailed: 'ब्राउज़र स्टोरेज साफ़ नहीं हो सका। ब्राउज़र सेटिंग में इस साइट का डेटा साफ़ करें।',
  help_anthropic:
    'अनुरोध सीधे api.anthropic.com पर जाते हैं। आपकी कुंजी और आपका भेजा हुआ टेक्स्ट केवल वहीं जाता है।',
  help_openai:
    'अनुरोध सीधे api.openai.com पर जाते हैं। कुंजी इसी ब्राउज़र में रहती है, जहाँ इस साइट की दूसरी स्क्रिप्ट और एक्सटेंशन उसे पढ़ सकते हैं, इसलिए ऐसी कुंजी इस्तेमाल करें जिसे आप रद्द कर सकें।',
  help_gemini:
    'अनुरोध सीधे generativelanguage.googleapis.com पर जाते हैं। कुंजी हेडर में जाती है, पते में कभी नहीं।',
  help_custom:
    'किसी भी ऐसी सेवा के लिए जो OpenAI की चैट API की तरह काम करती है। उसका बेस URL डालें, जो आमतौर पर /v1 पर खत्म होता है। सेवा को वेब पेजों से आने वाले अनुरोध स्वीकार करने चाहिए; अगर वह नहीं करती, तो “कनेक्शन जाँचें” आपको बता देगा। सादा http:// केवल localhost के लिए काम करता है।',
  error_provider: 'कोई समर्थित AI प्रदाता चुनें।',
  error_key: 'अपनी API कुंजी डालें।',
  error_model: 'अपने प्रदाता का मॉडल ID डालें।',
  error_modelSpaces: 'मॉडल ID में स्पेस नहीं हो सकते।',
  error_baseUrl: 'सेवा का पूरा बेस URL डालें, जैसे https://api.example.com/v1।',
  error_ipv6:
    'लोकल HTTP एंडपॉइंट के लिए http://localhost या http://127.0.0.1 इस्तेमाल करें। ब्राउज़र की सुरक्षा नीति IPv6 HTTP को ब्लॉक करती है।',
  error_https: 'कस्टम एंडपॉइंट को HTTPS (या localhost पर HTTP) इस्तेमाल करना होगा।',
  error_endpointParts: 'एंडपॉइंट में क्रेडेंशियल, क्वेरी पैरामीटर या फ़्रैगमेंट नहीं हो सकते।',
  instructionsTitle: 'निर्देश',
  instructionsNote:
    'ऐसे स्थायी निर्देश जिन्हें AI किसी एक संपादक में मानता है, जैसे संख्या फ़ॉर्मैट या ब्रैंड के नियम। ये इस ब्राउज़र में सहेजे जाते हैं और उस संपादक के हर अनुरोध के साथ भेजे जाते हैं।',
  instructionsEditor: 'संपादक',
  instructionsText: 'इस संपादक के लिए निर्देश',
  instructionsPlaceholder: 'उदाहरण: ISO तारीख़ें और दो दशमलव स्थान इस्तेमाल करें।',
  saveInstructions: 'निर्देश सहेजें',
  instructionsSaved: 'इस ब्राउज़र में सहेजा गया।',
  instructionsFailed: 'निर्देश सहेजे नहीं जा सके।',
  editor_docs: 'दस्तावेज़',
  editor_sheets: 'स्प्रेडशीट',
  editor_slides: 'प्रेज़ेंटेशन',
  editor_pdf: 'PDF',
  editor_design: 'डिज़ाइन, वेबसाइट और ऐप',
  editor_code: 'कोड और टेक्स्ट',
  editor_music: 'संगीत',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'अपनी कुंजियाँ सिस्टम कीचेन में याद रखें',
  rememberNoteDesktop:
    'अनचेक: कुंजी केवल मेमोरी में रहती है और GladOffice बंद होने या इस विंडो के रीलोड होने पर मिट जाती है। चेक: कुंजी सिस्टम कीचेन (macOS पर Keychain, Windows पर Credential Manager, Linux पर Secret Service) में तब तक रहती है जब तक आप उसे हटा नहीं देते। कभी भी साझा कुंजी इस्तेमाल न करें।',
  storageUnavailableDesktop:
    'सिस्टम कीचेन उपलब्ध नहीं है। कुंजियाँ अब भी मेमोरी में इस्तेमाल की जा सकती हैं।',
  savedRememberedDesktop:
    'सिस्टम कीचेन में सहेजा गया। जब तक आप “भेजें” या “कनेक्शन जाँचें” नहीं दबाते, कुछ नहीं भेजा जाता।',
  sessionNotStoredDesktop:
    'इस सत्र के लिए तैयार। नई कुंजी सहेजी नहीं गई, लेकिन पहले सहेजी गई कुंजी सिस्टम कीचेन में रह सकती है और रीस्टार्ट के बाद लौट सकती है। उसे हटाने के लिए अपने कीचेन ऐप में GladOffice की प्रविष्टि हटाएँ।',
  forgetPartialDesktop:
    'इस विंडो में कुंजी बंद कर दी गई है, लेकिन पहले सहेजी गई कुंजी सिस्टम कीचेन में रह सकती है। उसे हटाने के लिए अपने कीचेन ऐप में GladOffice की प्रविष्टि हटाएँ।',
  forgetFailedDesktop:
    'सिस्टम कीचेन साफ़ नहीं हो सका। अपने कीचेन ऐप में GladOffice की प्रविष्टि हटाएँ।',
  help_customDesktop:
    'किसी भी ऐसी सेवा के लिए जो OpenAI की चैट API की तरह काम करती है। उसका बेस URL डालें, जो आमतौर पर /v1 पर खत्म होता है। सादा http:// केवल localhost के लिए काम करता है।',
  instructionsNoteApp:
    'ऐसे स्थायी निर्देश जिन्हें AI किसी एक संपादक में मानता है, जैसे संख्या फ़ॉर्मैट या ब्रैंड के नियम। ये इस डिवाइस पर GladOffice में सहेजे जाते हैं और उस संपादक के हर अनुरोध के साथ भेजे जाते हैं।',
  instructionsSavedApp: 'इस डिवाइस पर सहेजा गया।',
  rememberMobile: 'अपनी कुंजियाँ इस डिवाइस पर याद रखें',
  rememberNoteMobile:
    'अनचेक: कुंजी केवल मेमोरी में रहती है और GladOffice बंद होने पर मिट जाती है। चेक: कुंजी इस डिवाइस के सुरक्षित स्टोरेज (Android Keystore या iOS Keychain) में तब तक रहती है जब तक आप उसे हटा नहीं देते। कभी भी साझा कुंजी इस्तेमाल न करें।',
  storageUnavailableMobile:
    'इस डिवाइस पर सुरक्षित स्टोरेज उपलब्ध नहीं है। कुंजियाँ अब भी मेमोरी में इस्तेमाल की जा सकती हैं।',
  savedRememberedMobile:
    'इस डिवाइस के सुरक्षित स्टोरेज में सहेजा गया। जब तक आप “भेजें” या “कनेक्शन जाँचें” नहीं दबाते, कुछ नहीं भेजा जाता।',
  sessionNotStoredMobile:
    'इस सत्र के लिए तैयार। नई कुंजी सहेजी नहीं गई, लेकिन पहले सहेजी गई कुंजी इस डिवाइस पर रह सकती है और रीस्टार्ट के बाद लौट सकती है। उसे हटाने के लिए अपने डिवाइस की सेटिंग में GladOffice का स्टोरेज साफ़ करें।',
  forgetPartialMobile:
    'कुंजी फ़िलहाल बंद कर दी गई है, लेकिन पहले सहेजी गई कुंजी इस डिवाइस पर रह सकती है। उसे हटाने के लिए अपने डिवाइस की सेटिंग में GladOffice का स्टोरेज साफ़ करें।',
  forgetFailedMobile:
    'इस डिवाइस पर सुरक्षित स्टोरेज साफ़ नहीं हो सका। अपने डिवाइस की सेटिंग में GladOffice का स्टोरेज साफ़ करें।',
  help_customMobile:
    'किसी भी ऐसी सेवा के लिए जो OpenAI की चैट API की तरह काम करती है। उसका बेस URL डालें, जो आमतौर पर /v1 पर खत्म होता है। सादा http:// केवल localhost के लिए काम करता है।',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'अनुरोध सीधे api.deepseek.com पर जाते हैं। कुंजी platform.deepseek.com पर बनाएँ। deepseek-flash इमेज पढ़ सकता है, इसलिए वह रेंडर किए गए पेज देख सकता है; deepseek-v4-pro केवल टेक्स्ट पढ़ता है।',
  help_openrouter:
    'अनुरोध सीधे openrouter.ai पर जाते हैं, जो उन्हें आपके चुने हुए मॉडल तक पहुँचाता है। कुंजी openrouter.ai पर बनाएँ; “कनेक्शन जाँचें” उसके मॉडल ID की सूची दिखाता है।',
  thinkingMode: 'सोच-विचार',
  thinkingAuto: 'ऑटो (संपादक के अनुसार)',
  thinkingOn: 'हमेशा चालू',
  thinkingOff: 'हमेशा बंद',
  thinkingModeNote:
    'सोच-विचार धीमा होता है, पर गलतियाँ कम करता है। ऑटो में मॉडल दस्तावेज़, स्प्रेडशीट, PDF और कोड में सोचता है, जहाँ सटीकता मायने रखती है, और डिज़ाइन, वेबसाइट, ऐप, प्रेज़ेंटेशन और संगीत में तेज़ी से जवाब देता है।',
  pictures: 'यह मॉडल इमेज पढ़ सकता है',
  picturesNote:
    'अगर मॉडल इमेज लेता है (रेंडर किए गए पेज, संलग्न इमेज, एनोटेशन), तो इसे चुनें। प्रदाता के बताने पर “कनेक्शन जाँचें” इसे अपने-आप चुन लेता है।',
  modelReadsPictures: 'इमेज पढ़ता है',
  modelTextOnly: 'केवल टेक्स्ट',
  testConnection: 'कनेक्शन जाँचें',
  testing: 'कनेक्शन जाँचा जा रहा है…',
  testOk: 'कनेक्ट हो गया। कुंजी काम करती है और मॉडल “{model}” उपलब्ध है।',
  testPictures: 'यह इमेज पढ़ सकता है, इसलिए रेंडर किए गए पेज देख सकता है।',
  testNoPictures: 'यह इमेज नहीं पढ़ सकता, इसलिए रेंडर किए गए पेज नहीं देख सकता।',
  testModelMissing:
    'कनेक्ट हो गया और कुंजी काम करती है, लेकिन इस प्रदाता की सूची में मॉडल “{model}” नहीं है। उसके किसी मॉडल ID को चुनें।',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key:
    'प्रदाता ने API कुंजी स्वीकार नहीं की। जाँचें कि आपने पूरी कुंजी कॉपी की है और वह अभी भी सक्रिय है।',
  problem_rateLimit:
    'प्रदाता की दर सीमा या कोटा पूरा हो गया। थोड़ी देर रुकें, या प्रदाता के पास अपना प्लान और बैलेंस जाँचें।',
  problem_notFound:
    'इस पते पर कुछ नहीं मिला। बेस URL जाँचें: वह आमतौर पर /v1 पर खत्म होता है, /chat/completions के बिना।',
  problem_model: 'प्रदाता इस मॉडल ID को नहीं पहचानता। AI सेटिंग में मॉडल ID जाँचें।',
  problem_tooLarge:
    'अनुरोध मॉडल के लिए बहुत बड़ा था। नई बातचीत शुरू करें, या कम या छोटी फ़ाइलें संलग्न करें।',
  problem_badRequest:
    'प्रदाता ने अनुरोध अस्वीकार कर दिया। AI सेटिंग में मॉडल ID जाँचें; कुछ मॉडल इमेज या टूल नहीं लेते।',
  problem_server: 'प्रदाता की ओर से कोई समस्या आई। थोड़ी देर बाद फिर कोशिश करें।',
  problem_unreachable:
    'प्रदाता तक नहीं पहुँचा जा सका। अपना कनेक्शन और पता जाँचें। कुछ सेवाएँ वेब पेजों से आने वाले अनुरोध स्वीकार नहीं करतीं।',
  problem_unreachableDesktop:
    'प्रदाता तक नहीं पहुँचा जा सका। AI सेटिंग में अपना कनेक्शन और पता जाँचें।',
  problem_connectionLost: 'जवाब पूरा होने से पहले प्रदाता से कनेक्शन टूट गया। फिर कोशिश करें।',
  problem_invalidResponse:
    'प्रदाता ने ऐसा जवाब भेजा जिसे GladOffice पढ़ नहीं सका। फिर कोशिश करें; अगर ऐसा बार-बार हो, तो कोई दूसरा मॉडल आज़माएँ।',
  localAgent: 'लोकल एजेंट (ACP)',
  help_acp:
    'इसी कंप्यूटर पर AI कोडिंग एजेंट इंस्टॉल करें और उसमें लॉग इन करें। इस्तेमाल का शुल्क उसी एजेंट के सब्सक्रिप्शन के तहत लिया जाता है। GladOffice एजेंट को तभी चलाता है जब आप “भेजें” दबाते हैं।',
  acpAgent: 'एजेंट',
  acpCustomAgent: 'कस्टम एजेंट',
  acpCommand: 'कमांड',
  acpTermsNote: 'यहाँ एजेंट के इस्तेमाल पर उसके प्रदाता की शर्तें लागू होती हैं।',
  acpChecking: 'एजेंट ढूँढ़ा जा रहा है…',
  acpFound: 'मिला: {path}',
  acpNotFound: 'इस कंप्यूटर पर एजेंट नहीं मिला। इसे इंस्टॉल करें:',
  acpLogin: 'फिर लॉग इन करें:',
  acpNeedsExtension: 'इसके लिए GladOffice ब्राउज़र एक्सटेंशन और कनेक्टर चाहिए।',
  acpConnectorLink: 'एक्सटेंशन और कनेक्टर पाएँ',
  acpSetup: 'फिर कनेक्टर सेट अप करें:',
  acpNeedsConnector: 'GladOffice कनेक्टर चाहिए। इसे सेट अप करें:',
  copyCommand: 'कॉपी करें',
  commandCopied: 'कॉपी किया गया',
  error_agent: 'कोई लोकल एजेंट चुनें।',
  acpProblem_noHost:
    'लोकल एजेंट के लिए या तो GladOffice ब्राउज़र एक्सटेंशन और कनेक्टर चाहिए या डेस्कटॉप ऐप। AI सेटिंग देखें।',
  acpProblem_notFound: 'इस कंप्यूटर पर एजेंट चलाने का कमांड नहीं मिला। AI सेटिंग देखें।',
  acpProblem_noConnector:
    'एजेंट GladOffice से कनेक्ट नहीं हो सकता क्योंकि कनेक्टर सेट अप नहीं है। AI सेटिंग देखें।',
  acpProblem_start: 'एजेंट शुरू नहीं हुआ या उसने जवाब नहीं दिया।',
  acpProblem_login:
    'एजेंट के लिए लॉग इन करना ज़रूरी है। टर्मिनल में लॉग इन करें और फिर कोशिश करें:',
  acpProblem_exited: 'एजेंट अचानक बंद हो गया। फिर कोशिश करें।',
  acpProblem_refused: 'एजेंट ने अनुरोध अस्वीकार कर दिया।',
  acpProblem_protocol: 'एजेंट ने ऐसा जवाब भेजा जिसे GladOffice पढ़ नहीं सका।',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
  acpSaved: 'Saved.',
  acpSaveCancelled: 'Cancelled; nothing was changed.',
} satisfies AiPanelStrings
