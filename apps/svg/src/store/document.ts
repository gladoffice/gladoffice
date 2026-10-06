import { createStore } from 'zustand/vanilla'
import { createIntroSample } from '../samples/intro'
import type { Project } from '../model/types'
import type { FileHandle } from '../platform/types'
import type { Command } from './commands'
import { prepareAnimationAwareCommand } from './animation-interceptor'
import { usePlaybackStore } from './playback'
import { useTimelineStore } from './timeline'

export interface DocumentState {
  project: Project;
  commandRevision: number;
  /** Identifies the current position in the history, not how far it travelled. */
  historyRevision: number;
  /** The `historyRevision` that was last written to disk. */
  savedRevision: number;
  filePath: string | null;
  fileName: string | null;
  execute(cmd: Command): void;
  undo(): void; redo(): void;
  canUndo(): boolean; canRedo(): boolean;
  isDirty(): boolean;
  markSaved(handle: FileHandle | null): void;
  replaceProject(p: Project, resetHistory: boolean): void;
}

interface HistoryEntry {
  command: Command
  before: Project
  after: Project
  undoProject: Project
  /** Revision this entry leads to, and the one undoing it returns to. */
  revision: number
  previousRevision: number
}

let undoStack: HistoryEntry[] = []
let redoStack: HistoryEntry[] = []
let revisionSequence = 0

export const useDocumentStore = createStore<DocumentState>((set, get) => ({
  project: createIntroSample(),
  commandRevision: 0,
  historyRevision: 0,
  savedRevision: 0,
  filePath: null,
  fileName: null,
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
    const revision = ++revisionSequence
    if (
      effectiveCommand.mergeKey
      && previous?.command.mergeKey === effectiveCommand.mergeKey
    ) {
      undoStack = [
        ...undoStack.slice(0, -1),
        {
          command: effectiveCommand,
          before: previous.before,
          after,
          undoProject: previous.undoProject,
          revision,
          previousRevision: previous.previousRevision,
        },
      ]
    } else {
      undoStack = [...undoStack, {
        command: effectiveCommand,
        before,
        after,
        undoProject,
        revision,
        previousRevision: get().historyRevision,
      }]
    }
    redoStack = []
    set({ project: after, commandRevision: get().commandRevision + 1, historyRevision: revision })
  },
  undo() {
    const entry = undoStack.at(-1)
    if (!entry) return
    undoStack = undoStack.slice(0, -1)
    redoStack = [...redoStack, entry]
    set({ project: entry.undoProject, historyRevision: entry.previousRevision })
  },
  redo() {
    const entry = redoStack.at(-1)
    if (!entry) return
    redoStack = redoStack.slice(0, -1)
    undoStack = [...undoStack, entry]
    set({ project: entry.after, historyRevision: entry.revision })
  },
  canUndo() {
    return undoStack.length > 0
  },
  canRedo() {
    return redoStack.length > 0
  },
  isDirty() {
    return get().historyRevision !== get().savedRevision
  },
  markSaved(handle) {
    set({
      savedRevision: get().historyRevision,
      filePath: handle?.path ?? null,
      fileName: handle?.name ?? null,
    })
  },
  replaceProject(project, resetHistory) {
    const revision = ++revisionSequence
    if (!resetHistory) {
      set({ project, historyRevision: revision })
      return
    }
    // A freshly loaded document starts clean and unattached; the caller
    // re-attaches a file with `markSaved` when one is known.
    undoStack = []
    redoStack = []
    set({
      project,
      historyRevision: revision,
      savedRevision: revision,
      filePath: null,
      fileName: null,
    })
  },
}))
