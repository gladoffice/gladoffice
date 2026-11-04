// SPDX-License-Identifier: Apache-2.0
import type en from './en'

/** Every dictionary has every English key (docs/spec/styles-site.md, Languages). */
export type Strings = Record<keyof typeof en, string>
