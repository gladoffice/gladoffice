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
  humFileTitle: 'Melody from audio file',
  humFileNote:
    'Works best for a single voice or instrument; a full mix with accompaniment gives poor results.',
  humFileTooLarge: '{name} is larger than 16 MiB.',
  humFileTooLong: '{name} is longer than 3 minutes. Choose a shorter recording of one melody line.',
  humFileUndecodable: 'This browser cannot read {name}. Convert it to WAV or FLAC and try again.',
  humFileNothing: 'No melody was heard in {name}.',
  humFileFailed: '{name} could not be transcribed: {reason}',
  noteValues: 'القيم الزمنية للنوتات',
  noteValuesDouble: 'مضاعفة',
  noteValuesHalve: 'تنصيف',
  noteValuesTooShort:
    'بعض النوتات لها بالفعل أقصر قيمة زمنية يمكن تدوينها (نوتة 1/64)، لذا لا يمكن تنصيف القيم الزمنية.',
  noteValuesTuplet: 'ستتجاوز مجموعة إيقاعية غير منتظمة خطّ مازورة. عدّل المجموعة أولًا.',
  noteValuesRefused: 'لا يمكن تغيير القيم الزمنية للنوتات هنا.',
} satisfies Record<keyof typeof en, string>
