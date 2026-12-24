<!-- SPDX-License-Identifier: MIT -->
<script lang="ts">
  // Portions Copyright (c) Stirling PDF contributors. Licensed under the MIT License.
  // Derived from frontend/editor/src/core/tools/pdfTextEditor of https://github.com/Stirling-Tools/stirling-pdf (commit 21b53c2).
  // Modified by GladOffice.
  import { untrack } from 'svelte';
  import { lang, t, watch } from '@/web-svelte/reactive';
  import type { TextRunSnapshot, WidthMode } from '@/engine/text/types';
  import { toCssHex } from '@/engine/text/model/Color';
  import type { DisplayTransform } from '@/engine/text/model/DisplayTransform';
  import {
    resolveLang,
    getSpellcheckPreference,
    subscribeSpellcheck,
  } from '@/engine/text/util/spellcheck';
  import { embeddedFaceFamily, onEmbeddedFaceLoaded } from '@/engine/text/util/embeddedFace';
  import { nearestStandardFont } from '@/engine/text/util/fontFamily';
  import { fitTextToWidth, NO_FIT } from '@/engine/text/util/fitText';
  import { sampleRunBackground, toOpaqueCss } from '@/engine/text/util/canvasBackground';
  import { buildExactLines } from '@/engine/text/util/exactLayout';
  import { stackLineBoxes } from '@/engine/text/util/lineLayout';
  import {
    caretToEnd,
    isLinePainted,
    normalizeContainerCaret,
    type PaintLine,
    paintLines,
    paintPlainText,
    plainCaretOffset,
    readOverlayText,
    refitEditedTokens,
    refitTokens,
    restoreCaretOffset,
  } from '@/engine/text/util/overlayPainter';
  import {
    cssFontShorthand,
    measureFontMetrics,
    measureLongestTokenWidth,
    measureMaxLineWidth,
    resetTextMetricsCache,
  } from '@/engine/text/util/textMetrics';
  import { isComposing } from '@gladoffice/ui/composing';
  import { commitComposition, setComposed } from '@/app/editor/editorSession';
  import { uiStore } from '@/app/stores/uiStore';
  import '@/app/editor/components/TextRunOverlay.css';

  const RENDER_MODE_INVISIBLE = 3;

  const SETTLE_MS = 400;

  const STALL_MS = 250;

  // Idle time before a wrap-mode run re-wraps. This has to be longer than the gap
  // between keystrokes: a reflow physically moves the glyph objects, so one that
  // lands mid-burst drags the text - and the caret - out from under the user.
  // Measured at 180ms it fired 10 times across 70 typed characters and produced
  // 13 backward caret jumps. It only needs to beat the user clicking away.
  const LIVE_WRAP_MS = 700;

  // Un-measured keystrokes a run absorbs before the overlay takes over the
  // glyphs. One or two are re-rendered fast enough to leave the page's own ink
  // alone; a burst is not.
  const GUESSED_EDITS_BEFORE_MASK = 2;

  // Map a font id like "base14:Helvetica-Bold" or "pdf:1234:Arial" to a CSS
  // font-family stack that visually approximates the PDFium-rendered glyphs.
  function cssFontFamilyFor(fontId: string): string {
    const idx = fontId.lastIndexOf(':');
    const family = idx >= 0 ? fontId.slice(idx + 1) : fontId;
    // The document's own face, when PDFium gave us bytes a FontFace accepts.
    // An unresolved name costs nothing: the browser moves on to the next entry.
    const pointer = /^pdf:(\d+):/.exec(fontId);
    const own = pointer ? `"${embeddedFaceFamily(Number(pointer[1]))}", ` : '';
    // An edit that outgrew a subset now re-emits in the user's INSTALLED face
    // (`device:Calibri`), so the page really is Calibri. Naming it first keeps
    // the overlay measuring and drawing what the page renders; without it
    // nearestStandardFont collapses it to Helvetica and every advance the
    // overlay predicts is a different font's.
    if (fontId.startsWith('device:')) {
      return `"${family}", ${own}"Liberation Sans", "Helvetica Neue", Helvetica, Arial, sans-serif`;
    }
    const standard = nearestStandardFont(family);
    if (standard.startsWith('Times')) {
      return `${own}"Liberation Serif", "Times New Roman", Times, serif`;
    }
    if (standard.startsWith('Courier')) {
      return `${own}"Liberation Mono", "Courier New", Courier, monospace`;
    }
    return `${own}"Liberation Sans", "Helvetica Neue", Helvetica, Arial, sans-serif`;
  }

  // Read the page bitmap under a run and return an opaque CSS colour for the
  // editing mask. Null when the canvas is unreadable, so callers keep a default.
  function readMaskColor(el: HTMLDivElement): string | null {
    const page = el.closest('[data-page]');
    const canvas = page?.querySelector('canvas') as HTMLCanvasElement | null;
    if (!canvas) return null;
    const cb = canvas.getBoundingClientRect();
    if (cb.width < 1 || cb.height < 1) return null;
    const rb = el.getBoundingClientRect();
    // CSS px -> canvas px: the bitmap is rendered at its own device scale.
    const sx = canvas.width / cb.width;
    const sy = canvas.height / cb.height;
    const rgb = sampleRunBackground(canvas, {
      x: (rb.left - cb.left) * sx,
      y: (rb.top - cb.top) * sy,
      width: rb.width * sx,
      height: rb.height * sy,
    });
    return rgb ? toOpaqueCss(rgb) : null;
  }

  /** Pick an editing-mask color that always contrasts with the text fill. */
  function contrastingMaskFor(fill: { r: number; g: number; b: number; a: number }): string {
    // ITU-R BT.601 luma; 0 = black, 255 = white.
    const luma = (fill.r * 299 + fill.g * 587 + fill.b * 114) / 1000;
    return luma > 160 ? 'rgba(30, 30, 30, 0.85)' : 'rgba(255, 255, 255, 0.9)';
  }

  interface ExactLayout {
    lines: PaintLine[];
    leftPx: number;
    topPx: number;
    widthPx: number;
    heightPx: number;
    signature: string;
  }

  function computeExactLayout(args: {
    run: TextRunSnapshot;
    transform: DisplayTransform;
    pageHeight: number;
    scale: number;
    font: string;
    fontSizePx: number;
    lineHeightPx: number;
    ascent: number;
    descent: number;
  }): ExactLayout | null {
    const { run, transform, pageHeight, scale } = args;
    if (!run.charStartsX || !run.charEndsX) return null;
    const exact = buildExactLines(run.text, {
      starts: run.charStartsX,
      ends: run.charEndsX,
    });
    if (!exact || exact.length === 0) return null;

    // Slot lefts are indexed by line, so an edit that added or removed a line
    // makes every entry below it describe a different line - the same length
    // guard the baselines already get.
    const slotLefts =
      run.paragraphLineLefts?.length === exact.length ? run.paragraphLineLefts : undefined;
    const lineLefts = exact.map((line, i) => {
      const fromSlot = slotLefts?.[i];
      if (fromSlot !== undefined && Number.isFinite(fromSlot)) return fromSlot;
      if (Number.isFinite(line.left)) return line.left;
      return i === 0 ? run.matrix.e : run.bounds.x;
    });

    const baselines = baselinesFor(run, exact.length);
    if (!baselines) return null;

    const anchors = baselines.map((y, i) => transform.apply(lineLefts[i], y));
    const leftsPx = anchors.map((a) => a.x * scale);
    const baselineTopsPx = anchors.map((a) => (pageHeight - a.y) * scale);

    const halfLeading = Math.max(0, (args.lineHeightPx - (args.ascent + args.descent)) / 2);
    const stack = stackLineBoxes(baselineTopsPx, args.lineHeightPx, halfLeading + args.ascent);
    if (!stack) return null;

    const leftPx = Math.min(...leftsPx);
    if (!Number.isFinite(leftPx) || !Number.isFinite(stack.topPx)) return null;

    const lines: PaintLine[] = exact.map((line, i) => ({
      tokens: line.tokens.map((t) => ({
        text: t.text,
        advancePx: t.width * scale,
      })),
      heightPx: args.lineHeightPx,
      marginTopPx: stack.marginTopsPx[i],
      marginLeftPx: leftsPx[i] - leftPx,
    }));

    const widthPx = Math.max(
      run.bounds.width * scale,
      ...lines.map((l) => l.marginLeftPx + l.tokens.reduce((sum, t) => sum + t.advancePx, 0)),
    );
    const heightPx = lines.reduce((sum, l) => sum + l.marginTopPx + l.heightPx, 0) + args.descent;
    if (!Number.isFinite(widthPx) || !Number.isFinite(heightPx)) return null;
    const signature = [
      args.font,
      leftPx.toFixed(2),
      stack.topPx.toFixed(2),
      ...lines.map((l) =>
        [
          l.marginTopPx.toFixed(2),
          l.marginLeftPx.toFixed(2),
          l.tokens.length,
          l.tokens.reduce((sum, t) => sum + t.advancePx, 0).toFixed(2),
        ].join(','),
      ),
    ].join('|');
    return { lines, leftPx, topPx: stack.topPx, widthPx, heightPx, signature };
  }

  // PDF advance per em for every character the run already carries. Scale-free,
  // so it stays valid as the user zooms.
  function charAdvancesEm(run: TextRunSnapshot): Map<string, number> | null {
    const starts = run.charStartsX;
    const ends = run.charEndsX;
    if (!starts || !ends || starts.length !== run.text.length) return null;
    if (!(run.fontSize > 0)) return null;
    const map = new Map<string, number>();
    for (let i = 0; i < run.text.length; i += 1) {
      const width = ends[i] - starts[i];
      if (!Number.isFinite(width) || width <= 0) continue;
      const ch = run.text[i];
      if (!map.has(ch)) map.set(ch, width / run.fontSize);
    }
    return map.size > 0 ? map : null;
  }

  function baselinesFor(run: TextRunSnapshot, lineCount: number): number[] | null {
    const stored = run.paragraphBaselines;
    if (stored && stored.length === lineCount && stored.every(Number.isFinite)) {
      return stored;
    }
    if (lineCount === 1) return [run.matrix.f];
    const step =
      run.paragraphLineHeight && run.paragraphLineHeight > 0
        ? run.paragraphLineHeight
        : run.fontSize * 1.2;
    const out: number[] = [];
    for (let i = 0; i < lineCount; i += 1) out.push(run.matrix.f - i * step);
    return out;
  }

  interface TextRunOverlayProps {
    run: TextRunSnapshot;
    pageHeight: number;
    /** Page width in PDF points - caps the box so it never runs off-page. */
    pageWidth: number;
    /** Raw-PDF -> display (CropBox/rotation) transform. */
    transform: DisplayTransform;
    scale: number;
    /** "grow": box widens to the right. "wrap": locked width, wraps down. */
    widthMode: WidthMode;
    selected: boolean;
    /** True when this run is the active find-match (yellow highlight). */
    highlighted?: boolean;
    pageRevision?: number;
    onSelect: (shiftKey: boolean) => void;
    /** An edit that waits for its font gives a promise of whether it was made. */
    onEdit: (nextText: string) => Promise<boolean> | void;
    /** Fires when the user Ctrl+drags the run to a new position. dx/dy are PDF points. */
    onMove?: (dx: number, dy: number) => void;
    // Fires on blur in Wrap mode when the edited content overflows the locked box
    // width.
    onWrap?: (maxWidthPt: number) => void;
  }

  /**
   * Which gesture the pointer is over: the frame, or the text interior.
   *
   * There is deliberately no resize zone. Re-wrapping to an arbitrary width goes
   * through ReflowWrapCommand, whose word grouping is x-gap based - on a run
   * whose glyphs are individually positioned (letter-spaced headings, button
   * labels) every glyph becomes its own "word" and the line breaker splits
   * inside words, shredding "Open Source" into one character per line. Until
   * that grouping is token-aware, a drag handle would make the corruption a
   * one-gesture accident.
   */
  type EdgeZone = 'move' | null;

  /** Grab band around the box, in CSS px. Matches the visible ring's reach. */
  const EDGE_PX = 7;

  /**
   * Classify a pointer position against the run's own box.
   *
   * The box is contentEditable, so handles cannot be child elements without
   * becoming editable content. Hit-testing the border band instead gives the
   * same affordance with no DOM inside the editable region.
   */
  function edgeZoneAt(el: HTMLElement, clientX: number, clientY: number): EdgeZone {
    const r = el.getBoundingClientRect();
    const nearLeft = clientX - r.left <= EDGE_PX;
    const nearRight = r.right - clientX <= EDGE_PX;
    const nearTop = clientY - r.top <= EDGE_PX;
    const nearBottom = r.bottom - clientY <= EDGE_PX;
    if (nearTop || nearBottom || nearLeft || nearRight) return 'move';
    return null;
  }

  /** One editable HTML element per PDF text run. */
  let {
    run,
    pageHeight,
    pageWidth,
    transform,
    scale,
    widthMode,
    selected,
    highlighted,
    pageRevision,
    onSelect,
    onEdit,
    onMove,
    onWrap,
  }: TextRunOverlayProps = $props();
  // Subscribed, so toggling the preference re-renders every overlay.
  const preference = watch({ getState: getSpellcheckPreference, subscribe: subscribeSpellcheck });
  const spellcheck = $derived(preference.current);
  let element: HTMLDivElement;
  let hovered = $state(false);
  let focused = $state(false);
  // Masking a run the user has only clicked into swaps real PDF ink for a
  // CSS approximation, so hold the pristine bitmap until an actual edit.
  let touched = $state(false);
  let editTick = $state(0);
  let stalled = $state(false);
  let editedAtRevision = -1;
  // Keystrokes taken since the engine last measured this run, and when the
  // overlay's glyphs first came due because of them.
  let guessedEdits = 0;
  let maskDueSince = 0;
  let paintedSignature: string | null = null;
  let pointerFocus = false;
  // The mask has to be the page's own colour, not a guess from the text: a
  // run on a coloured page got a grey band. Sampled from the rendered bitmap
  // once per focus, so the read never lands in the typing path.
  let maskColor = $state<string | null>(null);
  let faceEpoch = $state(0);
  // True between compositionstart and compositionend (IME). While composing
  // onInput must not dispatch per-keystroke edits; we commit once on end.
  let composing = false;
  // Its page may unload before the input method ends the word.
  $effect(() => () => composing && commitComposition());
  // Text content captured when the box gains focus, so blur can tell whether
  // the user actually edited it (and a Wrap reflow is warranted).
  let focusText: string = '';
  // The box holds text the run does not have: it waits for its font, or the font could not be
  // had and the user, still in the box, may change the text or try again.
  let refused = $state(false);
  const ahead = $derived(refused || uiStore.current.busy === 'textFonts');
  // Undo gives the run another text: the box follows it.
  $effect(() => {
    void run.text;
    refused = false;
  });
  // The edit in progress took out a line end, so two lines the document broke run on as one.
  let joined = $state(false);
  const linesIn = (text: string): number => text.split('\n').length;
  function edit(text: string): void {
    refused = false;
    joined ||= linesIn(text) < linesIn(run.text);
    void onEdit(text)?.then((made) => (refused = !made && focused));
  }
  // Drag-to-move state. `dragOffset` is the live cursor delta applied as a
  // CSS transform so the box follows the cursor during the drag.
  let dragOrigin: { x: number; y: number } | null = null;
  // Removes the window listeners of a drag in progress (also on unmount).
  let endDrag: (() => void) | null = null;
  $effect(() => () => endDrag?.());
  let dragging = $state(false);
  let dragOffset = $state<{ x: number; y: number } | null>(null);
  // Which edge the pointer is over, so the cursor can advertise the gesture
  // before the user commits to it. Null means the text interior.
  let edgeZone = $state<EdgeZone>(null);
  const originalBoundsWidth = untrack(() => run.bounds.width);

  const fontFamily = $derived(cssFontFamilyFor(run.fontId));
  const fontWeight = $derived(/bold/i.test(run.fontId) ? 700 : 400);
  const fontStyle = $derived(/italic|oblique/i.test(run.fontId) ? 'italic' : 'normal');
  const fontSizePx = $derived(Math.max(4, run.fontSize * scale));
  const font = $derived(cssFontShorthand(fontStyle, fontWeight, fontSizePx, fontFamily));
  const metrics = $derived.by(() => {
    void faceEpoch;
    return {
      ...measureFontMetrics(font, fontSizePx),
      width: measureMaxLineWidth(run.text, font),
      tokenWidth: measureLongestTokenWidth(run.text, font),
    };
  });
  const ascent = $derived(metrics.ascent);
  const descent = $derived(metrics.descent);

  const lineHeightPx = $derived(
    run.paragraphLineHeight && run.paragraphLineHeight > 0
      ? run.paragraphLineHeight * scale
      : fontSizePx * 1.2,
  );

  const freshExact = $derived(
    computeExactLayout({
      run,
      transform,
      pageHeight,
      scale,
      font,
      fontSizePx,
      lineHeightPx,
      ascent,
      descent,
    }),
  );

  // How the run's own text axis is rotated on the page, if it is. cos/sin come
  // straight from the text matrix; screen y runs the other way from PDF y, so
  // the CSS angle is the negation.
  const runRotation = $derived.by(() => {
    const norm = Math.hypot(run.matrix.a, run.matrix.b);
    // The run's own slant, if any. Screen y runs opposite to PDF y, so the CSS
    // angle is the negation of the matrix angle.
    const own = norm ? -Math.atan2(run.matrix.b / norm, run.matrix.a / norm) * (180 / Math.PI) : 0;
    // Plus the page's own quarter-turns. `transform.apply` already puts the
    // anchor in the right place on a /Rotate page, but the box was still drawn
    // along the PAGE's x-axis while the glyphs ran down it, so a box on a
    // /Rotate 90 page stuck up to 247px off the right-hand edge.
    const pageDeg = ((((transform.rotate ?? 0) % 4) + 4) % 4) * 90;
    const deg = own + pageDeg;
    if (Math.abs(deg) < 0.01) return null;
    return { deg };
  });

  let heldExact: ExactLayout | null = null;
  // An exact layout is built from per-character x positions along the PAGE's
  // x-axis, which stop describing a run whose own axis is rotated - the box
  // came out axis-aligned over slanted glyphs and covered 38% of its own ink.
  // Rotated runs use the flow geometry plus a matching CSS rotation instead.
  const exact = $derived.by(() => {
    if (freshExact) heldExact = freshExact;
    const layout = runRotation ? null : (freshExact ?? (focused ? heldExact : null));
    if (!freshExact && !focused) heldExact = null;
    return layout;
  });

  const advanceEm = $derived(charAdvancesEm(run));
  // Kept across the edit: the engine drops the pen positions the moment the
  // text changes, and a token typed into needs them most right then.
  let heldAdvanceEm: Map<string, number> | null = null;

  $effect(() => {
    const bump = () => {
      resetTextMetricsCache();
      faceEpoch += 1;
    };
    const unsubscribe = onEmbeddedFaceLoaded(bump);
    let cancelled = false;
    if (typeof document !== 'undefined' && document.fonts) {
      void document.fonts.ready.then(() => {
        if (!cancelled) bump();
      });
    }
    return () => {
      cancelled = true;
      unsubscribe();
    };
  });

  $effect(() => {
    const el = element;
    if (!el) return;
    const onBeforeInput = (event: Event) => {
      const inputType = (event as InputEvent).inputType ?? '';
      if (inputType.startsWith('format')) event.preventDefault();
      // The browser keeps its OWN undo stack for a contenteditable, reachable
      // from the Edit menu and trackpad gestures. Letting it fire would rewrite
      // the overlay behind the editor's command history, so the two disagree
      // about the document. Undo/redo has to come through the command stack.
      if (inputType === 'historyUndo' || inputType === 'historyRedo') {
        event.preventDefault();
      }
    };
    el.addEventListener('beforeinput', onBeforeInput);
    return () => el.removeEventListener('beforeinput', onBeforeInput);
  });

  $effect(() => {
    void editTick;
    if (!touched || pageRevision === undefined || pageRevision <= editedAtRevision) return;
    const timer = window.setTimeout(() => {
      touched = false;
    }, SETTLE_MS);
    return () => window.clearTimeout(timer);
  });

  // No exact layout for the text now in the box: the engine only re-measures
  // pen positions once typing pauses, so until it does the overlay is placing
  // glyphs on the browser's advances rather than the PDF's.
  const layoutIsGuessed = $derived(touched && !freshExact);

  const paintOpts = $derived.by(() => {
    if (advanceEm) heldAdvanceEm = advanceEm;
    return { font, fontSizePx, advanceEm: heldAdvanceEm };
  });

  $effect(() => {
    void editTick;
    if (!layoutIsGuessed) {
      guessedEdits = 0;
      maskDueSince = 0;
      stalled = false;
      return;
    }
    guessedEdits += 1;
    // The mask replaces the page's own ink with a CSS approximation of it, so
    // arming it mid-word visibly changes the typeface of text the user is
    // typing into - and changes it back when the engine catches up. That is a
    // worse artefact than the caret leading the page render, which is all it
    // buys: the raster is simply slower than a fast burst, and it self-corrects
    // the moment typing pauses. So it stays reserved for a run that has fallen
    // BEHIND ITS OWN PAGE RENDER - not for one whose page is merely mid-flight.
    if (pageRevision !== undefined && pageRevision > editedAtRevision) {
      stalled = false;
      return;
    }
    if (guessedEdits < GUESSED_EDITS_BEFORE_MASK) return;
    // The deadline is anchored where the mask first came due, so typing on does
    // not keep pushing it out of reach.
    const now = Date.now();
    if (maskDueSince === 0) maskDueSince = now;
    const wait = Math.max(0, STALL_MS - (now - maskDueSince));
    const timer = window.setTimeout(() => {
      stalled = true;
    }, wait);
    return () => window.clearTimeout(timer);
  });

  $effect(() => {
    void [font, fontSizePx];
    return untrack(() => {
      const el = element;
      if (!el || composing) return;
      if (!isLinePainted(el)) return;
      refitTokens(el, paintOpts);
    });
  });

  $effect(() => {
    void [run.text, freshExact, font, fontSizePx, touched, faceEpoch];
    if (ahead) return;
    return untrack(() => {
      const el = element;
      if (!el) return;
      const active = document.activeElement === el;
      // Focus may sit on a descendant mid-edit; either way the run owns the caret
      // and is entitled to re-seat it. A blurred run is not.
      const ownsFocus = el.contains(document.activeElement);
      if (active && composing) return;
      const domText = readOverlayText(el);
      // Mid-edit, the only layout allowed to repaint is one the engine has
      // already measured for exactly this text. It re-seats the typed glyphs on
      // the PDF's own advances - without it the overlay keeps laying them out at
      // the browser's, and the caret walks off the text on the page a fraction of
      // a pixel per keystroke. Any other layout would be fighting a keystroke
      // still in flight.
      if (active && touched && !(freshExact && domText === run.text)) return;
      const wantSignature = freshExact ? freshExact.signature : '';
      if (!freshExact && isLinePainted(el) && domText === run.text) return;
      if (
        domText === run.text &&
        paintedSignature === wantSignature &&
        isLinePainted(el) === !!freshExact
      ) {
        return;
      }
      // Keyed off the selection, not the focus: replaceChildren below detaches
      // whatever node the caret sits in, and a caret this run holds without being
      // document.activeElement is still a caret the next insert needs.
      const caret = plainCaretOffset(el);
      if (freshExact) {
        paintLines(el, freshExact.lines, paintOpts);
      } else {
        paintPlainText(el, run.text);
      }
      paintedSignature = wantSignature;
      // Only while the run still holds focus. A selection outlives the blur that
      // ended the edit, so re-seating it into a blurred run takes focus BACK -
      // and the user's next click elsewhere then fires this run's blur handler,
      // dispatching a spurious wrap that also wipes the redo stack.
      if (caret !== null && ownsFocus) restoreCaretOffset(el, caret);
    });
  });

  const anchor = $derived(transform.apply(run.matrix.e, run.matrix.f));
  const flowLeft = $derived(anchor.x * scale);

  const invisible = $derived(run.renderMode === RENDER_MODE_INVISIBLE);
  const showsGlyphs = $derived((dragging || stalled) && !invisible);

  const singleLine = $derived((run.paragraphLineCount ?? 1) <= 1);
  const fit = $derived(
    !exact && showsGlyphs && singleLine
      ? fitTextToWidth(run.text, metrics.width, run.bounds.width * scale, fontSizePx)
      : NO_FIT,
  );

  // VERTICAL PLACEMENT - anchor the first line's CSS alphabetic baseline
  // exactly onto the PDF baseline (`run.matrix.f`).
  const halfLeading = $derived(Math.max(0, (lineHeightPx - (ascent + descent)) / 2));
  const firstBaselineFromTop = $derived(halfLeading + ascent);
  const baselineScreen = $derived((pageHeight - anchor.y) * scale);
  const flowTop = $derived(baselineScreen - firstBaselineFromTop);

  // Height covers every line plus descender slack.
  const lineCount = $derived(Math.max(1, run.text.split(/\r?\n/).length));
  const flowHeight = $derived(lineCount * lineHeightPx + descent);

  const pdfWidth = $derived(run.bounds.width * scale);
  // Widen the overlay so every source line still fits in CSS metrics, and so
  // typed text wider than the original bounds isn't clipped.
  const measuredWidth = $derived(metrics.width);
  // Width behaviour is user-controlled: - "grow": box widens to the right to
  // fit the content.
  const wantWrap = $derived(widthMode === 'wrap');
  const wrapLockWidth = $derived(Math.max(originalBoundsWidth * scale, fontSizePx * 4));
  // The mode the user picked, and nothing else. Forcing a paragraph to wrap in
  // Grow made the two modes indistinguishable for body text and contradicted
  // the control's own hint ("Boxes widen to the right as you type (no
  // wrapping)").
  const left = $derived(exact ? exact.leftPx : flowLeft);
  // Wrap keeps the box on the page - that is the whole point of the mode, and
  // its overflow goes onto new lines instead. Grow has nowhere to put the
  // overflow, so capping it there just hides what the user is typing: it grew
  // to the page edge and then clipped everything beyond, measured at 2944px of
  // invisible text on a single-line run.
  const pageCap = $derived(Math.max(fontSizePx * 4, pageWidth * scale - left - 4));
  // Wrapping cannot break inside a word, so a box narrower than the longest one
  // hides its tail however the lines are broken - 707px of a held-down key
  // measured invisible, with the caret out there past the box edge.
  //
  // The longest token overrides even the page edge. Stopping there is right for
  // text that can wrap, because the overflow has somewhere else to go; a word
  // with no break in it has nowhere, so the cap stops protecting the page
  // margin and just hides what the user is typing.
  const longestTokenWidth = $derived(metrics.tokenWidth);
  const wrapWidth = $derived(
    Math.max(Math.min(wrapLockWidth, pageCap), longestTokenWidth + fontSizePx),
  );
  const maxOnPageWidth = $derived(wantWrap ? pageCap : Number.POSITIVE_INFINITY);
  const naturalWidth = $derived(
    wantWrap ? wrapLockWidth : Math.max(pdfWidth, measuredWidth + fontSizePx),
  );
  const flowWidth = $derived(Math.min(naturalWidth, maxOnPageWidth));

  const top = $derived(exact ? exact.topPx : flowTop);
  // Width must not depend on anything that can flip between renders, or the box
  // visibly pumps between two sizes while the user types. Two things could:
  // room for the caret appeared only WHILE focused, and the measured fallback
  // dropped out the moment `freshExact` arrived. The engine now re-measures
  // every 100ms, so both flipped about ten times a second. Always keep the
  // slack, always take the wider of the two - the result is a pure function of
  // the layout, the text and the font, and a few pixels of margin costs
  // nothing next to a box that will not sit still.
  const exactWidth = $derived(
    exact ? Math.max(exact.widthPx + fontSizePx * 0.5, measuredWidth + fontSizePx) : 0,
  );
  // Capped at the page edge: an editing box hanging off the page reads as
  // broken, and the glyphs under it would be off-page anyway.
  //
  // A line longer than that is therefore clipped while it is being typed, and
  // the reflow on blur brings it back onto the page. The alternative - letting
  // the box wrap the line - is what put the overlay a full line out of register
  // with the bitmap: the PDF draws each line as ONE text object at one pen
  // origin and cannot wrap, so an overlay that wraps stops describing the page
  // underneath it.
  // Wrap holds its width and pushes overflow onto new lines; widening to the
  // page edge instead is Grow's job, and doing both makes the modes identical.
  const width = $derived(wantWrap ? wrapWidth : exact ? exactWidth : flowWidth);
  const height = $derived(exact ? exact.heightPx : flowHeight);
  // An exact layout is never wrapped - its lines are the PDF's own. Only the
  // plain-text fallback, where CSS flow genuinely owns the layout, may wrap.
  const whiteSpace: 'pre' | 'pre-wrap' = $derived(!exact && wantWrap ? 'pre-wrap' : 'pre');

  // Wrap AS THE USER TYPES, not only on blur. Deferring it meant the overflow
  // sat invisible past the box edge until they clicked away - over a thousand
  // pixels of it - and the caret only dropped onto the new line at that point.
  // The reflow shares EditTextCommand's coalesce key and ignores the time
  // window, so running it mid-burst does not fragment undo.
  $effect(() => {
    void [wantWrap, joined, onWrap, focused, editTick, wrapWidth, font, scale];
    return untrack(() => {
      if (!(wantWrap || joined) || !onWrap || !focused) return;
      const el = element;
      if (!el || composing) return;
      const widest = measureMaxLineWidth(readOverlayText(el), font);
      if (widest <= wrapWidth + 1) return;
      const timer = window.setTimeout(() => onWrap(wrapWidth / scale), LIVE_WRAP_MS);
      return () => window.clearTimeout(timer);
    });
  });

  // Which dictionary the browser should load. "auto" falls back to the
  // page's own language, which is what the element would inherit anyway.
  const spellcheckLang = $derived.by(() => {
    lang();
    return resolveLang(
      spellcheck,
      typeof document === 'undefined' ? null : document.documentElement.lang,
    );
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  bind:this={element}
  data-testid={`pdf-editor-run-${run.id}`}
  class={['pdf-editor-run', !showsGlyphs && 'is-pristine']}
  contenteditable={!run.locked}
  spellcheck={spellcheck.enabled && focused}
  lang={spellcheckLang ?? undefined}
  data-locked={run.locked ? 'true' : undefined}
  title={run.locked ? t('pdfTextEditor.run.lockedTitle') : undefined}
  onkeydown={(e) => {
    // A caret parked on the container (a click past the text lands there)
    // makes Firefox insert the keystroke as a sibling of the line blocks,
    // which reads back as a line the user never typed. Seat it in the
    // block it sits beside before the input applies.
    const sel = window.getSelection();
    if (sel) normalizeContainerCaret(e.currentTarget as HTMLDivElement, sel);
  }}
  onpaste={(e) => {
    // Paste as PLAIN TEXT.
    e.preventDefault();
    const sel = window.getSelection();
    if (sel) normalizeContainerCaret(e.currentTarget as HTMLDivElement, sel);
    const text = e.clipboardData?.getData('text/plain');
    if (text) document.execCommand('insertText', false, text);
  }}
  onpointerdown={(e) => {
    // Ctrl+Shift+drag is the marquee multi-select gesture.
    if ((e.ctrlKey || e.metaKey) && e.shiftKey) return;
    e.stopPropagation();
    // Locked runs are inert: no select, no drag, no edit.
    if (run.locked) return;
    const zone = edgeZoneAt(e.currentTarget as HTMLDivElement, e.clientX, e.clientY);

    // Ctrl+drag still moves from anywhere inside, so existing muscle
    // memory keeps working; grabbing the frame is the discoverable path.
    if ((e.ctrlKey || e.metaKey || zone === 'move') && onMove) {
      const move = onMove,
        select = onSelect,
        dragScale = scale,
        dragTransform = transform;
      const viaFrame = zone === 'move' && !(e.ctrlKey || e.metaKey);
      if (viaFrame) e.preventDefault();
      dragOrigin = { x: e.clientX, y: e.clientY };
      dragging = true;
      dragOffset = { x: 0, y: 0 };
      (e.currentTarget as HTMLDivElement).blur();
      // Pointer events (mouse/pen/touch) with a global capture so the
      // drag keeps tracking even if the cursor leaves the overlay.
      const onPointerMove = (ev: PointerEvent) => {
        const origin = dragOrigin;
        if (!origin) return;
        dragOffset = {
          x: ev.clientX - origin.x,
          y: ev.clientY - origin.y,
        };
      };
      const stopDrag = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        endDrag = null;
      };
      const onPointerCancel = () => {
        stopDrag();
        dragOrigin = null;
        dragging = false;
        dragOffset = null;
      };
      const onPointerUp = (ev: PointerEvent) => {
        stopDrag();
        dragging = false;
        dragOffset = null;
        const origin = dragOrigin;
        dragOrigin = null;
        if (!origin) return;
        // Screen delta -> display-PDF delta, then invert the linear part of
        // the CropBox/rotation transform to a raw-PDF delta.
        const ddx = (ev.clientX - origin.x) / dragScale;
        const ddy = -(ev.clientY - origin.y) / dragScale;
        const v = dragTransform.invertVector(ddx, ddy);
        const dx = v.x;
        const dy = v.y;
        // Below the drag threshold nothing moved. From the frame that is
        // a plain click (select); with Ctrl held it is the multi-select
        // gesture it looks like.
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) {
          select(!viaFrame);
          return;
        }
        move(dx, dy);
      };
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      endDrag = stopDrag;
      return;
    }
    // Shift-click EXTENDS the multi-object selection.
    if (e.shiftKey) {
      e.preventDefault();
      onSelect(true);
      return;
    }
    pointerFocus = true;
    (e.currentTarget as HTMLDivElement).focus({ preventScroll: true });
    onSelect(false);
  }}
  onfocusin={(e) => {
    if (focused) return; // back from the message: the browser kept the caret
    focused = true;
    joined = false;
    touched = false;
    maskColor = readMaskColor(e.currentTarget as HTMLDivElement);
    const el = e.currentTarget as HTMLDivElement;
    // Remember the text at focus so blur can tell if the user edited it.
    focusText = readOverlayText(el);
    const fromPointer = pointerFocus;
    pointerFocus = false;
    const sel = window.getSelection();
    if (!fromPointer && sel && !(sel.rangeCount > 0 && el.contains(sel.anchorNode))) {
      caretToEnd(el, sel);
    }
  }}
  onfocusout={(e) => {
    // the message that the font could not be had takes the focus and gives it back
    if (ahead && e.relatedTarget instanceof Element && e.relatedTarget.closest('dialog')) return;
    refused = false;
    touched = false;
    maskColor = null;
    focused = false;
    // WebKit routes keystrokes to the SELECTION even when the element has
    // lost focus, so typing after a click-away landed in the run just
    // left. Once focus is genuinely outside the run, its selection goes
    // with it.
    {
      const el = e.currentTarget as HTMLDivElement;
      const sel = window.getSelection();
      if (
        sel &&
        sel.focusNode &&
        el.contains(sel.focusNode) &&
        !(e.relatedTarget instanceof Node && el.contains(e.relatedTarget))
      ) {
        sel.removeAllRanges();
      }
    }
    // Wrap mode: when the just-edited content overflows the locked box
    // width.
    if (!(wantWrap || joined) || !onWrap) return;
    const el = e.currentTarget as HTMLDivElement;
    const domText = readOverlayText(el);
    if (domText === focusText) return; // not edited
    const widest = measureMaxLineWidth(domText, font);
    // Reflow to the box the user locked, NOT to `width` - with an exact
    // layout that is however wide the text grew, so nothing ever overflows.
    //
    // Never below the locked width, though. `maxOnPageWidth` keeps a GROWN
    // box on the page and holds back 4px to do it, so for a run that
    // already spans most of the page it comes out a point or two under the
    // width the document itself laid the text out at. Reflowing there costs
    // every line its last word - "...carry out various" wraps "various"
    // onto a line of its own, on lines the user never touched. The locked
    // width is by definition one the text fitted in.
    const target = wrapLockWidth;
    // Only when something actually overflows. Reflowing a paragraph
    // unconditionally re-breaks lines the user never touched: the reflow
    // rebuilds every line, so a two-character edit that still fits could
    // still move words between lines the moment the box lost focus. The
    // base branch never reflowed here at all.
    if (widest <= target + 1) return;
    onWrap(target / scale);
  }}
  oncompositionstart={() => {
    composing = true;
  }}
  oncompositionend={(e) => {
    composing = false;
    setComposed(null);
    // Commit the composed string once, like onInput's non-IME path.
    const el = e.currentTarget as HTMLDivElement;
    edit(readOverlayText(el).replace(/\u00A0/g, ' '));
  }}
  oninput={(e) => {
    touched = true;
    editTick += 1;
    editedAtRevision = pageRevision ?? -1;
    const el = e.currentTarget as HTMLDivElement;
    // Skip intermediate IME steps; compositionend commits the result.
    if (composing) setComposed({ text: readOverlayText(el), edit });
    if (composing || isComposing(e as unknown as InputEvent)) return;
    // Re-fit the token the user just typed into. Its painted width is the
    // PDF's advance for the ORIGINAL string, so leaving it alone lays the
    // new text out at the browser's own advances and the caret drifts off
    // the glyphs on the page, a pixel or so per keystroke.
    if (isLinePainted(el)) refitEditedTokens(el, paintOpts);
    // Always read hard breaks only - never synthesise newlines from browser
    // soft-wraps.
    const raw = readOverlayText(el);
    const text = raw.replace(/\u00A0/g, ' ');
    edit(text);
    // No per-keystroke reflow: while focused, the box is CAPPED to the page
    // and wraps via CSS, so the editing view is always on-page.
  }}
  onmouseenter={() => (hovered = true)}
  onmouseleave={() => {
    hovered = false;
    edgeZone = null;
  }}
  onpointermove={(e) => {
    // Only while idle: mid-drag the cursor is owned by the gesture.
    if (run.locked || dragging) return;
    edgeZone = edgeZoneAt(e.currentTarget as HTMLDivElement, e.clientX, e.clientY);
  }}
  style:left={`${left}px`}
  style:top={`${top}px`}
  style:width={`${width}px`}
  style:min-height={`${height}px`}
  style:transform={// Live Ctrl+drag preview: follow the cursor via transform, and
  // float above siblings + dim slightly so the move reads clearly.
  // Drag preview and the width fit both live here, so compose them.
  [
    dragOffset ? `translate(${dragOffset.x}px, ${dragOffset.y}px)` : '',
    // Turn the box with the text. Placed before scaleX so the fit still
    // stretches along the run's own axis rather than the page's.
    runRotation ? `rotate(${runRotation.deg}deg)` : '',
    fit.scaleX !== 1 ? `scaleX(${fit.scaleX})` : '',
  ]
    .filter(Boolean)
    .join(' ') || undefined}
  style:transform-origin={// Rotate about the text's own origin - the left end of its first
  // baseline - which is the point the flow geometry positions. Otherwise
  // scale from the run's own origin, never its centre.
  runRotation ? `0 ${firstBaselineFromTop}px` : fit.scaleX !== 1 ? '0 50%' : undefined}
  style:opacity={dragging ? 0.75 : 1}
  style:z-index={dragging ? 20 : undefined}
  style:transition={// Only the opacity settle is animated.
  dragging ? 'none' : 'opacity 120ms ease-out'}
  style:font-family={// While focused: real glyphs in a CSS-stack approximation of the PDFium
  // font, so the user sees their input before the bitmap re-renders.
  fontFamily}
  style:font-weight={fontWeight}
  style:font-style={fontStyle}
  style:font-size={`${fontSizePx}px`}
  style:letter-spacing={!exact && (run.charSpacingPt || fit.letterSpacing)
    ? `${(run.charSpacingPt ?? 0) * scale + fit.letterSpacing}px`
    : undefined}
  style:line-height={// Same line-height used in the baseline math above, so the CSS
  // baselines land exactly where we computed `top`.
  `${lineHeightPx}px`}
  style:white-space={whiteSpace}
  style:color={// Show the glyphs once the run is really being changed, or mid-drag so
  // the Ctrl+drag preview is a visible chip that follows the cursor.
  showsGlyphs ? toCssHex(run.fill) : 'transparent'}
  style:-webkit-text-stroke-color={showsGlyphs && run.stroke ? toCssHex(run.stroke) : undefined}
  style:-webkit-text-stroke-width={showsGlyphs && run.stroke && run.strokeWidth
    ? `${run.strokeWidth * scale}px`
    : undefined}
  style:background-color={showsGlyphs
    ? (maskColor ?? contrastingMaskFor(run.fill))
    : highlighted
      ? 'color-mix(in srgb, var(--search-hit-bg) 45%, transparent)'
      : selected
        ? 'color-mix(in srgb, var(--c-primary) 10%, transparent)'
        : hovered
          ? 'color-mix(in srgb, var(--c-primary) 4%, transparent)'
          : 'transparent'}
  style:caret-color={toCssHex(run.fill)}
  style:outline={// Selected keeps a ring: the 10% tint alone is near-invisible over a
  // coloured band. Locked gets a muted ring so it does not read as
  // something you can type into.
  run.locked
    ? hovered || selected
      ? '1px solid color-mix(in srgb, var(--c-text-subtle) 55%, transparent)'
      : '1px dashed transparent'
    : dragging
      ? '2px solid var(--c-primary)'
      : selected
        ? edgeZone
          ? '2px solid var(--c-primary)'
          : '1px solid var(--c-primary)'
        : hovered
          ? '1px dashed color-mix(in srgb, var(--c-primary) 50%, transparent)'
          : '1px dashed transparent'}
  style:cursor={// The cursor is the affordance: the box advertises move/resize on the
  // frame and keeps the I-beam over the text.
  run.locked ? 'default' : dragging ? 'grabbing' : edgeZone === 'move' ? 'grab' : undefined}
  style:overflow="hidden"
></div>
