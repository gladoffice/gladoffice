// SPDX-License-Identifier: Apache-2.0
// The tools' pixel options as extra options of the pixel pack (docs/spec/image-editor.md,
// Pixel art): one component, told which option it shows.
import type { Component } from 'svelte'
import type { ExtraOptionsProps } from '../tools/context'
import PixelOption from './PixelOption.svelte'

type Option = 'antiAlias' | 'eraser' | 'snap'

/** the extra options component for `option` */
export function optionFor(option: Option): Component<ExtraOptionsProps> {
  return (anchor, props) => PixelOption(anchor, { ...props, option })
}
