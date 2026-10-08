import { useEffect, useState } from 'react';
import { useFileActions } from './useFileActions';

/** Accepts PDF drops anywhere in the window. Returns whether a drag is in progress. */
export function useFileDrop(): boolean {
  const { openFile } = useFileActions();
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const onEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      depth++;
      setDragging(true);
    };
    const onLeave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDragging(false);
    };
    const onOver = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
    };
    const onDrop = async (e: DragEvent) => {
      depth = 0;
      setDragging(false);
      const files = Array.from(e.dataTransfer?.files ?? []).filter((f) =>
        f.name.toLowerCase().endsWith('.pdf') || f.type === 'application/pdf',
      );
      if (!files.length) return;
      e.preventDefault();
      // Each dropped PDF gets its own tab.
      for (const file of files) await openFile({ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [openFile]);
  return dragging;
}
