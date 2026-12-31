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
  category_animals: 'Animals',
  category_home: 'Home',
  category_kitchen: 'Kitchen',
  category_vehicles: 'Vehicles',
  category_machines: 'Machines',
  category_sport: 'Sport',
  category_games: 'Games',
  'category_science-fiction': 'Science fiction',
  'category_horror-and-magic': 'Horror and magic',
  category_ambience: 'أصوات محيطة',
} satisfies Record<keyof typeof en, string>
