// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';

/** Groups several already-applied commands into one undo/redo step. */
export class CompositeCommand implements Command {
  readonly type = 'composite';
  private readonly commands: Command[];

  constructor(commands: Command[]) {
    this.commands = commands;
  }

  /** Append another already-applied command to this group. */
  push(cmd: Command): void {
    this.commands.push(cmd);
  }

  /** The most recent child - used to derive the group's coalesce key. */
  get last(): Command {
    return this.commands[this.commands.length - 1];
  }

  apply(doc: EditorDocument): void {
    for (const cmd of this.commands) cmd.apply(doc);
  }

  revert(doc: EditorDocument): void {
    for (let i = this.commands.length - 1; i >= 0; i--) {
      this.commands[i].revert(doc);
    }
  }

  dispose(): void {
    for (const cmd of this.commands) cmd.dispose?.();
  }

  revertedExactly(): boolean {
    return this.commands.every((cmd) => cmd.revertedExactly?.() === true);
  }

  coalesceKey(): string | null {
    return this.last.coalesceKey?.() ?? null;
  }

  describe(): string {
    return this.last.describe?.() ?? 'Edit';
  }
}
