// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'ملف SVG عادي أصغر حجمًا للويب. عند إعادة فتحه، يفقد الرسم الخط الزمني والعظام وأسماء الطبقات.',
  'export.optimize.precision': 'الدقة',
  'export.optimize.precisionHint':
    'عدد المنازل العشرية المحفوظة في الإحداثيات والأبعاد. تقليلها يصغّر الملف، لكن التقليل المفرط يغيّر مواضع النقاط بوضوح.',
  'export.optimize.transformPrecision': 'دقة التحويلات',
  'export.optimize.transformPrecisionHint':
    'عدد المنازل العشرية التي تُحفظ في التحويلات ومصفوفات المسارات.',
  'export.optimize.multipass': 'تكرار التحسين',
  'export.optimize.multipassHint': 'يكرّر التحسين حتى يتوقف حجم الملف عن التناقص.',
  'export.optimize.pretty': 'تنسيق للقراءة',
  'export.optimize.prettyHint': 'يضيف مسافات بادئة إلى الترميز لتسهيل قراءته، فيزداد حجم الملف.',
  'export.optimize.indent': 'المسافة البادئة',
  'export.optimize.advanced': 'خيارات متقدمة',
  'export.optimize.reset': 'استعادة الإعدادات الافتراضية',
  'export.optimize.info': 'حول {option}',
  'export.optimize.group.document': 'المستند',
  'export.optimize.group.ids': 'المعرّفات',
  'export.optimize.group.numbers': 'الأعداد والمسارات',
  'export.optimize.group.colours': 'الألوان',
  'export.optimize.group.styles': 'الأنماط',
  'export.optimize.group.structure': 'البنية',
  'export.optimize.group.attributes': 'السمات',
  'export.optimize.plugin.removeDoctype': 'إزالة تعريف نوع المستند',
  'export.optimize.plugin.removeDoctypeHint': 'يزيل سطر <!DOCTYPE> الذي لا يحتاج إليه SVG.',
  'export.optimize.plugin.removeXMLProcInst': 'إزالة تصريح XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'يزيل سطر <?xml …?> من بداية الملف.',
  'export.optimize.plugin.removeComments': 'إزالة التعليقات',
  'export.optimize.plugin.removeCommentsHint': 'يزيل <!-- comments -->.',
  'export.optimize.plugin.removeMetadata': 'إزالة البيانات الوصفية',
  'export.optimize.plugin.removeMetadataHint':
    'يزيل عناصر <metadata> التي تتضمن معلومات التأليف والترخيص.',
  'export.optimize.plugin.removeEditorsNSData': 'إزالة بيانات المحررات',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'يزيل السمات والعناصر التي يضيفها Inkscape وIllustrator ومحررات أخرى لاستخدامها الخاص.',
  'export.optimize.plugin.removeTitle': 'إزالة العنوان',
  'export.optimize.plugin.removeTitleHint':
    'يزيل عنصر <title>. أبقِه لدعم إمكانية الوصول، إذ تستخدمه قارئات الشاشة وتلميحات الأدوات.',
  'export.optimize.plugin.removeDesc': 'إزالة الأوصاف الفارغة',
  'export.optimize.plugin.removeDescHint':
    'يزيل عناصر <desc> الفارغة أو التي تكتفي بذكر التطبيق الذي أنشأ الملف.',
  'export.optimize.plugin.removeDimensions': 'إزالة العرض والارتفاع',
  'export.optimize.plugin.removeDimensionsHint':
    'يزيل العرض والارتفاع لتتلاءم أبعاد الصورة مع الحاوية، مع الإبقاء على viewBox.',
  'export.optimize.plugin.removeViewBox': 'إزالة viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'يزيل viewBox إذا طابق العرض والارتفاع. عندئذٍ لا تتكيّف أبعاد الصورة مع الحاوية.',
  'export.optimize.plugin.cleanupIds': 'اختصار المعرّفات',
  'export.optimize.plugin.cleanupIdsHint':
    'يقصّر المعرّفات ويزيل غير المستخدم منها. يُبقي على المعرّفات التي قد تستخدمها ورقة أنماط أو نص برمجي.',
  'export.optimize.plugin.cleanupNumericValues': 'تقريب الأعداد',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'يقرّب الأعداد إلى الدقة المحددة ويحذف الوحدات الافتراضية مثل px.',
  'export.optimize.plugin.cleanupListOfValues': 'تقريب قوائم الأعداد',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'يقرّب الأعداد في القوائم أيضًا، مثل إحداثيات النقاط وقيم viewBox ومصفوفات الشرطات.',
  'export.optimize.plugin.convertPathData': 'اختصار بيانات المسار',
  'export.optimize.plugin.convertPathDataHint':
    'يكتب بيانات المسار بأوامر نسبية وأقصر، ويقرّب القيم إلى الدقة المحددة.',
  'export.optimize.plugin.convertTransform': 'اختصار التحويلات',
  'export.optimize.plugin.convertTransformHint': 'يدمج قوائم التحويلات ويختصرها.',
  'export.optimize.plugin.convertShapeToPath': 'تحويل الأشكال إلى مسارات',
  'export.optimize.plugin.convertShapeToPathHint':
    'يحوّل المستطيلات والخطوط والمضلعات إلى مسارات. هذا الخيار معطّل افتراضيًا لأن الشكل المتحرك سيتوقف عن الحركة.',
  'export.optimize.plugin.convertEllipseToCircle': 'تحويل القطوع الناقصة إلى دوائر',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'يكتب القطع الناقص على هيئة دائرة إذا تساوى نصفا قطره.',
  'export.optimize.plugin.mergePaths': 'دمج المسارات',
  'export.optimize.plugin.mergePathsHint': 'يدمج المسارات المتجاورة ذات المظهر نفسه في مسار واحد.',
  'export.optimize.plugin.convertColors': 'اختصار رموز الألوان',
  'export.optimize.plugin.convertColorsHint': 'يكتب الألوان بأقصر صيغة ممكنة، مثل #f00.',
  'export.optimize.plugin.convertOneStopGradients': 'تدرجات بنقطة توقف واحدة إلى ألوان',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'يستبدل التدرج ذا نقطة التوقف الواحدة بلون تلك النقطة.',
  'export.optimize.plugin.mergeStyles': 'دمج عناصر الأنماط',
  'export.optimize.plugin.mergeStylesHint': 'يدمج عدة عناصر <style> في عنصر واحد.',
  'export.optimize.plugin.inlineStyles': 'نقل الأنماط إلى العناصر',
  'export.optimize.plugin.inlineStylesHint':
    'ينقل قواعد CSS التي تطابق عنصرًا واحدًا إلى سمة style فيه. هذا الخيار معطّل افتراضيًا لأنه قد يغيّر مظهر الرسم.',
  'export.optimize.plugin.minifyStyles': 'اختصار الأنماط',
  'export.optimize.plugin.minifyStylesHint':
    'يختصر CSS في عناصر <style> وسمات style مع الحفاظ على الرسوم المتحركة.',
  'export.optimize.plugin.convertStyleToAttrs': 'تحويل الأنماط إلى سمات',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'يكتب خصائص الأنماط على هيئة سمات إذا كانت هذه الصيغة أقصر.',
  'export.optimize.plugin.collapseGroups': 'إزالة المجموعات الزائدة',
  'export.optimize.plugin.collapseGroupsHint':
    'يزيل المجموعات الزائدة عن الحاجة. هذا الخيار معطّل افتراضيًا لأنه يعطّل تحريك الشخصيات بالعظام.',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'نقل السمات المشتركة إلى المجموعات',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'ينقل السمات المشتركة بين جميع العناصر الفرعية إلى مجموعتها.',
  'export.optimize.plugin.moveGroupAttrsToElems': 'نقل تحويلات المجموعة إلى عناصرها',
  'export.optimize.plugin.moveGroupAttrsToElemsHint':
    'ينقل تحويل المجموعة إلى المسارات التي تحتويها.',
  'export.optimize.plugin.removeHiddenElems': 'إزالة العناصر المخفية',
  'export.optimize.plugin.removeHiddenElemsHint':
    'يزيل العناصر غير المرئية. هذا الخيار معطّل افتراضيًا لأنه يزيل أيضًا الأشكال التي تظهر تدريجيًا.',
  'export.optimize.plugin.removeEmptyContainers': 'إزالة المجموعات الفارغة',
  'export.optimize.plugin.removeEmptyContainersHint':
    'يزيل المجموعات والحاويات الأخرى التي لا تحتوي على عناصر.',
  'export.optimize.plugin.removeUselessDefs': 'إزالة التعريفات غير المستخدمة',
  'export.optimize.plugin.removeUselessDefsHint':
    'يزيل التدرجات اللونية والنقوش وغيرها من التعريفات غير المستخدمة.',
  'export.optimize.plugin.removeEmptyText': 'إزالة النصوص الفارغة',
  'export.optimize.plugin.removeEmptyTextHint': 'يزيل عناصر النص التي لا تحتوي على نص.',
  'export.optimize.plugin.sortDefsChildren': 'ترتيب التعريفات',
  'export.optimize.plugin.sortDefsChildrenHint': 'يرتّب التعريفات لتسهيل ضغط الملف.',
  'export.optimize.plugin.cleanupAttrs': 'ضبط المسافات في السمات',
  'export.optimize.plugin.cleanupAttrsHint': 'يزيل فواصل الأسطر والمسافات الزائدة من قيم السمات.',
  'export.optimize.plugin.removeDeprecatedAttrs': 'إزالة السمات المتقادمة',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'يزيل السمات التي لم يعد SVG يعرّفها إذا كانت بلا تأثير.',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'إزالة السمات المجهولة والافتراضية',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'يزيل السمات التي لا يتعرّف عليها SVG والسمات التي تحمل قيمها الافتراضية.',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'إزالة سمات المجموعات الزائدة',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'يزيل السمات التي لا تستطيع العناصر الفرعية وراثتها من مجموعاتها.',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'إزالة الحد والتعبئة غير المؤثرين',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'يزيل إعدادات الحد والتعبئة التي لا ترسم شيئًا.',
  'export.optimize.plugin.cleanupEnableBackground': 'إزالة enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'يزيل سمة enable-background القديمة عندما لا يحتاج إليها أي مرشّح.',
  'export.optimize.plugin.removeEmptyAttrs': 'إزالة السمات الفارغة',
  'export.optimize.plugin.removeEmptyAttrsHint': 'يزيل السمات ذات القيم الفارغة.',
  'export.optimize.plugin.removeUnusedNS': 'إزالة مساحات الأسماء غير المستخدمة',
  'export.optimize.plugin.removeUnusedNSHint': 'يزيل تعريفات مساحات الأسماء غير المستخدمة.',
  'export.optimize.plugin.sortAttrs': 'ترتيب السمات',
  'export.optimize.plugin.sortAttrsHint': 'يكتب السمات بترتيب ثابت لتسهيل ضغط الملف.',
  'export.optimize.plugin.removeXlink': 'استخدام href بدلًا من xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'يكتب الروابط باستخدام href فقط، وهو ما تقرؤه المتصفحات الحالية. تحتاج برامج العرض القديمة جدًا إلى xlink:href.',
} satisfies Record<OptimizeKey, string>
