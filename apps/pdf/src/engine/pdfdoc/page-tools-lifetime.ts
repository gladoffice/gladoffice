// SPDX-License-Identifier: Apache-2.0

/** Let Cancel and host/document changes run between generated pages. */
export async function pageToolCheckpoint(signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  signal?.throwIfAborted();
}
