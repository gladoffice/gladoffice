// SPDX-License-Identifier: Apache-2.0
import type { OpFailure } from '@gladoffice/platform/op-catalog';

/** A headless op refused with its reason (docs/spec/pdf-agent.md, Command line and MCP). */
export class Rejected extends Error {
  constructor(
    message: string,
    readonly reason: OpFailure['reason'] = 'op_rejected',
    readonly extra: Partial<OpFailure> = {},
  ) {
    super(message);
  }
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
