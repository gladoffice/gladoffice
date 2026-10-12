import { useEffect, useMemo } from 'react';
import { DisplayTransform } from '@/engine/text/model/DisplayTransform';
import { EditTextCommand } from '@/engine/text/commands/EditTextCommand';
import { ReflowWrapCommand } from '@/engine/text/commands/ReflowWrapCommand';
import { InsertTextCommand } from '@/engine/text/commands/InsertTextCommand';
import { MoveTextRunCommand } from '@/engine/text/commands/MoveTextRunCommand';
import { SetImageTransformCommand } from '@/engine/text/commands/SetImageTransformCommand';
import { editorStore, ensurePageRead, withTextFonts } from '@/app/editor/editorSession';
import { familyOf } from '@/engine/text/util/fontFamily';
import { warmFamilyFont } from '@/engine/fonts/fallback';
import {
  useEditorSelection,
  useEditorState,
  useHighlightedRunId,
} from '@/app/editor/hooks/useEditorState';
import { useViewStore } from '@/app/stores/viewStore';
import { TextRunOverlay } from './TextRunOverlay';
import { ImageHandle } from './ImageHandle';
import { AnnotationOutline } from './AnnotationOutline';

export interface EditOverlayProps {
  pageIndex: number;
  /** CSS pixels per PDF point. */
  cssScale: number;
  /** Monotonic counter of the bitmap currently painted under the overlay. */
  paintedRevision: number;
}

/** The editable layer of one page: one positioned element per text run / image. */
export function EditOverlay({ pageIndex, cssScale, paintedRevision }: EditOverlayProps) {
  const state = useEditorState();
  const selection = useEditorSelection();
  const highlightedRunId = useHighlightedRunId();
  const tool = useViewStore((s) => s.tool);
  const page = state.pages[pageIndex];

  // Re-run whenever the page snapshot is republished (a fresh attach after a
  // save publishes empty pages); `ensurePageRead` is a no-op once loaded.
  useEffect(() => {
    ensurePageRead(pageIndex);
  }, [pageIndex, page]);

  const transform = useMemo(
    () => (page ? DisplayTransform.fromData(page.display) : null),
    [page?.display],
  );
  if (!page || !transform || !state.hasDocument) return null;

  const pageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'addText') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xd = (e.clientX - rect.left) / cssScale;
    const yd = page.height - (e.clientY - rect.top) / cssScale;
    const p = transform.invert(xd, yd);
    const cmd = new InsertTextCommand({ pageIndex, x: p.x, y: p.y, text: 'New text' });
    editorStore.dispatch(cmd);
    if (cmd.insertedRunId) editorStore.selection.selectOne(cmd.insertedRunId);
    useViewStore.getState().setTool('edit');
  };

  return (
    <div
      className="absolute inset-0"
      style={{
        pointerEvents: tool === 'addText' ? 'auto' : 'none',
        cursor: tool === 'addText' ? 'text' : undefined,
      }}
      onClick={pageClick}
      data-testid={`edit-overlay-${pageIndex}`}
    >
      {(page.annotations ?? []).map((annotation) => (
        <AnnotationOutline
          key={annotation.id}
          annotation={annotation}
          pageHeight={page.height}
          transform={transform}
          scale={cssScale}
        />
      ))}
      {page.images.map((image) => (
        <ImageHandle
          key={image.id}
          image={image}
          pageHeight={page.height}
          transform={transform}
          scale={cssScale}
          selected={selection.imageIds.includes(image.id)}
          onSelect={() => editorStore.selection.selectImage(image.id)}
          onTransformCommit={(nextBounds) =>
            editorStore.dispatch(
              new SetImageTransformCommand({ pageIndex, imageId: image.id, nextBounds }),
            )
          }
        />
      ))}
      {page.runs.map((run) => (
        <TextRunOverlay
          key={run.id}
          run={run}
          pageHeight={page.height}
          pageWidth={page.width}
          transform={transform}
          scale={cssScale}
          widthMode={state.widthMode}
          pageRevision={paintedRevision}
          selected={selection.runIds.includes(run.id)}
          highlighted={highlightedRunId === run.id}
          onSelect={(shiftKey) => {
            // edits that outgrow the run's own subset complete from its real face
            warmFamilyFont(familyOf(run.fontId), run.text);
            if (shiftKey) editorStore.selection.toggle(run.id);
            else editorStore.selection.selectOne(run.id);
          }}
          onEdit={(nextText) => {
            withTextFonts(
              nextText,
              () => {
                const current = editorStore.document?.page(pageIndex).findRun(run.id);
                if (!current || current.text === nextText) return;
                editorStore.dispatch(new EditTextCommand({ pageIndex, runId: run.id, nextText }));
              },
              run.text,
              familyOf(run.fontId),
            );
          }}
          onMove={(dx, dy) =>
            editorStore.dispatch(new MoveTextRunCommand({ pageIndex, runId: run.id, dx, dy }))
          }
          onWrap={(maxWidthPt) =>
            withTextFonts(
              run.text,
              () =>
                editorStore.dispatch(
                  new ReflowWrapCommand({ pageIndex, runId: run.id, maxWidthPt }),
                ),
              '',
              familyOf(run.fontId),
            )
          }
        />
      ))}
    </div>
  );
}
