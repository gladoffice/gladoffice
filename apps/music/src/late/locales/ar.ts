// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'ملاءمة العرض (حتى 100%)',
  regions: 'التنقّل بين الشريط العلوي والمحرر',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'تسجيل اللحن',
  humCountIn: 'غنِّ بعد العد التمهيدي: {beats}',
  humRecording: 'التسجيل جارٍ. غنِّ خطًا لحنيًا واحدًا أو دندنه.',
  humLevel: 'مستوى الإدخال',
  humStop: 'إيقاف',
  humAnalysing: 'جارٍ الاستماع إلى اللحن…',
  humSummary: 'عدد النغمات: {notes}، وعدد الموازير: {bars}، وسلّم الغناء: {key}',
  humPreview: 'النغمات المسموعة، مازورةً تلو الأخرى',
  humGrid: 'الشبكة',
  humEighths: 'ذات السنّ',
  humSixteenths: 'ذات السنّين',
  humOctave: 'أوكتاف',
  humOctaveDown: 'أوكتاف أدنى',
  humOctaveUp: 'أوكتاف أعلى',
  humAsSung: 'كما غُنّيت',
  humAsSungTooltip: 'تدوين النغمات كما غُنّيت دون نقلها إلى درجات السلّم الموسيقي',
  humToKey: 'النقل إلى سلّم المدوّنة الموسيقية ({key})',
  humInsert: 'إدراج',
  humAgain: 'إعادة التسجيل',
  humDenied:
    'لم يُسمح باستخدام الميكروفون. اسمح لهذا الموقع باستخدامه في إعدادات المواقع بالمتصفح، ثم حاول مجددًا.',
  humNoMicrophone: 'لم يُعثر على ميكروفون. صِل ميكروفونًا وحاول مجددًا.',
  humUnsupported: 'لا يستطيع هذا المتصفح التسجيل من ميكروفون.',
  humNothing: 'لم يُسمع لحن. غنِّ أو دندن بصوت أعلى قليلًا، نغمةً تلو الأخرى.',
  humFailed: 'تعذّر تسجيل اللحن: {reason}',
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
