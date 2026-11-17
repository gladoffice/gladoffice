// SPDX-License-Identifier: Apache-2.0
import type { IconNode } from 'lucide';

/** One row of an ActionMenu, or a separator line. */
export type ActionMenuEntry =
  | {
      label: string;
      onSelect: () => void;
      disabled?: boolean;
      testId?: string;
      /** The coverage id (docs/testing/coverage/pdf.json): tests select the entry by it. */
      command?: string;
      icon?: IconNode;
      /** A choice: shows a check mark when true (role menuitemcheckbox). */
      checked?: boolean;
    }
  | 'separator';
