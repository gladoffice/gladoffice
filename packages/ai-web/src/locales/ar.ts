// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'مزوّد الذكاء الاصطناعي وإعدادات المفتاح المحلي',
  byokTitle: 'استخدم مفتاحك الخاص',
  byokNote:
    'لا يملك GladOffice خادم ذكاء اصطناعي ولا حسابًا ولا رصيدًا. لا يتم الاتصال بالمزوّد الذي اخترته إلا عند النقر على «إرسال»، وقد يترتب على ذلك رسوم API لديه.',
  provider: 'المزوّد',
  customProvider: 'مخصص متوافق مع OpenAI',
  customBaseUrl: 'عنوان URL الأساسي لواجهة API المخصصة',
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
  savedRemembered: 'تم الحفظ في هذا المتصفح. لم يُرسَل أي طلب شبكة.',
  savedSession: 'جاهز لهذه الجلسة. لم يُرسَل أي طلب شبكة.',
  sessionNotStored:
    'جاهز لهذه الجلسة. لم يُخزَّن المفتاح الجديد، لكن قد يبقى مفتاح محفوظ سابقًا في تخزين المتصفح ويعود بعد إعادة التحميل. امسح بيانات هذا الموقع من إعدادات المتصفح لإزالته.',
  saveFailed: 'تعذّر حفظ الإعدادات.',
  forgotten: 'تم مسح المفتاح.',
  forgetPartial:
    'تم تعطيل المفتاح لهذه الصفحة، لكن قد يبقى مفتاح محفوظ سابقًا في تخزين المتصفح. امسح بيانات هذا الموقع من إعدادات المتصفح لإزالته.',
  forgetFailed: 'تعذّر مسح تخزين المتصفح. امسح بيانات هذا الموقع من إعدادات المتصفح.',
  help_anthropic:
    'تتضمن الطلبات المباشرة الترويسة direct-browser-access التي تشترطها Anthropic. يذهب مفتاحك والنص المختار إلى api.anthropic.com فقط.',
  help_openai:
    'تذهب الطلبات المباشرة إلى api.openai.com. توصي OpenAI بإبقاء المفاتيح على الخادم؛ استخدام مفتاحك الشخصي في المتصفح يعرّضه للبرامج النصية والإضافات. قد يختلف دعم CORS حسب نقطة النهاية أو الحساب.',
  help_gemini:
    'تذهب الطلبات المباشرة إلى generativelanguage.googleapis.com، والمفتاح في ترويسة وليس في عنوان URL أبدًا. توصي Google بإبقاء مفاتيح الإنتاج على الخادم.',
  help_custom:
    'استخدم نقطة نهاية تثق بها. يجب أن تدعم POST /chat/completions وطلبات OPTIONS التمهيدية التي تسمح بمصدرك وContent-Type وAuthorization. لا يستطيع GladOffice تجاوز CORS. لا يُسمح بـ HTTP إلا لـ localhost أو 127.0.0.1، وفق أذونات الشبكة المحلية في المتصفح.',
  error_provider: 'اختر مزوّد ذكاء اصطناعي مدعومًا.',
  error_key: 'أدخل مفتاح API الخاص بك.',
  error_model: 'أدخل معرّف نموذج من مزوّدك.',
  error_modelSpaces: 'لا يمكن أن يحتوي معرّف النموذج على مسافات.',
  error_baseUrl: 'أدخل عنوان URL الأساسي الكامل لواجهة API المخصصة.',
  error_ipv6:
    'لنقاط نهاية HTTP المحلية، استخدم http://localhost أو http://127.0.0.1. تحظر سياسة أمان المتصفح HTTP عبر IPv6.',
  error_https: 'يجب أن تستخدم نقاط النهاية المخصصة HTTPS (أو HTTP على localhost).',
  error_endpointParts: 'لا يمكن أن تحتوي نقطة النهاية على بيانات اعتماد أو معلمات استعلام أو جزء.',
  decisionsTitle: 'القرارات',
  decisionsNote:
    'تتطلب بعض الخطوات الاختيار بدلًا من الكتابة، مثل تحديد التخطيط المناسب. يتولى نموذج المحادثة هذه الخطوات ما لم تختر Jev، وهو نموذج لاتخاذ القرارات، عبر OpenRouter.',
  decisionsChatModel: 'استخدام نموذج المحادثة',
  decisionsJev: 'Jev عبر OpenRouter',
  openRouterKey: 'مفتاح API لـ OpenRouter',
  help_jev:
    'تُرسَل طلبات اتخاذ القرارات عندئذٍ إلى openrouter.ai باستخدام هذا المفتاح، فقط عندما تتطلب خطوة اتخاذ قرار. يخضع المفتاح لإعداد تذكّر المفتاح أعلاه.',
  error_decisionsKey: 'أدخل مفتاح API الخاص بك لدى OpenRouter لاستخدام Jev.',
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
  error_decisionsKeyRejected:
    'رفض OpenRouter المفتاح المستخدم لاتخاذ القرارات عبر Jev. تحقّق من المفتاح في إعدادات الذكاء الاصطناعي.',
  rememberDesktop: 'تذكّر مفاتيحي في سلسلة مفاتيح النظام',
  rememberNoteDesktop:
    'غير محدد: في الذاكرة فقط، ويُمسح عند إغلاق GladOffice أو إعادة تحميل هذه النافذة. محدد: تُخزَّن في سلسلة مفاتيح النظام لديك (Keychain في macOS، وCredential Manager في Windows، وSecret Service في Linux) حتى تنساها. لا تستخدم مفتاحًا مشتركًا أبدًا.',
  storageUnavailableDesktop:
    'سلسلة مفاتيح النظام غير متاحة. لا يزال من الممكن استخدام المفاتيح في الذاكرة.',
  savedRememberedDesktop: 'تم الحفظ في سلسلة مفاتيح النظام. لم يُرسَل أي طلب شبكة.',
  sessionNotStoredDesktop:
    'جاهز لهذه الجلسة. لم يُخزَّن المفتاح الجديد، لكن قد يبقى مفتاح محفوظ سابقًا في سلسلة مفاتيح النظام ويعود بعد إعادة التشغيل. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح لإزالته.',
  forgetPartialDesktop:
    'تم تعطيل المفتاح في هذه النافذة، لكن قد يبقى مفتاح محفوظ سابقًا في سلسلة مفاتيح النظام. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح لإزالته.',
  forgetFailedDesktop:
    'تعذّر مسح سلسلة مفاتيح النظام. احذف إدخال GladOffice في تطبيق سلسلة المفاتيح.',
  help_customDesktop:
    'استخدم نقطة نهاية تثق بها. يجب أن تدعم POST /chat/completions. يرسل تطبيق سطح المكتب الطلبات بنفسه، لذا لا ينطبق CORS. لا يُسمح بـ HTTP إلا لـ localhost أو 127.0.0.1.',
  decisionsNoteDesktop:
    'تتطلب بعض الخطوات الاختيار بدلًا من الكتابة، مثل تحديد التخطيط المناسب. يتولى نموذج المحادثة هذه الخطوات ما لم تختر Jev، وهو نموذج لاتخاذ القرارات، عبر OpenRouter أو TypeSafe.',
  decisionsJevTypeSafe: 'Jev عبر TypeSafe',
  typeSafeKey: 'مفتاح API لـ TypeSafe',
  help_jevTypeSafe:
    'تُرسَل طلبات اتخاذ القرارات عندئذٍ إلى api.typesafe.ai باستخدام هذا المفتاح، فقط عندما تتطلب خطوة اتخاذ قرار. يخضع المفتاح لإعداد تذكّر المفتاح أعلاه.',
  error_decisionsKeyTypeSafe: 'أدخل مفتاح API الخاص بك لدى TypeSafe لاستخدام Jev.',
  error_decisionsKeyRejectedTypeSafe:
    'رفض TypeSafe المفتاح المستخدم لاتخاذ القرارات عبر Jev. تحقّق من المفتاح في إعدادات الذكاء الاصطناعي.',
} satisfies AiPanelStrings
