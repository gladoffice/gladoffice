// Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
// Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
import { useRef, useState } from 'react';
import React from 'react';
import { Rnd } from 'react-rnd';
import type { ImageObjectSnapshot, PageRect } from '@/engine/text/types';
import type { DisplayTransform } from '@/engine/text/model/DisplayTransform';

interface ImageHandleProps {
  image: ImageObjectSnapshot;
  pageHeight: number;
  /** Raw-PDF -> display (CropBox/rotation) transform. */
  transform: DisplayTransform;
  scale: number;
  selected: boolean;
  onSelect: () => void;
  onTransformCommit: (next: PageRect) => void;
}

/** Draggable + resizable affordance for an image object. */
export function ImageHandle({
  image,
  pageHeight,
  transform,
  scale,
  selected,
  onSelect,
  onTransformCommit,
}: ImageHandleProps) {
  const [dragging, setDragging] = useState(false);
  const [hovered, setHovered] = useState(false);
  const resizeDelta = useRef<{ width: number; height: number } | null>(null);

  // Map the image's raw-PDF AABB into display-PDF space (4 corners through the
  // transform, then min/max), then to CSS px.
  const b = image.bounds;
  const dispCorners = [
    transform.apply(b.x, b.y),
    transform.apply(b.x + b.width, b.y),
    transform.apply(b.x, b.y + b.height),
    transform.apply(b.x + b.width, b.y + b.height),
  ];
  const dispMinX = Math.min(...dispCorners.map((c) => c.x));
  const dispMaxX = Math.max(...dispCorners.map((c) => c.x));
  const dispMinY = Math.min(...dispCorners.map((c) => c.y));
  const dispMaxY = Math.max(...dispCorners.map((c) => c.y));
  const left = dispMinX * scale;
  const top = (pageHeight - dispMaxY) * scale;
  const imageWidth = (dispMaxX - dispMinX) * scale;
  const imageHeight = (dispMaxY - dispMinY) * scale;
  // Keep small images selectable without treating the padded hit area as content.
  const width = Math.max(8, imageWidth);
  const height = Math.max(8, imageHeight);

  function cssToPdfBounds(
    leftCss: number,
    topCss: number,
    widthCss: number,
    heightCss: number,
  ): PageRect {
    // CSS rect -> display-PDF AABB (y-up), then invert each corner back to raw
    // PDF space and re-AABB.
    const dLeft = leftCss / scale;
    const dRight = (leftCss + widthCss) / scale;
    const dTop = pageHeight - topCss / scale;
    const dBottom = pageHeight - (topCss + heightCss) / scale;
    const raw = [
      transform.invert(dLeft, dBottom),
      transform.invert(dRight, dBottom),
      transform.invert(dLeft, dTop),
      transform.invert(dRight, dTop),
    ];
    const minX = Math.min(...raw.map((c) => c.x));
    const maxX = Math.max(...raw.map((c) => c.x));
    const minY = Math.min(...raw.map((c) => c.y));
    const maxY = Math.max(...raw.map((c) => c.y));
    // Derive x/y from the CLAMPED extent (anchored at the far corner) so the
    // identity case reduces byte-exactly to the prior `y = top - clampedHeight`.
    const w = Math.max(1, maxX - minX);
    const h = Math.max(1, maxY - minY);
    return { x: maxX - w, y: maxY - h, width: w, height: h };
  }

  // Locked images are inert: no select, drag, or resize.
  const locked = image.locked === true;

  return (
    <Rnd
      size={{ width, height }}
      minWidth={8}
      minHeight={8}
      position={{ x: left, y: top }}
      disableDragging={locked}
      enableResizing={
        !locked && (selected || hovered)
          ? {
              bottomRight: true,
              bottomLeft: true,
              topRight: true,
              topLeft: true,
            }
          : false
      }
      bounds="parent"
      onDragStart={() => {
        setDragging(true);
        onSelect();
      }}
      onResizeStart={() => {
        resizeDelta.current = null;
        if (locked) return false;
        onSelect();
      }}
      onResize={(_e, _dir, _ref, delta) => {
        resizeDelta.current = delta;
      }}
      onDragStop={(_, data) => {
        setDragging(false);
        if (locked) return;
        const delta = transform.invertVector((data.x - left) / scale, -(data.y - top) / scale);
        const next = { ...b, x: b.x + delta.x, y: b.y + delta.y };
        const moved =
          Math.abs(next.x - image.bounds.x) > 0.01 || Math.abs(next.y - image.bounds.y) > 0.01;
        if (!moved) return;
        onTransformCommit(next);
      }}
      onResizeStop={(_e, _dir, _ref, _delta, position) => {
        // Rnd can retain its last resize delta across a subsequent no-move press.
        // Only a resize callback from this gesture supplies a document change.
        const delta = resizeDelta.current;
        resizeDelta.current = null;
        if (locked || !delta || (delta.width === 0 && delta.height === 0)) return;
        const next = cssToPdfBounds(
          position.x,
          position.y,
          imageWidth + delta.width,
          imageHeight + delta.height,
        );
        const changed =
          Math.abs(next.x - image.bounds.x) > 0.01 ||
          Math.abs(next.y - image.bounds.y) > 0.01 ||
          Math.abs(next.width - image.bounds.width) > 0.01 ||
          Math.abs(next.height - image.bounds.height) > 0.01;
        if (!changed) return;
        onTransformCommit(next);
      }}
      style={{
        outline: selected
          ? '1px solid #2c7be5'
          : hovered || dragging
            ? '1px dashed rgba(0,0,0,0.45)'
            : 'none',
        background: selected || dragging ? 'rgba(44,123,229,0.08)' : 'transparent',
        cursor: locked ? 'default' : 'move',
        // No explicit zIndex - text overlays paint on top via DOM order.
        pointerEvents: 'auto',
      }}
      onPointerDown={(e: React.PointerEvent) => {
        // Locked images are inert - the press belongs to the stage.
        if (locked) return;
        // Ctrl/Cmd+Shift+drag is the marquee gesture - let it reach the stage.
        if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;
        // The resize handles are children of this root and sit ~10px outside
        // it, so without this their pointerdown reaches the stage's
        // "empty space clears" handler and deselects mid-resize.
        e.stopPropagation();
        onSelect();
      }}
      onClick={(e: React.MouseEvent) => {
        e.stopPropagation();
        if (locked) return;
        onSelect();
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      data-testid={`pdf-editor-image-${image.id}`}
      data-locked={locked ? 'true' : undefined}
    />
  );
}
