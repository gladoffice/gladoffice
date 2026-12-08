// SPDX-License-Identifier: Apache-2.0
// The shared colour field (@gladoffice/ui ColorDropdown) in tests: its well shows the colour,
// and a colour is typed into More Colors' hex field.
import { fireEvent, waitFor } from '@testing-library/svelte'

/** the well's colour as #rrggbb */
export function wellColor(well: Element): string {
  const css = (well as HTMLElement).style.backgroundColor || (well as HTMLElement).style.background
  const rgb = css.match(/\d+/g)
  if (!css.startsWith('rgb') || !rgb) return css.toLowerCase()
  return `#${rgb
    .slice(0, 3)
    .map((n) => Number(n).toString(16).padStart(2, '0'))
    .join('')}`
}

/** the tool rail's foreground and background wells, which load after the editor opens */
export function railWells($: (selector: string) => HTMLElement | null) {
  return waitFor(
    () => {
      const fg = $('[data-pe-foreground]')
      const bg = $('[data-pe-background]')
      if (!fg || !bg) throw new Error('no rail wells yet')
      return { fg, bg }
    },
    { timeout: 10_000 },
  )
}

/** opens the well's palette, types `hex` into More Colors and closes it again */
export async function pickColor(well: Element, hex: string): Promise<void> {
  const field = well.closest('.menu-select')!
  const get = <T extends Element>(selector: string) => {
    const el = field.querySelector<T>(selector)
    if (!el) throw new Error(`no ${selector} yet`)
    return el
  }
  await fireEvent.click(well)
  // the palette loads on first use
  await fireEvent.click(await waitFor(() => get('.gcp-more'), { timeout: 10_000 }))
  const input = await waitFor(() => get<HTMLInputElement>('.gcp-hex'))
  input.value = hex
  await fireEvent.input(input)
  await fireEvent.click(well)
}
