// SPDX-License-Identifier: Apache-2.0
/** Editor-owned live anchor state. The panel never computes document ranges. */
export interface AgentPanelEditQueueItem {
  id: string
  summary: string
  instruction: string
  live: boolean
}
export interface AgentPanelEditQueueSnapshot {
  items: readonly AgentPanelEditQueueItem[]
  maxItems: number
  maxInstructionLength: number
}
export interface AgentPanelPreparedBatch {
  id: string
  /** An opaque editor-owned multi-range capture, never model-supplied target authority. */
  selectionId: string
  instruction: string
  displayText: string
  /** Includes consumed orphaned entries; the port preserves entries changed after preparation. */
  itemIds: readonly string[]
}
export interface AgentPanelEditQueuePort {
  readonly snapshot: AgentPanelEditQueueSnapshot
  subscribe(listener: (snapshot: AgentPanelEditQueueSnapshot) => void): () => void
  locate(id: string): void | Promise<void>
  editInstruction(id: string, instruction: string): void | Promise<void>
  remove(id: string): void | Promise<void>
  clear(): void | Promise<void>
  /** Resolve live anchors at activation, order execution bottom-up and capture immutable scope. */
  prepareBatch(): Promise<AgentPanelPreparedBatch | null>
  /** Consume only the exact prepared entries, after the runtime accepts the batch. */
  consume(batchId: string): void | Promise<void>
  /** Release the temporary capture after rejection or run settlement, never while it is active. */
  releaseBatch(batchId: string): void | Promise<void>
}
