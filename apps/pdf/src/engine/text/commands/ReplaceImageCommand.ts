// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
// Modified by GladOffice: atomic affine and Form-preserving image replacement across undo.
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

interface ZOrderModule {
  FPDFPage_InsertObjectAtIndex?: (page: number, obj: number, index: number) => boolean;
}

interface MatrixModule {
  FPDFImageObj_SetMatrix?: (
    obj: number,
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ) => boolean;
  FPDFPageObj_SetMatrix?: (obj: number, matrix: number) => boolean;
  pdfium?: {
    setValue?: (ptr: number, value: number, type: string) => void;
    wasmExports?: {
      malloc?: (size: number) => number;
      free?: (ptr: number) => void;
    };
  };
}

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
    if (!setImageMatrix(m, objPtr, matrix)) {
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
    this.adopt(page, img, objPtr);
  }

  revert(doc: EditorDocument): void {
    if (this.nestedReplacement) {
      this.nestedReplacement.revert();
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

/** Re-attach a detached object at `index`, appending when that is unavailable. */
function insertObjectAt(
  m: WrappedPdfiumModule,
  pagePtr: number,
  objPtr: number,
  index: number,
): void {
  const insertAt = (m as unknown as ZOrderModule).FPDFPage_InsertObjectAtIndex;
  if (typeof insertAt === 'function' && index >= 0) {
    try {
      if (insertAt.call(m, pagePtr, objPtr, index)) return;
    } catch {
      /* fall through to append */
    }
  }
  m.FPDFPage_InsertObject(pagePtr, objPtr);
  // Older bindings lack indexed insertion. Move only the later objects back
  // above the appended image, preserving their own relative ordering.
  const last = m.FPDFPage_CountObjects(pagePtr) - 1;
  for (let i = index; index >= 0 && i < last; i++) {
    const above = m.FPDFPage_GetObject(pagePtr, index);
    if (!above || above === objPtr || !m.FPDFPage_RemoveObject(pagePtr, above)) break;
    m.FPDFPage_InsertObject(pagePtr, above);
  }
}

function setImageMatrix(m: WrappedPdfiumModule, objPtr: number, matrix: Affine): boolean {
  const mod = m as unknown as MatrixModule;
  const direct = mod.FPDFImageObj_SetMatrix;
  if (typeof direct === 'function') {
    try {
      const ok = direct.call(m, objPtr, matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f);
      if (ok) return true;
    } catch {
      /* fall through to the struct setter */
    }
  }
  return writeMatrixStruct(mod, objPtr, matrix);
}

/** FS_MATRIX fallback for builds without the scalar `FPDFImageObj_SetMatrix`. */
function writeMatrixStruct(mod: MatrixModule, objPtr: number, matrix: Affine): boolean {
  const setter = mod.FPDFPageObj_SetMatrix;
  const rt = mod.pdfium;
  if (!setter || !rt?.setValue || !rt.wasmExports?.malloc) return false;
  const ptr = rt.wasmExports.malloc(6 * 4);
  if (!ptr) return false;
  const values = [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f];
  try {
    values.forEach((v, i) => rt.setValue?.(ptr + i * 4, v, 'float'));
    return setter(objPtr, ptr);
  } catch {
    return false;
  } finally {
    rt.wasmExports.free?.(ptr);
  }
}
