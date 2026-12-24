// SPDX-License-Identifier: Apache-2.0
/** the packs' loaders (on-use.ts), through this one import: each of its own would add its list of files to the first open */
export const onUse = () => import('./on-use')
