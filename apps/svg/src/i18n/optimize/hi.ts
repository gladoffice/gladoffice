// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'वेब के लिए छोटी, सादी SVG फ़ाइल। इसे दोबारा खोलने पर टाइमलाइन, बोन और लेयर के नाम नहीं मिलेंगे।',
  'export.optimize.precision': 'सटीकता',
  'export.optimize.precisionHint':
    'निर्देशांकों और आकारों में दशमलव के बाद रखे जाने वाले अंक। कम अंक रखने से फ़ाइल छोटी होती है और बहुत कम रखने पर बिंदु खिसकते दिखते हैं।',
  'export.optimize.transformPrecision': 'रूपांतरण की सटीकता',
  'export.optimize.transformPrecisionHint':
    'रूपांतरण और पाथ मैट्रिक्स में दशमलव के बाद रखे जाने वाले अंक।',
  'export.optimize.multipass': 'कई बार चलाएँ',
  'export.optimize.multipassHint': 'फ़ाइल का आकार घटना बंद होने तक अनुकूलन दोहराया जाता है।',
  'export.optimize.pretty': 'पढ़ने योग्य मार्कअप',
  'export.optimize.prettyHint':
    'मार्कअप को पढ़ना आसान बनाने के लिए पंक्तियों में इंडेंट लगाता है। इससे फ़ाइल बड़ी हो जाती है।',
  'export.optimize.indent': 'इंडेंट',
  'export.optimize.advanced': 'उन्नत',
  'export.optimize.reset': 'डिफ़ॉल्ट सेटिंग बहाल करें',
  'export.optimize.info': '{option} के बारे में',
  'export.optimize.group.document': 'दस्तावेज़',
  'export.optimize.group.ids': 'आईडी',
  'export.optimize.group.numbers': 'संख्याएँ और पाथ',
  'export.optimize.group.colours': 'रंग',
  'export.optimize.group.styles': 'स्टाइल',
  'export.optimize.group.structure': 'संरचना',
  'export.optimize.group.attributes': 'एट्रिब्यूट',
  'export.optimize.plugin.removeDoctype': 'DOCTYPE हटाएँ',
  'export.optimize.plugin.removeDoctypeHint':
    '<!DOCTYPE> की पंक्ति हटाता है। SVG को इसकी ज़रूरत नहीं है।',
  'export.optimize.plugin.removeXMLProcInst': 'XML घोषणा हटाएँ',
  'export.optimize.plugin.removeXMLProcInstHint': 'सबसे ऊपर की <?xml …?> पंक्ति हटाता है।',
  'export.optimize.plugin.removeComments': 'टिप्पणियाँ हटाएँ',
  'export.optimize.plugin.removeCommentsHint': '<!-- comments --> हटाता है।',
  'export.optimize.plugin.removeMetadata': 'मेटाडेटा हटाएँ',
  'export.optimize.plugin.removeMetadataHint':
    'लेखक और लाइसेंस की जानकारी वाले <metadata> एलिमेंट हटाता है।',
  'export.optimize.plugin.removeEditorsNSData': 'एडिटर का डेटा हटाएँ',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'Inkscape, Illustrator और दूसरे एडिटर अपने उपयोग के लिए जो एट्रिब्यूट और एलिमेंट जोड़ते हैं, उन्हें हटाता है।',
  'export.optimize.plugin.removeTitle': 'शीर्षक हटाएँ',
  'export.optimize.plugin.removeTitleHint':
    '<title> हटाता है। स्क्रीन रीडर और टूलटिप इसका उपयोग करते हैं, इसलिए सुलभ ग्राफ़िक्स के लिए इसे रखें।',
  'export.optimize.plugin.removeDesc': 'खाली विवरण हटाएँ',
  'export.optimize.plugin.removeDescHint':
    'ऐसे <desc> एलिमेंट हटाता है जो खाली हैं या केवल फ़ाइल बनाने वाले ऐप का नाम बताते हैं।',
  'export.optimize.plugin.removeDimensions': 'चौड़ाई और ऊँचाई हटाएँ',
  'export.optimize.plugin.removeDimensionsHint':
    'चौड़ाई और ऊँचाई हटाता है और viewBox रखता है, ताकि इमेज अपने कंटेनर के आकार के अनुसार स्केल हो सके।',
  'export.optimize.plugin.removeViewBox': 'viewBox हटाएँ',
  'export.optimize.plugin.removeViewBoxHint':
    'जब viewBox चौड़ाई और ऊँचाई से मेल खाता है, तो उसे हटाता है। इसके बाद इमेज कंटेनर के आकार के अनुसार स्केल नहीं होगी।',
  'export.optimize.plugin.cleanupIds': 'आईडी छोटी करें',
  'export.optimize.plugin.cleanupIdsHint':
    'आईडी छोटी करता है और अप्रयुक्त आईडी हटाता है। स्टाइलशीट या स्क्रिप्ट जिन आईडी का उपयोग कर सकती हैं, उन्हें वैसे ही रखता है।',
  'export.optimize.plugin.cleanupNumericValues': 'संख्याएँ राउंड करें',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'संख्याओं को तय सटीकता तक राउंड करता है और px जैसी डिफ़ॉल्ट इकाइयाँ हटाता है।',
  'export.optimize.plugin.cleanupListOfValues': 'सूचियों की संख्याएँ राउंड करें',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'सूचियों की संख्याएँ भी राउंड करता है (बिंदु, viewBox और डैश की सूचियाँ)।',
  'export.optimize.plugin.convertPathData': 'पाथ डेटा छोटा करें',
  'export.optimize.plugin.convertPathDataHint':
    'पाथ डेटा को छोटे कमांड और सापेक्ष निर्देशांकों में लिखता है। संख्याओं को तय सटीकता तक राउंड करता है।',
  'export.optimize.plugin.convertTransform': 'रूपांतरण संक्षिप्त करें',
  'export.optimize.plugin.convertTransformHint': 'रूपांतरण की सूचियों को मिलाकर छोटा करता है।',
  'export.optimize.plugin.convertShapeToPath': 'आकृतियों को पाथ में बदलें',
  'export.optimize.plugin.convertShapeToPathHint':
    'आयत, रेखाएँ और बहुभुज पाथ में बदलता है। डिफ़ॉल्ट रूप से बंद है, क्योंकि इससे ऐनिमेटेड आकृतियों की गति रुक जाएगी।',
  'export.optimize.plugin.convertEllipseToCircle': 'दीर्घवृत्त को वृत्त में बदलें',
  'export.optimize.plugin.convertEllipseToCircleHint':
    'समान त्रिज्याओं वाले दीर्घवृत्त को वृत्त के रूप में लिखता है।',
  'export.optimize.plugin.mergePaths': 'पाथ मिलाएँ',
  'export.optimize.plugin.mergePathsHint':
    'एक जैसे दिखने वाले पास-पास के पाथ को जोड़कर एक पाथ बनाता है।',
  'export.optimize.plugin.convertColors': 'रंग कोड छोटे करें',
  'export.optimize.plugin.convertColorsHint': 'रंगों को सबसे छोटे रूप में लिखता है, जैसे #f00।',
  'export.optimize.plugin.convertOneStopGradients': 'एक स्टॉप वाले ग्रेडिएंट को रंग में बदलें',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'एक स्टॉप वाले ग्रेडिएंट की जगह उसी स्टॉप का रंग लिखता है।',
  'export.optimize.plugin.mergeStyles': 'स्टाइल एलिमेंट मिलाएँ',
  'export.optimize.plugin.mergeStylesHint': 'कई <style> एलिमेंट को मिलाकर एक एलिमेंट बनाता है।',
  'export.optimize.plugin.inlineStyles': 'स्टाइल को एलिमेंट में ले जाएँ',
  'export.optimize.plugin.inlineStylesHint':
    'केवल एक एलिमेंट से मेल खाने वाले CSS नियमों को उसी के style एट्रिब्यूट में ले जाता है। डिफ़ॉल्ट रूप से बंद है, क्योंकि इससे ड्रॉइंग का रूप बदल सकता है।',
  'export.optimize.plugin.minifyStyles': 'स्टाइल संक्षिप्त करें',
  'export.optimize.plugin.minifyStylesHint':
    '<style> एलिमेंट और style एट्रिब्यूट में CSS का आकार घटाता है। ऐनिमेशन बने रहते हैं।',
  'export.optimize.plugin.convertStyleToAttrs': 'स्टाइल को एट्रिब्यूट में बदलें',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'जहाँ कम जगह लगती है, वहाँ स्टाइल के गुणों को एट्रिब्यूट के रूप में लिखता है।',
  'export.optimize.plugin.collapseGroups': 'अनावश्यक समूह हटाएँ',
  'export.optimize.plugin.collapseGroupsHint':
    'ऐसे समूह हटाता है जिनका कोई असर नहीं होता। डिफ़ॉल्ट रूप से बंद है, क्योंकि इससे बोन वाले किरदारों का ऐनिमेशन बिगड़ जाता है।',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'साझा एट्रिब्यूट समूहों में ले जाएँ',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'सभी चाइल्ड एलिमेंट के साझा एट्रिब्यूट उनके समूह में ले जाता है।',
  'export.optimize.plugin.moveGroupAttrsToElems': 'समूह के रूपांतरण चाइल्ड एलिमेंट में ले जाएँ',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'समूह का रूपांतरण उसके पाथ में ले जाता है।',
  'export.optimize.plugin.removeHiddenElems': 'छिपे एलिमेंट हटाएँ',
  'export.optimize.plugin.removeHiddenElemsHint':
    'न दिखने वाले एलिमेंट हटाता है। डिफ़ॉल्ट रूप से बंद है, क्योंकि इससे धीरे-धीरे दिखाई देने वाली आकृतियाँ भी हट जाती हैं।',
  'export.optimize.plugin.removeEmptyContainers': 'खाली समूह हटाएँ',
  'export.optimize.plugin.removeEmptyContainersHint':
    'ऐसे समूह और दूसरे कंटेनर हटाता है जिनमें कुछ भी नहीं है।',
  'export.optimize.plugin.removeUselessDefs': 'अप्रयुक्त परिभाषाएँ हटाएँ',
  'export.optimize.plugin.removeUselessDefsHint':
    'ऐसे ग्रेडिएंट, पैटर्न और दूसरी परिभाषाएँ हटाता है जिनका कहीं उपयोग नहीं है।',
  'export.optimize.plugin.removeEmptyText': 'खाली टेक्स्ट हटाएँ',
  'export.optimize.plugin.removeEmptyTextHint':
    'ऐसे टेक्स्ट एलिमेंट हटाता है जिनमें कोई टेक्स्ट नहीं है।',
  'export.optimize.plugin.sortDefsChildren': 'परिभाषाएँ क्रमबद्ध करें',
  'export.optimize.plugin.sortDefsChildrenHint':
    'परिभाषाओं को ऐसे क्रम में रखता है कि फ़ाइल बेहतर ढंग से संपीड़ित हो सके।',
  'export.optimize.plugin.cleanupAttrs': 'एट्रिब्यूट की स्पेसिंग ठीक करें',
  'export.optimize.plugin.cleanupAttrsHint':
    'एट्रिब्यूट के मानों से लाइन ब्रेक और अतिरिक्त स्पेस हटाता है।',
  'export.optimize.plugin.removeDeprecatedAttrs': 'अप्रचलित एट्रिब्यूट हटाएँ',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'ऐसे एट्रिब्यूट हटाता है जिन्हें SVG अब परिभाषित नहीं करता और जिनका कोई असर नहीं है।',
  'export.optimize.plugin.removeUnknownsAndDefaults': 'अज्ञात और डिफ़ॉल्ट एट्रिब्यूट हटाएँ',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'SVG के लिए अज्ञात एट्रिब्यूट और डिफ़ॉल्ट मान वाले एट्रिब्यूट हटाता है।',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'समूह के बेअसर एट्रिब्यूट हटाएँ',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'समूह से वे एट्रिब्यूट हटाता है जो उसके चाइल्ड एलिमेंट को विरासत में नहीं मिल सकते।',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'बेअसर स्ट्रोक और फ़िल हटाएँ',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'ऐसी स्ट्रोक और फ़िल सेटिंग हटाता है जिनसे कुछ भी नहीं बनता।',
  'export.optimize.plugin.cleanupEnableBackground': 'enable-background हटाएँ',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'पुराना enable-background एट्रिब्यूट तब हटाता है जब किसी फ़िल्टर को उसकी ज़रूरत नहीं होती।',
  'export.optimize.plugin.removeEmptyAttrs': 'खाली एट्रिब्यूट हटाएँ',
  'export.optimize.plugin.removeEmptyAttrsHint': 'खाली मान वाले एट्रिब्यूट हटाता है।',
  'export.optimize.plugin.removeUnusedNS': 'अप्रयुक्त नेमस्पेस हटाएँ',
  'export.optimize.plugin.removeUnusedNSHint':
    'ऐसी नेमस्पेस घोषणाएँ हटाता है जिनका कहीं उपयोग नहीं है।',
  'export.optimize.plugin.sortAttrs': 'एट्रिब्यूट क्रमबद्ध करें',
  'export.optimize.plugin.sortAttrsHint':
    'एट्रिब्यूट तय क्रम में लिखता है, ताकि फ़ाइल बेहतर ढंग से संपीड़ित हो सके।',
  'export.optimize.plugin.removeXlink': 'xlink:href की जगह href का उपयोग करें',
  'export.optimize.plugin.removeXlinkHint':
    'लिंक को केवल href से लिखता है, जिसे आज के ब्राउज़र पढ़ सकते हैं। बहुत पुराने व्यूअर को xlink:href चाहिए।',
} satisfies Record<OptimizeKey, string>
