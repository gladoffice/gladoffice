// SPDX-License-Identifier: MIT
// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice.
import { NestedImageReplacement } from './NestedImageReplacement';
import type { Command } from '@/engine/text/commands/Command';
import type { EditorDocument } from '@/engine/text/model/EditorDocument';
import type { ImageObject } from '@/engine/text/model/ImageObject';
import type { Page } from '@/engine/text/model/Page';
import type { Affine, PageRect } from '@/engine/text/types';
import type { WrappedPdfiumModule } from '@embedpdf/pdfium';
import type { DecodedImage } from '@/engine/text/pdfiumBitmapUtils';
import { embedBitmapImageOnPage, embedJpegImageOnPage } from '@/engine/text/pdfiumBitmapUtils';
import { imageMatrixBounds } from '@/engine/text/model/affine';

/** Swap image pixels with atomic page-level or Form-preserving replacement. */
export class ReplaceImageCommand implements Command {
  readonly type = 'replace-image';
  private readonly pageIndex: number;
  private readonly imageId: string;
  private readonly image: DecodedImage;
  private readonly jpegBytes?: Uint8Array;
  private readonly replacementMatrix?: Affine;
  private prevObjPtr: number;
  private readonly requireSuccess: boolean;
  private prevMatrix: Affine | null;
  private prevBounds: PageRect | null;
  private prevIndex: number;
  private nextObjPtr: number;
  private nestedReplacement: NestedImageReplacement | null = null;
  /** The module that holds the detached object, and whether the replacement is shown. */
  private module: WrappedPdfiumModule | null = null;
  private applied = false;

  constructor(opts: {
    pageIndex: number;
    imageId: string;
    image: DecodedImage;
    jpegBytes?: Uint8Array;
    /** Cropping changes the image footprint as well as its pixels. */
    matrix?: Affine;
    /** Pixel tools reject failed commands before history can record a no-op. */
    requireSuccess?: boolean;
  }) {
    this.requireSuccess = opts.requireSuccess ?? false;
    this.pageIndex = opts.pageIndex;
    this.imageId = opts.imageId;
    this.image = opts.image;
    this.jpegBytes = opts.jpegBytes;
    this.replacementMatrix = opts.matrix ? { ...opts.matrix } : undefined;
    this.prevObjPtr = 0;
    this.prevMatrix = null;
    this.prevBounds = null;
    this.prevIndex = -1;
    this.nextObjPtr = 0;
  }

  apply(doc: EditorDocument): void {
    const page = doc.page(this.pageIndex);
    const img = page.findImage(this.imageId);
    if (!img || !img.pdfiumObjPtr) return this.failed();
    if (this.nestedReplacement) {
      this.nestedReplacement.apply();
      this.applied = true;
      return;
    }
    if (img.containerPtr) {
      const replacement = new NestedImageReplacement(
        doc,
        page,
        img,
        this.image,
        this.replacementMatrix ?? img.matrix,
      );
      try {
        replacement.apply();
      } catch (error) {
        replacement.disposePrepared();
        throw error;
      }
      this.nestedReplacement = replacement;
      this.applied = true;
      return;
    }
    const m = doc.module;
    if (this.prevMatrix === null || this.prevBounds === null) {
      this.prevObjPtr = img.pdfiumObjPtr;
      this.prevMatrix = { ...img.matrix };
      this.prevBounds = { ...img.bounds };
      this.prevIndex = objectIndex(m, page.pagePtr, this.prevObjPtr);
    }
    const matrix = this.replacementMatrix ?? this.prevMatrix;
    const box = this.prevBounds;
    // Redo: revert only detached the replacement, so re-attach that same
    // object rather than embedding the pixels a second time.
    if (this.nextObjPtr) {
      const removed = m.FPDFPage_RemoveObject(page.pagePtr, this.prevObjPtr);
      if (!removed) return this.failed();
      insertObjectAt(m, page.pagePtr, this.nextObjPtr, this.prevIndex);
      this.adopt(page, img, this.nextObjPtr);
      this.applied = true;
      return;
    }
    let objPtr = this.jpegBytes
      ? embedJpegImageOnPage(
          m,
          doc.docPtr,
          page.pagePtr,
          this.jpegBytes,
          box.x,
          box.y,
          box.width,
          box.height,
        )
      : 0;
    if (!objPtr) {
      objPtr = embedBitmapImageOnPage(
        m,
        doc.docPtr,
        page.pagePtr,
        this.image,
        box.x,
        box.y,
        box.width,
        box.height,
      );
    }
    // Embedding failed - leave the page exactly as it was.
    if (!objPtr) return this.failed();
    // The embed helpers write an axis-aligned (w,0,0,h,x,y) box, which flips
    // the image on a rotated page; the captured matrix is the truth here.
    if (
      !m.FPDFImageObj_SetMatrix(objPtr, matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f)
    ) {
      if (m.FPDFPage_RemoveObject(page.pagePtr, objPtr)) m.FPDFPageObj_Destroy(objPtr);
      return this.failed();
    }
    // Detach only: the old object carries the original pixels for undo, so
    // destroying it would leave this command's undo entry pointing at free memory.
    const removed = m.FPDFPage_RemoveObject(page.pagePtr, this.prevObjPtr);
    if (!removed) {
      if (m.FPDFPage_RemoveObject(page.pagePtr, objPtr)) m.FPDFPageObj_Destroy(objPtr);
      return this.failed();
    }
    // The embed appended, so without this the replacement jumps to the top.
    if (this.prevIndex >= 0) {
      m.FPDFPage_RemoveObject(page.pagePtr, objPtr);
      insertObjectAt(m, page.pagePtr, objPtr, this.prevIndex);
    }
    this.nextObjPtr = objPtr;
    this.module = m;
    this.adopt(page, img, objPtr);
    this.applied = true;
  }

