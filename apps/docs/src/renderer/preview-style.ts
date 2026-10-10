// SPDX-License-Identifier: Apache-2.0
/** Serialize document geometry without introducing chrome colors or a UI framework. */
export function previewStyle(style: Record<string, string | number | undefined>): string {
  return Object.entries(style)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => {
      const css = name.startsWith('--')
        ? name
        : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
      const unit =
        typeof value === 'number' &&
        !name.startsWith('--') &&
        ![
          'fontWeight',
          'zIndex',
          'opacity',
          'lineHeight',
          'flexGrow',
          'flexShrink',
          'order',
        ].includes(name)
          ? 'px'
          : ''
      return `${css}:${value}${unit}`
    })
    .join(';')
}

/** Include the print sheet's cloned page while excluding other editors' previews. */
export function scopePreviewCss(css: string, id: string): string {
  return css.replace(/\.pv-page\b/g, `:is(#${id} .pv-page, .pv-page[data-preview-id="${id}"])`)
}
