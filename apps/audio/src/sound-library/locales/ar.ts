// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'الفئات',
  all: 'الكل',
  search: 'Search sounds',
  clear: 'مسح',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'تشغيل {name}',
  stop: 'إيقاف {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'طبيعة',
  category_objects: 'أشياء',
  category_people: 'أشخاص',
  category_music: 'موسيقى',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
