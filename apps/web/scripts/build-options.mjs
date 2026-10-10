// SPDX-License-Identifier: Apache-2.0
/** Read the explicit build-only profile; reject accidental ambiguous values. */
export function lowMemoryEnabled(value) {
  if (value === undefined || value === '0') return false
  if (value === '1') return true
  throw new Error('GLADOFFICE_BUILD_LOW_MEMORY must be unset, 0 or 1.')
}

export function buildSettings(env = process.env) {
  const lowMemory = lowMemoryEnabled(env.GLADOFFICE_BUILD_LOW_MEMORY)
  const heap = env.GLADOFFICE_BUILD_HEAP_MB ?? (lowMemory ? '4608' : '8192')
  if (!/^\d+$/.test(heap) || Number(heap) < 256)
    throw new Error('GLADOFFICE_BUILD_HEAP_MB must be a positive memory limit of at least 256 MiB.')
  return { lowMemory, heap }
}
