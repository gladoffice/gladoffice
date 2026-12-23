// SPDX-License-Identifier: Apache-2.0
// Timing budgets in tests (docs/testing/e2e.md, Timing in tests). A wall-clock budget means
// something only on a machine that runs nothing else: the same check took 618 ms at load 19
// and well under its 400 ms limit alone. CI checks every budget (a runner does one job); a
// local run checks one only while the 1-minute load average is at most
// GLADOFFICE_PERF_MAX_LOAD (default a quarter of the cores, at least 2), and otherwise prints
// the measure and why it was not checked. GLADOFFICE_PERF=1 checks them at any load. A run
// with a slowed CPU (GLADOFFICE_E2E_CPU_THROTTLE) checks none: the limits are for a page at
// full speed.
import { cpus, loadavg } from 'node:os'

export function perfSkipReason(env = process.env, load = loadavg()[0], cores = cpus().length) {
  const rate = Number(env.GLADOFFICE_E2E_CPU_THROTTLE)
  if (rate > 1) return `the page's CPU is slowed ${rate} times (GLADOFFICE_E2E_CPU_THROTTLE)`
  if (env.CI || env.GLADOFFICE_PERF === '1') return ''
  const max = Number(env.GLADOFFICE_PERF_MAX_LOAD) || Math.max(2, cores / 4)
  if (load <= max) return ''
  return `the 1-minute load is ${load.toFixed(1)}, over ${max} (GLADOFFICE_PERF_MAX_LOAD)`
}

export function expectBudget(expect, label, value, limit, skip = perfSkipReason()) {
  const measured = `${label}: ${Math.round(value * 10) / 10} (budget under ${limit})`
  if (skip) {
    console.log(`${measured}; not checked: ${skip}`)
    return
  }
  console.log(measured)
  expect(value, label).toBeLessThan(limit)
}

export function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1]
}
