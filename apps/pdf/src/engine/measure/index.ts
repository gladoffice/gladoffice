// SPDX-License-Identifier: Apache-2.0
/** Measurements use displayed PDF points, so page rotation never changes a length. */
import type { PdfDocument } from '../pdfium/document';
import { ANNOT, createAnnotation, withAnnot, type Point } from '../pdfium/annots';
import { displayToPageMatrix } from '../pdfium/coords';
import { createTextObjects, objectsBounds } from '../pdfium/objects';

export type MeasureKind = 'distance' | 'perimeter' | 'area';
export const UNITS = {
  mm: 25.4 / 72,
  cm: 2.54 / 72,
  m: 0.0254 / 72,
  in: 1 / 72,
  ft: 1 / 864,
} as const;
export type MeasureUnit = keyof typeof UNITS;
export interface Measurement {
  kind: MeasureKind;
  points: Point[];
  unit: MeasureUnit;
  ratio: number;
}
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
function cross(a: Point, b: Point, c: Point) {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}
function onSegment(a: Point, b: Point, c: Point) {
  return (
    Math.abs(cross(a, b, c)) < 1e-8 &&
    c.x >= Math.min(a.x, b.x) - 1e-8 &&
    c.x <= Math.max(a.x, b.x) + 1e-8 &&
    c.y >= Math.min(a.y, b.y) - 1e-8 &&
    c.y <= Math.max(a.y, b.y) + 1e-8
  );
}
function intersects(a: Point, b: Point, c: Point, d: Point) {
  return (
    (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
    onSegment(a, b, c) ||
    onSegment(a, b, d) ||
    onSegment(c, d, a) ||
    onSegment(c, d, b)
  );
}
export function measurementValue({ kind, points, unit, ratio }: Measurement): number {
  if (
    !['distance', 'perimeter', 'area'].includes(kind) ||
    !(unit in UNITS) ||
    !Number.isFinite(ratio) ||
    ratio <= 0 ||
    ratio > 1e9
  )
    throw new Error('Invalid measurement scale');
  if (
    points.length < (kind === 'distance' ? 2 : 3) ||
    points.length > 1000 ||
    (kind === 'distance' && points.length !== 2) ||
    points.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
  )
    throw new Error('Choose the required measurement points');
  const n = points.length,
    factor = UNITS[unit] * ratio;
  if (kind === 'distance') {
    const length = distance(points[0]!, points[1]!);
    if (length < 1e-6) throw new Error('Choose two distinct points');
    return length * factor;
  }
  for (let i = 0; i < n; i++) {
    if (distance(points[i]!, points[(i + 1) % n]!) < 1e-6)
      throw new Error('Repeated polygon point');
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (intersects(points[i]!, points[(i + 1) % n]!, points[j]!, points[(j + 1) % n]!))
        throw new Error('The polygon must not cross itself');
    }
  }
  const area =
    Math.abs(
      points.reduce((sum, p, i) => {
        const q = points[(i + 1) % n]!;
        return sum + p.x * q.y - q.x * p.y;
      }, 0),
    ) / 2;
  if (area < 1e-8) throw new Error('The polygon has no area');
  return kind === 'area'
    ? area * factor * factor
    : points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % n]!), 0) * factor;
}
export function calibratedRatio(points: Point[], knownLength: number, unit: MeasureUnit): number {
  if (points.length !== 2 || !Number.isFinite(knownLength) || knownLength <= 0)
    throw new Error('Choose two calibration points and a positive known length');
  const ratio = knownLength / measurementValue({ kind: 'distance', points, unit, ratio: 1 });
  if (!Number.isFinite(ratio) || ratio > 1e9) throw new Error('Invalid calibration scale');
  return ratio;
}
export function measurementLabel(measurement: Measurement): string {
  const value = measurementValue(measurement);
  return `${Number(value.toPrecision(6))} ${measurement.unit}${measurement.kind === 'area' ? '²' : ''}`;
}
/** Standard line/polygon and a visible label. The comment retains the calibration. */
export function addMeasurement(doc: PdfDocument, page: number, measurement: Measurement): void {
  const label = measurementLabel(measurement),
    info = doc.pageInfo(page);
  if (measurement.points.some((p) => p.x < 0 || p.y < 0 || p.x > info.width || p.y > info.height))
    throw new Error('Measurement lies outside the page');
  const [a, b, c, d, e, f] = displayToPageMatrix(doc, page);
  const points = measurement.points.map((p) => ({
    x: a * p.x + c * (info.height - p.y) + e,
    y: b * p.x + d * (info.height - p.y) + f,
  }));
  const base = {
    contents: `${label}\nScale 1:${Number(measurement.ratio.toPrecision(9))}`,
    subject: `Measurement: ${measurement.kind}`,
    color: { r: 37, g: 99, b: 235 },
    strokeWidth: 1.25,
  };
  if (measurement.kind === 'distance')
    createAnnotation(doc, page, {
      ...base,
      subtype: ANNOT.LINE,
      start: points[0]!,
      end: points[1]!,
      endings: [6, 6],
    });
  else createAnnotation(doc, page, { ...base, subtype: ANNOT.POLYGON, vertices: points });
  // A separate stamp label has an explicit appearance so it stays horizontal in
  // displayed coordinates, including quarter-turn pages.
  const x = Math.max(0, Math.min(info.width - 150, measurement.points[0]!.x)),
    y = Math.max(0, Math.min(info.height - 20, measurement.points[0]!.y - 22));
  const objects = createTextObjects(
    doc,
    label,
    { font: 'Helvetica', size: Math.min(10, info.width / 20), color: { ...base.color, a: 255 } },
    { x, y: info.height - y - 12, anchor: 'left' },
  );
  for (const obj of objects) doc.m.FPDFPageObj_Transform(obj, a, b, c, d, e, f);
  const index = createAnnotation(doc, page, {
    ...base,
    subtype: ANNOT.STAMP,
    rect: objectsBounds(doc, objects),
  });
  withAnnot(doc, page, index, (annot) => {
    for (const obj of objects)
      if (!doc.m.FPDFAnnot_AppendObject(annot, obj)) {
        doc.m.FPDFPageObj_Destroy(obj);
        throw new Error('Cannot create measurement label');
      }
  });
}
