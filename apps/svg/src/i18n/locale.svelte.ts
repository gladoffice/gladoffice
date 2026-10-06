/** The active locale, reactive so every `t()` call in a template follows a switch. */
export const locale = $state({ current: 'en' })
