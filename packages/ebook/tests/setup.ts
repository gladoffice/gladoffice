// SPDX-License-Identifier: Apache-2.0
// What browsers have and jsdom lacks, for the vendored reader.
if (!globalThis.CSS?.escape) {
  const escape = (value: string) => value.replace(/[^\w-]/g, (c) => `\\${c}`)
  Object.assign(globalThis, { CSS: { ...globalThis.CSS, escape } })
}
