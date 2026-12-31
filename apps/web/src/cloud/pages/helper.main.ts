// SPDX-License-Identifier: Apache-2.0
import { helperStep, type HelperConfig } from './helper'
import { showPicker } from './picker'

declare const __HELPER__: HelperConfig

const fragment = location.hash.slice(1)
// the token leaves the address before anything else runs
history.replaceState(null, '', location.pathname)
void (async () => {
  let next: string | undefined
  try {
    next = await helperStep(__HELPER__, fragment, sessionStorage, showPicker)
  } catch {
    // a browser that keeps nothing for this site: there is no way through Google and back
  }
  location.replace(next ?? new URL('/', __HELPER__.back))
})()
