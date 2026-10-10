// SPDX-License-Identifier: Apache-2.0
import type { DecorationRegion } from '@/engine/pdfium/decoration-groups';

export interface DecorationSelectionProps {
  documentKey: object;
  lang: string;
  regions: DecorationRegion[];
  /** CSS pixels per display-PDF point. */
  zoom: number;
  selectedId: string | null;
  /** Live modification permission, excluding this operation's own busy state. */
  canRemove: boolean;
  onSelect(groupId: string | null): void;
  onRemove(groupId: string, signal: AbortSignal): Promise<boolean>;
}
