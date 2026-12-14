// SPDX-License-Identifier: Apache-2.0
export declare function perfSkipReason(
  env?: Record<string, string | undefined>,
  load?: number,
  cores?: number,
): string
export declare function expectBudget(
  expect: (value: number, message?: string) => { toBeLessThan(limit: number): unknown },
  label: string,
  value: number,
  limit: number,
  skip?: string,
): void
export declare function median(values: readonly number[]): number
