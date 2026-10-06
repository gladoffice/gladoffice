import type { Locale } from './index'

/** The active UI locale. Reading `locale.current` in markup or `$derived` re-renders on change. */
export const locale = $state({ current: 'en' as Locale })
