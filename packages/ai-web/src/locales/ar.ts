// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'مزوّد الذكاء الاصطناعي وإعدادات المفتاح المحلي',
  byokTitle: 'استخدم مفتاحك الخاص',
  byokNote:
    'لا يملك GladOffice خادم ذكاء اصطناعي ولا حسابًا ولا رصيدًا. لا يتصل بالمزوّد الذي اخترته إلا «إرسال» و«اختبار الاتصال»، وقد يفرض المزوّد رسومًا على استخدامه.',
  provider: 'المزوّد',
  customProvider: 'مخصص متوافق مع OpenAI',
  customBaseUrl: 'عنوان URL الأساسي لواجهة API المخصصة',
  hostsLabel: 'المضيفات الأخرى التي يمكن للتطبيق الاتصال بها (مضيف واحد في كل سطر)',
  hostsNote: 'تدخل المضيفات المضافة حيز التنفيذ بعد إعادة تحميل الصفحة.',
  hostNotAllowed:
    'لا يجوز لهذه الصفحة الاتصال بـ {host}. أضفه ضمن «المضيفات الأخرى التي يمكن للتطبيق الاتصال بها»، ثم أعد تحميل الصفحة.',
  modelId: 'معرّف النموذج',
  modelPlaceholder: 'استخدم معرّف نموذج من مزوّدك',
  apiKey: 'مفتاح API',
  remember: 'تذكّر مفتاحي في هذا المتصفح',
  rememberNote:
    'غير محدد: في الذاكرة فقط، ويُمسح عند إغلاق هذه الصفحة أو إعادة تحميلها. محدد: يُخزَّن دون تشفير في ملف تعريف هذا المتصفح حتى تنساه أو تمسح بيانات الموقع. يمكن للبرامج النصية من هذا المصدر وإضافات المتصفح الوصول إليه. لا تستخدم مفتاحًا مشتركًا أبدًا.',
  useSettings: 'استخدام هذه الإعدادات',
  forgetKey: 'نسيان المفتاح',
  askTitle: 'اسأل الذكاء الاصطناعي',
  storageUnavailable:
    'تخزين المتصفح غير متاح. لا يزال من الممكن استخدام المفاتيح في الذاكرة حيثما يُسمح بذلك.',
  savedRemembered:
    'تم الحفظ في هذا المتصفح. لا يُرسَل شيء حتى تضغط على «إرسال» أو «اختبار الاتصال».',
  savedSession:
    'جاهز. يبقى المفتاح محفوظًا حتى تُغلق هذه الصفحة أو يُعاد تحميلها. لا يُرسَل شيء حتى تضغط على «إرسال» أو «اختبار الاتصال».',
  sessionNotStored:
    'جاهز لهذه الجلسة. لم يُخزَّن المفتاح الجديد، لكن قد يبقى مفتاح محفوظ سابقًا في تخزين المتصفح ويعود بعد إعادة التحميل. امسح بيانات هذا الموقع من إعدادات المتصفح لإزالته.',
  saveFailed: 'تعذّر حفظ الإعدادات.',
  forgotten: 'تم مسح المفتاح.',
  forgetPartial:
    'تم تعطيل المفتاح لهذه الصفحة، لكن قد يبقى مفتاح محفوظ سابقًا في تخزين المتصفح. امسح بيانات هذا الموقع من إعدادات المتصفح لإزالته.',
  forgetFailed: 'تعذّر مسح تخزين المتصفح. امسح بيانات هذا الموقع من إعدادات المتصفح.',
  help_anthropic:
    'تذهب الطلبات مباشرةً إلى api.anthropic.com. يذهب مفتاحك والنص الذي ترسله إلى هناك فقط.',
  help_openai:
    'تذهب الطلبات مباشرةً إلى api.openai.com. يبقى المفتاح في هذا المتصفح، حيث يمكن للبرامج النصية والإضافات الأخرى على هذا الموقع قراءته، لذا استخدم مفتاحًا يمكنك إبطاله.',
  help_gemini:
    'تذهب الطلبات مباشرةً إلى generativelanguage.googleapis.com. يُنقل المفتاح في ترويسة، ولا يظهر أبدًا في العنوان.',
  help_custom:
    'لأي خدمة تعمل مثل واجهة الدردشة من OpenAI. أدخل عنوان URL الأساسي لها، وينتهي عادةً بـ /v1. يجب أن تقبل الخدمة الطلبات الواردة من صفحات الويب؛ وسيخبرك «اختبار الاتصال» إن لم تكن تقبلها. لا يعمل http:// العادي إلا مع localhost.',
  error_provider: 'اختر مزوّد ذكاء اصطناعي مدعومًا.',
  error_key: 'أدخل مفتاح API الخاص بك.',
  error_model: 'أدخل معرّف نموذج من مزوّدك.',
  error_modelSpaces: 'لا يمكن أن يحتوي معرّف النموذج على مسافات.',
  error_baseUrl: 'أدخل عنوان URL الأساسي الكامل للخدمة، مثل https://api.example.com/v1.',
  error_ipv6:
    'لنقاط نهاية HTTP المحلية، استخدم http://localhost أو http://127.0.0.1. تحظر سياسة أمان المتصفح HTTP عبر IPv6.',
  error_https: 'يجب أن تستخدم نقاط النهاية المخصصة HTTPS (أو HTTP على localhost).',
  error_endpointParts: 'لا يمكن أن تحتوي نقطة النهاية على بيانات اعتماد أو معلمات استعلام أو جزء.',
  instructionsTitle: 'التعليمات',
  instructionsNote:
    'تعليمات دائمة يتبعها الذكاء الاصطناعي في محرر واحد، مثل تنسيقات الأرقام أو قواعد العلامة التجارية. تُخزَّن في هذا المتصفح وتُرسل مع كل طلب من ذلك المحرر.',
  instructionsEditor: 'المحرر',
  instructionsText: 'تعليمات هذا المحرر',
  instructionsPlaceholder: 'على سبيل المثال: استخدم تواريخ ISO ومنزلتين عشريتين.',
  saveInstructions: 'حفظ التعليمات',
  instructionsSaved: 'تم الحفظ في هذا المتصفح.',
  instructionsFailed: 'تعذّر حفظ التعليمات.',
  editor_docs: 'المستندات',
  editor_sheets: 'جداول البيانات',
  editor_slides: 'العروض التقديمية',
  editor_pdf: 'PDF',
  editor_design: 'التصاميم والمواقع والتطبيقات',
  editor_code: 'الكود والنص',
  editor_music: 'موسيقى',
  editor_svg: 'SVG',
  editor_scene3d: 'ثلاثي الأبعاد',
  rememberDesktop: 'تذكّر مفاتيحي في سلسلة مفاتيح النظام',
  rememberNoteDesktop:
    'غير محدد: في الذاكرة فقط، ويُمسح عند إغلاق GladOffice أو إعادة تحميل هذه النافذة. محدد: تُخزَّن في سلسلة مفاتيح النظام لديك (Keychain في macOS، وCredential Manager في Windows، وSecret Service في Linux) حتى تنساها. لا تستخدم مفتاحًا مشتركًا أبدًا.',
  storageUnavailableDesktop:
    'سلسلة مفاتيح النظام غير متاحة. لا يزال من الممكن استخدام المفاتيح في الذاكرة.',
  savedRememberedDesktop:
    'تم الحفظ في سلسلة مفاتيح النظام. لا يُرسَل شيء حتى تضغط على «إرسال» أو «اختبار الاتصال».',
  sessionNotStoredDesktop:
    'جاهز لهذه الجلسة. لم يُخزَّن المفتاح الجديد، لكن قد يبقى مفتاح محفوظ سابقًا في سلسلة مفاتيح النظام ويعود بعد إعادة التشغيل. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح لإزالته.',
  forgetPartialDesktop:
    'تم تعطيل المفتاح في هذه النافذة، لكن قد يبقى مفتاح محفوظ سابقًا في سلسلة مفاتيح النظام. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح لإزالته.',
  forgetFailedDesktop:
    'تعذّر مسح سلسلة مفاتيح النظام. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح.',
  help_customDesktop:
    'لأي خدمة تعمل مثل واجهة الدردشة من OpenAI. أدخل عنوان URL الأساسي لها، وينتهي عادةً بـ /v1. لا يعمل http:// العادي إلا مع localhost.',
  instructionsNoteApp:
    'تعليمات دائمة يتبعها الذكاء الاصطناعي في محرر واحد، مثل تنسيقات الأرقام أو قواعد العلامة التجارية. تُخزَّن في GladOffice على هذا الجهاز وتُرسل مع كل طلب من ذلك المحرر.',
  instructionsSavedApp: 'تم الحفظ على هذا الجهاز.',
  rememberMobile: 'تذكّر مفاتيحي على هذا الجهاز',
  rememberNoteMobile:
    'غير محدد: في الذاكرة فقط، ويُمسح عند إغلاق GladOffice. محدد: تُخزَّن في التخزين الآمن لهذا الجهاز (Android Keystore أو iOS Keychain) حتى تنساها. لا تستخدم مفتاحًا مشتركًا أبدًا.',
  storageUnavailableMobile:
    'التخزين الآمن على هذا الجهاز غير متاح. لا يزال من الممكن استخدام المفاتيح في الذاكرة.',
  savedRememberedMobile:
    'تم الحفظ في التخزين الآمن لهذا الجهاز. لا يُرسَل شيء حتى تضغط على «إرسال» أو «اختبار الاتصال».',
  sessionNotStoredMobile:
    'جاهز لهذه الجلسة. لم يُخزَّن المفتاح الجديد، لكن قد يبقى مفتاح محفوظ سابقًا على هذا الجهاز ويعود بعد إعادة التشغيل. امسح بيانات تخزين GladOffice في إعدادات جهازك لحذفه.',
  forgetPartialMobile:
    'تم تعطيل المفتاح حاليًا، لكن قد يبقى مفتاح محفوظ سابقًا على هذا الجهاز. امسح بيانات تخزين GladOffice في إعدادات جهازك لحذفه.',
  forgetFailedMobile:
    'تعذّر مسح التخزين الآمن على هذا الجهاز. امسح بيانات تخزين GladOffice في إعدادات جهازك.',
  help_customMobile:
    'لأي خدمة تعمل مثل واجهة الدردشة من OpenAI. أدخل عنوان URL الأساسي لها، وينتهي عادةً بـ /v1. لا يعمل http:// العادي إلا مع localhost.',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'تذهب الطلبات مباشرةً إلى api.deepseek.com. أنشئ مفتاحًا من platform.deepseek.com. يستطيع deepseek-flash قراءة الصور، فيمكنه النظر إلى الصفحات المعروضة؛ أما deepseek-v4-pro فيقرأ النص فقط.',
  help_openrouter:
    'تذهب الطلبات مباشرةً إلى openrouter.ai، الذي يمرّرها إلى النموذج الذي تختاره. أنشئ مفتاحًا من openrouter.ai؛ ويعرض «اختبار الاتصال» معرّفات نماذجه.',
  thinkingMode: 'التفكير',
  thinkingAuto: 'تلقائي (حسب المحرر)',
  thinkingOn: 'مفعّل دائمًا',
  thinkingOff: 'معطّل دائمًا',
  thinkingModeNote:
    'التفكير أبطأ لكنه يقلّل الأخطاء. في الوضع التلقائي يفكّر النموذج في المستندات وجداول البيانات وملفات PDF والكود حيث تهمّ الدقة، ويجيب بسرعة أكبر في التصاميم والمواقع والتطبيقات والعروض التقديمية والموسيقى.',
  pictures: 'يستطيع هذا النموذج قراءة الصور',
  picturesNote:
    'فعّله إذا كان النموذج يقبل الصور (الصفحات المعروضة، الصور المرفقة، التوضيحات). يفعّله «اختبار الاتصال» عندما يعلن المزوّد ذلك.',
  modelReadsPictures: 'يقرأ الصور',
  modelTextOnly: 'نص فقط',
  testConnection: 'اختبار الاتصال',
  testing: 'جارٍ اختبار الاتصال…',
  testOk: 'تم الاتصال. المفتاح يعمل والنموذج «{model}» متاح.',
  testPictures: 'يستطيع قراءة الصور، فيمكنه النظر إلى الصفحات المعروضة.',
  testNoPictures: 'لا يستطيع قراءة الصور، فلا يمكنه النظر إلى الصفحات المعروضة.',
  testModelMissing:
    'تم الاتصال والمفتاح يعمل، لكن هذا المزوّد لا يدرج النموذج «{model}». اختر أحد معرّفات النماذج لديه.',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key: 'رفض المزوّد مفتاح API. تأكد من أنك نسخت المفتاح كاملًا وأنه لا يزال فعّالًا.',
  problem_rateLimit:
    'تم بلوغ حد المعدّل أو الحصة لدى المزوّد. انتظر قليلًا، أو تحقق من باقتك ورصيدك لدى المزوّد.',
  problem_notFound:
    'لم يتم العثور على شيء في هذا العنوان. تحقق من عنوان URL الأساسي: فهو ينتهي عادةً بـ /v1 من دون /chat/completions.',
  problem_model:
    'لا يعرف المزوّد معرّف النموذج هذا. تحقق من معرّف النموذج في إعدادات الذكاء الاصطناعي.',
  problem_tooLarge:
    'كان الطلب أكبر من أن يتحمله النموذج. ابدأ محادثة جديدة، أو أرفق ملفات أقل أو أصغر.',
  problem_badRequest:
    'رفض المزوّد الطلب. تحقق من معرّف النموذج في إعدادات الذكاء الاصطناعي؛ فبعض النماذج لا تقبل الصور أو الأدوات.',
  problem_server: 'واجه المزوّد مشكلة من جانبه. حاول مرة أخرى بعد قليل.',
  problem_unreachable:
    'تعذّر الوصول إلى المزوّد. تحقق من اتصالك ومن العنوان. بعض الخدمات لا تقبل الطلبات الواردة من صفحات الويب.',
  problem_unreachableDesktop:
    'تعذّر الوصول إلى المزوّد. تحقق من اتصالك ومن العنوان في إعدادات الذكاء الاصطناعي.',
  problem_connectionLost: 'انقطع الاتصال بالمزوّد قبل اكتمال الإجابة. حاول مرة أخرى.',
  problem_invalidResponse:
    'أرسل المزوّد إجابة تعذّرت قراءتها على GladOffice. حاول مرة أخرى؛ وإذا استمرت المشكلة فجرّب نموذجًا آخر.',
  localAgent: 'وكيل محلي (ACP)',
  help_acp:
    'لاستخدام هذا الخيار، ثبّت وكيل ذكاء اصطناعي للبرمجة وسجّل الدخول إليه على هذا الكمبيوتر. يُحتسب الاستخدام ضمن اشتراكك لدى مزوّد الوكيل. لا يشغّل GladOffice الوكيل إلا عند الضغط على «إرسال».',
  acpAgent: 'الوكيل',
  acpCustomAgent: 'وكيل مخصص',
  acpCommand: 'الأمر',
  acpTermsNote: 'تسري شروط مزوّد الوكيل عند استخدامه هنا.',
  acpChecking: 'جارٍ البحث عن الوكيل…',
  acpFound: 'تم العثور عليه: {path}',
  acpNotFound: 'الوكيل غير موجود على هذا الكمبيوتر. ثبّته:',
  acpLogin: 'ثم سجّل الدخول:',
  acpNeedsExtension: 'يتطلب ذلك إضافة المتصفح والموصل من GladOffice.',
  acpConnectorLink: 'الحصول على الإضافة والموصل',
  acpSetup: 'ثم أعدّ الموصل:',
  acpNeedsConnector: 'يلزم موصل GladOffice. أعدّه:',
  copyCommand: 'نسخ',
  commandCopied: 'تم النسخ',
  error_agent: 'اختر وكيلًا محليًا.',
  acpProblem_noHost:
    'لتشغيل وكيل محلي، تحتاج إلى إضافة المتصفح والموصل من GladOffice، أو إلى تطبيق سطح المكتب. راجع إعدادات الذكاء الاصطناعي.',
  acpProblem_notFound:
    'أمر تشغيل الوكيل غير موجود على هذا الكمبيوتر. راجع إعدادات الذكاء الاصطناعي.',
  acpProblem_noConnector:
    'لا يمكن للوكيل الاتصال بـ GladOffice لأن الموصل غير مُعدّ. راجع إعدادات الذكاء الاصطناعي.',
  acpProblem_start: 'لم يبدأ تشغيل الوكيل أو لم يستجب.',
  acpProblem_login: 'يتطلب الوكيل تسجيل الدخول. سجّل الدخول في الطرفية ثم حاول مرة أخرى:',
  acpProblem_exited: 'توقّف الوكيل فجأة. حاول مرة أخرى.',
  acpProblem_refused: 'رفض الوكيل الطلب.',
  acpProblem_protocol: 'أرسل الوكيل ردًا تعذّر على GladOffice قراءته.',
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
