// SPDX-License-Identifier: Apache-2.0
// Files dropped on the Tools page, on their way to Batch convert (docs/spec/tools.md).
let waiting: File[] = []

export const handFiles = (files: File[]): void => void (waiting = files)

export function takeFiles(): File[] {
  const files = waiting
  waiting = []
  return files
}
