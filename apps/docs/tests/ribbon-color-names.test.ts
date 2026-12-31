// SPDX-License-Identifier: Apache-2.0
// docs/spec/shell.md, Colours are the shared picker
import { mount, unmount } from 'svelte'
import { expect, it } from 'vitest'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import ColorPicker from '@gladoffice/ui/svelte/ColorPicker.svelte'
import { COLOR_NAME_KEYS } from '../src/renderer/ribbon-color-model'

it('the shared palette names its swatches as the ribbon does, in every language', async () => {
  for (const lang of LANGS) {
    document.documentElement.lang = lang
    const target = document.createElement('div')
    const props = { value: null, themeColors: '', standardColors: '', onPick: () => {} }
    const palette = mount(ColorPicker, { target, props })
    const row = (name: string) =>
      [...target.querySelectorAll(`.${name} .gcp-swatch`)].map((swatch) => swatch.ariaLabel)
    const names = Object.values(COLOR_NAME_KEYS).map((key) => translate(lang, key))
    expect([...row('gcp-theme-base'), ...row('gcp-standard-row')].sort(), lang).toEqual(
      names.sort(),
    )
    await unmount(palette)
  }
  document.documentElement.removeAttribute('lang')
})
