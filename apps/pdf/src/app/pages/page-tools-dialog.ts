// SPDX-License-Identifier: Apache-2.0
import type { PaperSize } from '@/engine/pdfdoc/page-tools-size';
import type { NupOptions } from '@/engine/pdfdoc/page-tools-layout';
import type { GridCount } from '@/engine/pdfdoc/page-tools-grid';

export type PageToolRequest =
  | { type: 'size'; size: PaperSize }
  | { type: 'nup'; options: NupOptions }
  | { type: 'grid'; count: GridCount };

export interface PageToolsDialogProps {
  mode: PageToolRequest['type'];
  lang: string;
  documentKey: object;
  pageCount: number;
  firstPageSize: PaperSize;
  /** Live document permission; exclude this operation's own busy state. */
  canApply: boolean;
  onApply(request: PageToolRequest, signal: AbortSignal): Promise<boolean>;
  onClose(): void;
}
