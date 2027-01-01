// SPDX-License-Identifier: Apache-2.0
/** Header & footer, page numbers, watermarks and backgrounds. */
import { regionLocale, writtenDate } from '@gladoffice/platform/region';
import { PdfError } from '../errors';
import { createBlankDocument } from './create';
import { PdfDocument } from './document';
import { placeMarks, type DecorationIdentity, type MarkTarget } from './decoration-groups';
import { DisplayTransform } from '../text/model/DisplayTransform';
import {
  createImageObject,
  createRectObject,
  createTextObjects,
  ensureFallbackFontBytes,
  generateContent,
  insertObject,
  isLatin1,
  objectsBounds,
  objectsFitPage,
  type Bounds,
  type ImageSource,
  type RGBA,
  type TextStyle,
} from './objects';

interface Macros {
  page: number;
  total: number;
  file?: string;
  date?: Date;
  /** writes the date and time; the Region setting when absent */
  region?: string;
}

/** Expand {page} {total} {date} {file} {year} {time}. */
export function expandMacros(template: string, mac: Macros): string {
  const d = mac.date ?? new Date();
  const locale = regionLocale(mac.region);
  return template
    .replace(/\{page\}/gi, String(mac.page))
    .replace(/\{total\}/gi, String(mac.total))
    .replace(/\{file\}/gi, () => mac.file ?? '')
    .replace(/\{date\}/gi, writtenDate(d, {}, locale))
    .replace(/\{time\}/gi, writtenDate(d, { timeStyle: 'medium' }, locale))
    .replace(/\{year\}/gi, String(d.getFullYear()));
}

async function prepareFonts(texts: string[]): Promise<void> {
  if (texts.some((t) => t && !isLatin1(t))) await ensureFallbackFontBytes(texts.join(' '));
}

const identity = (kind: DecorationIdentity['kind'], to: MarkTarget): DecorationIdentity => ({
  id: to.groupId ?? crypto.randomUUID(),
  kind,
});

/** Place objects laid out in visible-page points into PDF user space. */
function toPageSpace(doc: PdfDocument, display: DisplayTransform, objects: number[]): void {
  if (display.isIdentity) return;
  const origin = display.invert(0, 0);
  const x = display.invertVector(1, 0);
  const y = display.invertVector(0, 1);
  for (const obj of objects)
    doc.m.FPDFPageObj_Transform(obj, x.x, x.y, y.x, y.y, origin.x, origin.y);
}

export interface HeaderFooterSpec {
  header: { left?: string; center?: string; right?: string };
  footer: { left?: string; center?: string; right?: string };
  /** Distance from the page edges in points. */
  margin: number;
  style: TextStyle;
  pages: number[];
  /** Number shown on the first selected page (default 1). */
  startNumber?: number;
  file?: string;
  date?: Date;
  region?: string;
}

export async function addHeaderFooter(
  doc: PdfDocument,
  spec: HeaderFooterSpec,
  checkNumberBounds = false,
  to: MarkTarget = {},
): Promise<void> {
  const ink = to.sheet?.doc ?? doc;
  const group = identity('header-footer', to);
  const all = [...Object.values(spec.header), ...Object.values(spec.footer)].filter(
    (s): s is string => !!s,
  );
  const total = doc.pageCount;
  const { file, region, date = new Date() } = spec;
  // as written: a region's time may hold letters the template has not
  await prepareFonts(all.map((text) => expandMacros(text, { page: 1, total, file, date, region })));
  spec.pages.forEach((pageIndex, k) => {
    if (to.takes?.(pageIndex) === false) return;
    const info = doc.pageInfo(pageIndex);
    const display = DisplayTransform.fromPage(doc.m, doc.page(pageIndex), info.width, info.height);
    const mac: Macros = {
      page: (spec.startNumber ?? 1) + k,
      total,
      file,
      date,
      region,
    };
    const slots: [string | undefined, 'left' | 'center' | 'right', number, number][] = [
      [spec.header.left, 'left', spec.margin, info.height - spec.margin - spec.style.size],
      [spec.header.center, 'center', info.width / 2, info.height - spec.margin - spec.style.size],
      [
        spec.header.right,
        'right',
        info.width - spec.margin,
        info.height - spec.margin - spec.style.size,
      ],
      [spec.footer.left, 'left', spec.margin, spec.margin],
      [spec.footer.center, 'center', info.width / 2, spec.margin],
      [spec.footer.right, 'right', info.width - spec.margin, spec.margin],
    ];
    const placed: number[] = [];
    for (const [template, anchor, x, y] of slots) {
      if (!template) continue;
      const objects = createTextObjects(ink, expandMacros(template, mac), spec.style, {
        x,
        y,
        anchor,
      });
      if (checkNumberBounds && !objectsFitPage(doc, objects, info)) {
        for (const obj of objects) doc.m.FPDFPageObj_Destroy(obj);
        doc.releasePage(pageIndex);
        throw new Error(
          `The number does not fit on page ${pageIndex + 1}. Adjust the margin or font size.`,
        );
      }
      toPageSpace(doc, display, objects);
      placed.push(...objects);
    }
    placeMarks(doc, pageIndex, placed, to, group);
  });
  doc.invalidatePageInfo();
}

