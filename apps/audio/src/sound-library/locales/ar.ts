// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'مكتبة الأصوات',
  categories: 'الفئات',
  all: 'الكل',
  search: 'بحث في الأصوات',
  clear: 'مسح',
  count:
    '{count, plural, zero {لا أصوات} one {صوت واحد} two {صوتان} few {# أصوات} many {# صوتًا} other {# صوت}}',
  empty: 'لا توجد أصوات مطابقة',
  play: 'تشغيل {name}',
  stop: 'إيقاف {name}',
  category_interface: 'الواجهة',
  category_transitions: 'الانتقالات',
  category_nature: 'طبيعة',
  category_objects: 'أشياء',
  category_people: 'أشخاص',
  category_music: 'موسيقى',
  category_cartoon: 'كرتون',
  category_animals: 'حيوانات',
  category_home: 'المنزل',
  category_kitchen: 'المطبخ',
  category_vehicles: 'مركبات',
  category_machines: 'آلات',
  category_sport: 'رياضة',
  category_games: 'ألعاب',
  'category_science-fiction': 'خيال علمي',
  'category_horror-and-magic': 'رعب وسحر',
  category_ambience: 'أصوات محيطة',
} satisfies Record<keyof typeof en, string>