  revert(doc: EditorDocument): void {
    if (this.nestedReplacement) {
      this.nestedReplacement.revert();
      this.applied = false;
      return;
    }
    if (!this.nextObjPtr || !this.prevObjPtr) return;
    const page = doc.page(this.pageIndex);
    const img = page.findImage(this.imageId);
    if (!img) return;
    const m = doc.module;
    // Detach only again: the replacement is what redo re-attaches.
    m.FPDFPage_RemoveObject(page.pagePtr, this.nextObjPtr);
    insertObjectAt(m, page.pagePtr, this.prevObjPtr, this.prevIndex);
    this.adopt(page, img, this.prevObjPtr, true);
    this.applied = false;
  }

  dispose(): void {
    if (this.nestedReplacement) {
      this.nestedReplacement.disposeDetached(this.applied);
      this.nestedReplacement = null;
      return;
    }
    if (!this.module || !this.nextObjPtr || !this.prevObjPtr) return;
    // the object off the page: the original once replaced, else the unused replacement
    this.module.FPDFPageObj_Destroy(this.applied ? this.prevObjPtr : this.nextObjPtr);
    this.module = null;
  }

  revertedExactly(): boolean {
    return !!this.nestedReplacement;
  }

  private failed(): void {
    if (this.requireSuccess) throw new Error('Image replacement failed');
  }

  private adopt(page: Page, img: ImageObject, objPtr: number, original = false): void {
    img.pdfiumObjPtr = objPtr;
    img.containerPtr = 0;
    const matrix = (!original && this.replacementMatrix) || this.prevMatrix;
    if (matrix) img.matrix = { ...matrix };
    if (!original && this.replacementMatrix) img.bounds = imageMatrixBounds(this.replacementMatrix);
    else if (this.prevBounds) img.bounds = { ...this.prevBounds };
    img.dirty = true;
    page.markDirty();
    page.markNeedsGenerate();
  }
}

function objectIndex(m: WrappedPdfiumModule, pagePtr: number, objPtr: number): number {
  const total = m.FPDFPage_CountObjects(pagePtr);
  for (let i = 0; i < total; i++) {
    if (m.FPDFPage_GetObject(pagePtr, i) === objPtr) return i;
  }
  return -1;
}

/** Re-attach a detached object at `index`, or append it when it had no index. */
function insertObjectAt(
  m: WrappedPdfiumModule,
  pagePtr: number,
  objPtr: number,
  index: number,
): void {
  if (index < 0 || !m.FPDFPage_InsertObjectAtIndex(pagePtr, objPtr, index))
    m.FPDFPage_InsertObject(pagePtr, objPtr);
}