export type PageNumberPosition =
  'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';

export interface PageNumberSpec {
  position: PageNumberPosition;
  /** e.g. "{page}", "Page {page} of {total}", "{page} / {total}" */
  format: string;
  start: number;
  margin: number;
  style: TextStyle;
  pages: number[];
  region?: string;
}

export function addPageNumbers(
  doc: PdfDocument,
  spec: PageNumberSpec,
  to?: MarkTarget,
): Promise<void> {
  const [v, h] = spec.position.split('-') as ['top' | 'bottom', 'left' | 'center' | 'right'];
  const slot = { [h]: spec.format };
  return addHeaderFooter(
    doc,
    {
      header: v === 'top' ? slot : {},
      footer: v === 'bottom' ? slot : {},
      margin: spec.margin,
      style: spec.style,
      pages: spec.pages,
      startNumber: spec.start,
      region: spec.region,
    },
    true,
    to,
  );
}

/** `top` and `bottom` stand at 85 % and 15 % of the height; a corner or side stands at the margin. */
type WatermarkPosition =
  'center' | 'tile' | 'top' | 'bottom' | PageNumberPosition | 'middle-left' | 'middle-right';

export interface WatermarkSpec {
  kind: 'text' | 'image';
  text?: string;
  image?: ImageSource;
  style?: TextStyle;
  /** 0..1 */
  opacity: number;
  /** Degrees counter-clockwise. */
  rotation: number;
  /** Image width as a fraction of the page width (image watermarks). */
  scale?: number;
  position: WatermarkPosition;
  pages: number[];
  /** Insert beneath the existing content instead of on top. */
  behind?: boolean;
}

/**
 * A picture as a form that all marks draw: PDFium keeps the pixels of every image object, and
 * tiles on many pages would fill its memory. The picture stands a point inside the form, whose
 * edge would cut a turned one.
 */
async function pictureForm(doc: PdfDocument, image: ImageSource, opacity: number) {
  const unit = 100 / Math.max(image.width, image.height, 1);
  const [width, height] = [image.width * unit, image.height * unit];
  const own = await PdfDocument.open(
    await createBlankDocument(1, { width: width + 2, height: height + 2 }),
  );
  try {
    insertObject(own, 0, createImageObject(own, 0, image, 1, 1, width, height, 0, opacity));
    generateContent(own, 0);
    own.releasePage(0);
    const form = doc.m.FPDF_NewXObjectFromPage(doc.handle, own.handle, 0);
    if (!form) throw new PdfError('INTERNAL', 'Cannot store the watermark picture');
    return { form, width, height };
  } finally {
    own.dispose();
  }
}

export async function addWatermark(
  doc: PdfDocument,
  spec: WatermarkSpec,
  to: MarkTarget = {},
): Promise<void> {
  const ink = to.sheet?.doc ?? doc;
  const picture =
    spec.kind === 'image' && spec.image && (await pictureForm(ink, spec.image, spec.opacity));
  try {
    await drawWatermark(doc, spec, picture || undefined, to);
  } finally {
    if (picture) doc.m.FPDF_CloseXObject(picture.form);
  }
}

