// SPDX-License-Identifier: Apache-2.0
/**
 * A PDF page for Annotate for AI (docs/spec/ai.md, PDF editor): where a point of it shows,
 * what lies on it under the names the `pdf_*` tools use, and its picture.
 */
import {
  boundsOf,
  type AnnotatedPage,
  type AnnotationSet,
  type PageWords,
  type PlacedElement,
  type Point,
  type Rect,
} from '@gladoffice/annotate/payload';
import { renderRatio } from '@gladoffice/platform/agent-render';
import { readPageObjects } from '@/app/ai/object-executor';
import { listNotes } from '@/app/ai/read-lists';
import { captureCopySource } from '@/app/document/exportActions';
import { currentDocumentBytes } from '@/app/editor/editorSession';
import { documentStore } from '@/app/stores/documentStore';
import { pageIndexOf, pageObject } from '@/engine/pdfdoc/page-labels';
import { deviceToPage, pageToDevice } from '@/engine/pdfium/coords';
import type { PdfDocument } from '@/engine/pdfium/document';
import { readFields } from '@/engine/pdfium/forms';
import { visibleBox } from '@/engine/pdfium/pages';
import { renderPage } from '@/engine/pdfium/render';

/** PDFium's device points are whole numbers: thousandths of a point keep a mark where it is. */
const FINE = 1000;

/** A point of the page (as the tools count, y up) in points of the page as shown, y down. */
export function toDisplay(doc: PdfDocument, index: number, point: Point): Point {
  const at = pageToDevice(doc, index, point.x, point.y, FINE);
  return { x: at.x / FINE, y: at.y / FINE };
}
export const toPage = (doc: PdfDocument, index: number, point: Point): Point =>
  deviceToPage(doc, index, point.x * FINE, point.y * FINE, FINE);

/** The page in this file: its object number, which inserted, moved and deleted pages leave as it is. */
export function pageIdOf(index: number): string {
  const { doc, sourceGeneration } = documentStore.getState();
  return doc && !doc.isDisposed ? `${sourceGeneration}:${pageObject(doc, index)}` : '';
}
/** The page's index now; -1 when it is gone. */
export function indexOfPage(id: string): number {
  const { doc, sourceGeneration } = documentStore.getState();
  const [generation, object] = id.split(':').map(Number);
  return doc && !doc.isDisposed && generation === sourceGeneration ? pageIndexOf(doc, object!) : -1;
}

const boxOf = (r: { left: number; bottom: number; right: number; top: number }): Rect => ({
  x: r.left,
  y: r.bottom,
  width: r.right - r.left,
  height: r.top - r.bottom,
});

export interface AnnotatedPdfPage {
  page: AnnotatedPage<{ pageNumber: number }>;
  words: PageWords;
  canvas: HTMLCanvasElement;
  /** the canvas's width in points */
  width: number;
  /** `set` as the picture shows it */
  shown: Pick<AnnotationSet, 'marks' | 'pins'>;
  /** the PDF is still the one read, unchanged, and may be copied from */
  isCurrent(): boolean;
}

/** The page of `set` as an AI's tools read it, with the text typed so far; null when it is gone. */
export async function annotatedPdfPage(
  set: Pick<AnnotationSet, 'pageId' | 'marks' | 'pins'>,
): Promise<AnnotatedPdfPage | null> {
  const source = await captureCopySource();
  const bytes = source && (await currentDocumentBytes());
  const { doc, password } = documentStore.getState();
  const index = indexOfPage(set.pageId);
  if (!bytes || !doc || index < 0) return null;
  // changed while its bytes were made: they are not what the document shows now
  if (!source.isCurrent()) return annotatedPdfPage(set);
  const info = doc.pageInfo(index);
  const visible = visibleBox(doc, index);
  const picture = renderPage(doc, index, { scale: renderRatio(info.width, info.height, 1) });
  const at = (point: Point) => toDisplay(doc, index, point);
  const shown = {
    marks: set.marks.map((mark) => ({
      ...mark,
      box: boundsOf([
        at(mark.box),
        at({ x: mark.box.x + mark.box.width, y: mark.box.y + mark.box.height }),
      ]),
      ...(mark.points ? { points: mark.points.map(at) } : {}),
    })),
    pins: set.pins.map((pin) => ({ ...pin, ...at(pin) })),
  };
  // a field's value stays out: it may be a password
  const fields = readFields(doc, index).map((field): PlacedElement => ({
    box: boxOf(field.rect),
    ref: { id: field.index, type: 'field', name: field.name },
  }));
  const notes = listNotes(doc, [index]).map((note): PlacedElement => ({
    box: boxOf(note.rect),
    ref: { id: note.name, type: 'note', text: note.contents },
  }));
  const canvas = document.createElement('canvas');
  canvas.width = picture.width;
  canvas.height = picture.height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas here.');
  context.putImageData(new ImageData(picture.data, picture.width, picture.height), 0, 0);

  const objects = (await readPageObjects(bytes, password, [index])).map(
    (object): PlacedElement => ({
      box: boxOf(object.rect),
      ref: {
        id: object.index,
        type: object.kind,
        ...(object.kind === 'text' ? { text: object.text } : {}),
      },
    }),
  );
  const size = boxOf(visible);
  return {
    page: {
      id: { pageNumber: index + 1 },
      width: size.width,
      height: size.height,
      elements: [
        ...objects.filter((object) => object.ref.type === 'image'),
        ...objects.filter((object) => object.ref.type === 'text'),
        ...fields,
        ...notes,
      ],
    },
    words: {
      page: `${index + 1} (${Math.round(size.width)}×${Math.round(size.height)} pt)`,
      coordinates:
        "Coordinates are the page's points as the pdf_* tools give them, y up: a box's x and y are its left and bottom edge." +
        (info.rotation
          ? ` The page is shown turned by ${info.rotation * 90} degrees; the coordinates are not.`
          : '') +
        ' The id of a text or image is its index in pdf_objects_list, of a field its fieldIndex in pdf_fields_list, of a note its name in pdf_notes_list.',
    },
    canvas,
    width: info.width,
    shown,
    isCurrent: source.isCurrent,
  };
}
