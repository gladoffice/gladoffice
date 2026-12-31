// SPDX-License-Identifier: Apache-2.0
import { helperStep, type HelperConfig } from './helper'
import { showPicker } from './picker'

declare const __HELPER__: HelperConfig

const fragment = location.hash.slice(1)
// the token leaves the address before anything else runs
history.replaceState(null, '', location.pathname)
void helperStep(__HELPER__, fragment, sessionStorage, showPicker).then((next) =>
  location.replace(next ?? new URL('/', __HELPER__.back)),
)