async function drawWatermark(
  doc: PdfDocument,
  spec: WatermarkSpec,
  picture: Awaited<ReturnType<typeof pictureForm>> | undefined,
  to: MarkTarget,
): Promise<void> {
  const ink = to.sheet?.doc ?? doc;
  const group = identity('watermark', to);
  if (spec.kind === 'text') {
    const text = spec.text ?? '';
    if (/\p{Cc}/u.test(text)) throw new Error('Remove control characters from the watermark text.');
    await prepareFonts([text]);
  }
  for (const pageIndex of spec.pages) {
    if (to.takes?.(pageIndex) === false) continue;
    const info = doc.pageInfo(pageIndex);
    const display = DisplayTransform.fromPage(doc.m, doc.page(pageIndex), info.width, info.height);
    if (to.sheet?.repeats(pageIndex, [info.width, info.height, display])) {
      doc.releasePage(pageIndex);
      continue;
    }
    const objs: number[] = [];
    const page: Bounds = { left: 0, bottom: 0, right: info.width, top: info.height };
    /** the mark about (x, y), made smaller where it would leave `area` */
    const place = (x: number, y: number, area = page) => {
      let objects: number[] = [];
      if (spec.kind === 'text') {
        objects = createTextObjects(
          ink,
          spec.text ?? '',
          spec.style ?? { font: 'Helvetica', size: 48, color: { r: 128, g: 128, b: 128, a: 255 } },
          {
            x,
            y,
            anchor: 'center',
            vertical: 'middle',
            rotation: spec.rotation,
            opacity: spec.opacity,
          },
        );
      } else if (picture) {
        const mark = doc.m.FPDF_NewFormObjectFromXObject(picture.form);
        if (!mark) throw new PdfError('INTERNAL', 'Cannot place the watermark picture');
        const size = (info.width * (spec.scale ?? 0.5)) / picture.width;
        const turn = (spec.rotation * Math.PI) / 180;
        const [cos, sin] = [Math.cos(turn) * size, Math.sin(turn) * size];
        const [cx, cy] = [picture.width / 2 + 1, picture.height / 2 + 1];
        doc.m.FPDFPageObj_Transform(
          mark,
          cos,
          sin,
          -sin,
          cos,
          x - cx * cos + cy * sin,
          y - cx * sin - cy * cos,
        );
        objects = [mark];
      }
      if (!objects.length) return;
      objs.push(...objects);
      const box = objectsBounds(doc, objects);
      const scale = Math.min(
        1,
        (x - area.left) / Math.max(x - box.left, 1),
        (area.right - x) / Math.max(box.right - x, 1),
        (y - area.bottom) / Math.max(y - box.bottom, 1),
        (area.top - y) / Math.max(box.top - y, 1),
      );
      /** how far to the area's edge from the mark's own, once it is scaled about its middle */
      const gap = (edge: 'left' | 'right' | 'bottom' | 'top', middle: number) =>
        area[edge] - middle - (box[edge] - middle) * scale;
      const [v, h] = spec.position.split('-');
      const dx = h === 'left' || h === 'right' ? gap(h, x) : 0;
      const dy = h && (v === 'top' || v === 'bottom') ? gap(v, y) : 0;
      if (scale < 1 || dx || dy)
        for (const obj of objects)
          doc.m.FPDFPageObj_Transform(
            obj,
            scale,
            0,
            0,
            scale,
            x * (1 - scale) + dx,
            y * (1 - scale) + dy,
          );
    };
    if (spec.position === 'tile') {
      const stepX = info.width / 3;
      const stepY = info.height / 4;
      for (let y = stepY / 2; y < info.height; y += stepY) {
        for (let x = stepX / 2; x < info.width; x += stepX)
          // inside its own cell, so all are of one size and none covers another
          place(x, y, {
            left: x - stepX / 2,
            right: x + stepX / 2,
            bottom: y - stepY / 2,
            top: y + stepY / 2,
          });
      }
    } else if (spec.position.includes('-')) {
      const margin = Math.min(info.width, info.height) * 0.03;
      place(info.width / 2, info.height / 2, {
        left: margin,
        right: info.width - margin,
        bottom: margin,
        top: info.height - margin,
      });
    } else {
      const y =
        spec.position === 'top'
          ? info.height * 0.85
          : spec.position === 'bottom'
            ? info.height * 0.15
            : info.height / 2;
      place(info.width / 2, y);
    }
    toPageSpace(doc, display, objs);
    placeMarks(doc, pageIndex, objs, to, group, spec.behind);
  }
  doc.invalidatePageInfo();
}

export interface BackgroundSpec {
  color?: RGBA;
  image?: ImageSource;
  /** 0..1 */
  opacity: number;
  pages: number[];
  /** 'fill' stretches the image to the page, 'fit' keeps its aspect ratio. */
  imageFit?: 'fill' | 'fit';
}

/** A colour and/or image inserted beneath everything else on the page. */
export function addBackground(doc: PdfDocument, spec: BackgroundSpec, to: MarkTarget = {}): void {
  const ink = to.sheet?.doc ?? doc;
  for (const pageIndex of spec.pages) {
    const info = doc.pageInfo(pageIndex);
    const display = DisplayTransform.fromPage(doc.m, doc.page(pageIndex), info.width, info.height);
    if (to.sheet?.repeats(pageIndex, [info.width, info.height, display])) {
      doc.releasePage(pageIndex);
      continue;
    }
    const objects: number[] = [];
    if (spec.color)
      objects.push(
        createRectObject(ink, 0, 0, info.width, info.height, {
          fill: spec.color,
          opacity: spec.opacity,
        }),
      );
    if (spec.image) {
      let w = info.width;
      let h = info.height;
      let x = 0;
      let y = 0;
      if (spec.imageFit !== 'fill') {
        const s = Math.min(info.width / spec.image.width, info.height / spec.image.height);
        w = spec.image.width * s;
        h = spec.image.height * s;
        x = (info.width - w) / 2;
        y = (info.height - h) / 2;
      }
      const on = to.sheet?.at ?? pageIndex;
      objects.push(createImageObject(ink, on, spec.image, x, y, w, h, 0, spec.opacity));
    }
    toPageSpace(doc, display, objects);
    placeMarks(doc, pageIndex, objects, to, undefined, true);
  }
  doc.invalidatePageInfo();
}
