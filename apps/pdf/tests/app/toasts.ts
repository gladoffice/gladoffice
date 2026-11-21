// SPDX-License-Identifier: Apache-2.0
import { setToastEmitter, type ToastData } from '@gladoffice/ui/toast-bus';

/** The toasts the editor sends to the shared toast from now on (no ToastHost mounted). */
export function recordToasts(): ToastData[] {
  const seen: ToastData[] = [];
  setToastEmitter((toast) => seen.push(toast));
  return seen;
}
