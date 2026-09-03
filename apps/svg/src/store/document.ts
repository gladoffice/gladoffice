import { create } from 'zustand'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import type { Command } from './commands'
import { prepareAnimationAwareCommand } from './animation-interceptor'
import { usePlaybackStore } from './playback'
import { useTimelineStore } from './timeline'

export interface DocumentState {
  project: Project;
  commandRevision: number;
  execute(cmd: Command): void;
  undo(): void; redo(): void;
  canUndo(): boolean; canRedo(): boolean;
  replaceProject(p: Project, resetHistory: boolean): void;
}

interface HistoryEntry {
  command: Command
  before: Project
  after: Project
  undoProject: Project
}

let undoStack: HistoryEntry[] = []
let redoStack: HistoryEntry[] = []

export const useDocumentStore = create<DocumentState>((set, get) => ({
  project: createDefaultProject(),
  commandRevision: 0,
  execute(command) {
    const before = get().project
    const effectiveCommand = prepareAnimationAwareCommand(
      command,
      before,
      usePlaybackStore.getState().currentTime,
      useTimelineStore.getState().autoKey,
    )
    const after = effectiveCommand.apply(before)
    if (after === before) return

    const undoProject = effectiveCommand.invert(before)
    const previous = undoStack.at(-1)
    if (
      effectiveCommand.mergeKey
      && previous?.command.mergeKey === effectiveCommand.mergeKey
    ) {
      undoStack = [
        ...undoStack.slice(0, -1),
        { command: effectiveCommand, before: previous.before, after, undoProject: previous.undoProject },
      ]
    } else {
      undoStack = [...undoStack, { command: effectiveCommand, before, after, undoProject }]
    }
    redoStack = []
    set({ project: after, commandRevision: get().commandRevision + 1 })
  },
  undo() {
    const entry = undoStack.at(-1)
    if (!entry) return
    undoStack = undoStack.slice(0, -1)
    redoStack = [...redoStack, entry]
    set({ project: entry.undoProject })
  },
  redo() {
    const entry = redoStack.at(-1)
    if (!entry) return
    redoStack = redoStack.slice(0, -1)
    undoStack = [...undoStack, entry]
    set({ project: entry.after })
  },
  canUndo() {
    return undoStack.length > 0
  },
  canRedo() {
    return redoStack.length > 0
  },
  replaceProject(project, resetHistory) {
    if (resetHistory) {
      undoStack = []
      redoStack = []
    }
    set({ project })
  },
}))
