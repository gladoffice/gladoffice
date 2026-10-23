<!-- SPDX-License-Identifier: MIT -->
<script lang="ts">
  // Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
  // Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
  import { t } from '@/web-svelte/reactive';
  import type { AnnotationBox } from '@/engine/text/model/AnnotationBox';
  import type { DisplayTransform } from '@/engine/text/model/DisplayTransform';
  import '@/app/editor/components/AnnotationOutline.css';

  interface AnnotationOutlineProps {
    annotation: AnnotationBox;
    pageHeight: number;
    transform: DisplayTransform;
    scale: number;
  }

  // FreeText/widget/stamp text is painted by FPDF_ANNOT but lives outside the
  // page-object tree the editor walks, so it is visible and not editable. Outline
  // it and say so rather than leaving the user to wonder why clicking does
  // nothing.
  let { annotation, pageHeight, transform, scale }: AnnotationOutlineProps = $props();
  const rect = $derived(annotation.rect);
  const kind = $derived(annotation.kind);

  // Raw-PDF AABB -> display-PDF space -> CSS px. All FOUR corners go through
  // the transform: on a /Rotate page two corners give the wrong box.
  const corners = $derived([
    transform.apply(rect.x, rect.y),
    transform.apply(rect.x + rect.width, rect.y),
    transform.apply(rect.x, rect.y + rect.height),
    transform.apply(rect.x + rect.width, rect.y + rect.height),
  ]);
  const minX = $derived(Math.min(...corners.map((c) => c.x)));
  const maxX = $derived(Math.max(...corners.map((c) => c.x)));
  const minY = $derived(Math.min(...corners.map((c) => c.y)));
  const maxY = $derived(Math.max(...corners.map((c) => c.y)));
  const left = $derived(minX * scale);
  const top = $derived((pageHeight - maxY) * scale);
  const width = $derived((maxX - minX) * scale);
  const height = $derived((maxY - minY) * scale);

  const label = $derived(
    kind === 'widget'
      ? t(
          'pdfTextEditor.annotations.widget',
          "Form field - not page text, so it can't be edited here",
        )
      : kind === 'freetext'
        ? t(
            'pdfTextEditor.annotations.freetext',
            "Annotation text - not page text, so it can't be edited here",
          )
        : t(
            'pdfTextEditor.annotations.stamp',
            "Stamp annotation - not page text, so it can't be edited here",
          ),
  );
</script>

<!-- Hoverable for the tooltip; text runs paint later and keep overlapping clicks. -->
{#if width > 1 && height > 1}
  <div
    class="pdf-editor-annotation-outline"
    data-testid={`pdf-editor-annot-${annotation.id}`}
    data-annot-kind={kind}
    title={label}
    aria-label={label}
    style:position="absolute"
    style:left={`${left}px`}
    style:top={`${top}px`}
    style:width={`${width}px`}
    style:height={`${height}px`}
    style:pointer-events="auto"
  ></div>
{/if}
