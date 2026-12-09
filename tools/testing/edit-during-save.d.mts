// SPDX-License-Identifier: Apache-2.0
export declare function editDuringSave<Capture extends { rev?: number }>(editor: {
  save: () => Promise<Capture>
  edit: () => unknown
  reported: () => number
  saved: (capture: Capture) => unknown
}): Promise<{ capture: Capture; next: Capture }>
