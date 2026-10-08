import { useSyncExternalStore } from 'react';
import type { EditorViewState } from '@/engine/text/store/EditorStore';
import type { SelectionState } from '@/engine/text/types';
import { editorStore } from '@/app/editor/editorSession';

export function useEditorState(): EditorViewState {
  return useSyncExternalStore(
    (cb) => editorStore.subscribe(() => cb()),
    () => editorStore.getState(),
    () => editorStore.getState(),
  );
}

export function useEditorSelection(): SelectionState {
  return useSyncExternalStore(
    (cb) => editorStore.selection.subscribe(() => cb()),
    () => editorStore.selection.value,
    () => editorStore.selection.value,
  );
}

export function useHighlightedRunId(): string | null {
  return useSyncExternalStore(
    (cb) => editorStore.selection.highlight.subscribe(() => cb()),
    () => editorStore.selection.highlight.get(),
    () => editorStore.selection.highlight.get(),
  );
}
