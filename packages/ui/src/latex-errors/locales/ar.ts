// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'تعذّرت قراءة هذه الصيغة. تحقّق من كود LaTeX.',
  unknownCommand: 'أمر غير معروف ⁦«{name}»⁩ عند المحرف {n}.',
  unknownEnvironment: 'بيئة غير معروفة ⁦«{name}»⁩ عند المحرف {n}.',
  missingClose: 'لم يُغلق ⁦«{name}»⁩ عند المحرف {n}.',
  unmatchedClose: 'لا توجد علامة فتح تقابل ⁦«{name}»⁩ عند المحرف {n}.',
  missingArgument: 'يتطلب ⁦«{name}»⁩ عند المحرف {n} وسيطًا.',
  missingEnd: 'البيئة ⁦«{name}»⁩ عند المحرف {n} غير منتهية.',
  badDelimiter: 'لا يمكن استخدام ⁦«{name}»⁩ عند المحرف {n} كقوس.',
  unexpected: 'رمز غير متوقع ⁦«{name}»⁩ عند المحرف {n}.',
} satisfies Record<keyof typeof en, string>
