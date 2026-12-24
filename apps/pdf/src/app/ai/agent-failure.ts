// SPDX-License-Identifier: Apache-2.0
import type { AgentErrorCode } from '@gladoffice/platform';
import { DocumentOpRefused } from '../document/op-refused';

export interface PdfAgentPermissions {
  modify: boolean;
  copy: boolean;
  annotate: boolean;
  fillForms: boolean;
  assemble: boolean;
}

/** A refusal whose fixed, application-written message reaches the model (or the CLI). */
export class PdfAgentFailure extends DocumentOpRefused {
  constructor(
    readonly code: AgentErrorCode,
    message: string,
  ) {
    super(message);
  }
}
