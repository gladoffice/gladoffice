// SPDX-License-Identifier: Apache-2.0
// English aliases of the artboard editors' commands (Design, Slides, Website & App, Video):
// the words people type when they do not know the command's name, keyed by command id
// (docs/spec/command-search.md, Search quality; packages/artboard/src/components/command-search.ts).
// The design editor's former Commands palette's search words are here too.
export default {
  // the top bar
  'toolbar.top.Export': 'download, save as, publish, png, jpg, pdf, pptx, mp4, gif, html',
  'toolbar.top.Present': 'slideshow, slide show, play, full screen, fullscreen, presentation mode',
  'toolbar.top.Play full screen': 'preview, watch, play video, fullscreen, present',
  // the present menu's row; its Alt+F5 is the listed command
  'shortcut.Presenter view': 'speaker view, presenter mode, second screen, notes view',
  'toolbar.top.Resize video': 'change size, dimensions, aspect ratio, format',

  // the File menu's own rows, and the Export dialog's formats ("Export as <format>")
  'file.export': 'download, save as, publish, convert, output',
  'file.print': 'printer, paper, pdf',
  'file.resize': 'change size, dimensions, aspect ratio, format, canvas size',
  'file.siteSettings': 'title, description, share picture, favicon, language, seo, meta',
  'file.bulk': 'batch, many, spreadsheet, csv, mail merge, variants',
  'file.saveAsTemplate': 'my templates, style, reuse, template',
  'export.png': 'image, picture, still, transparent',
  'export.jpeg': 'jpg, image, picture, photo, smaller file',
  'export.pdf': 'print, multi-page, document, acrobat',
  'export.video': 'mp4, webm, movie, film, animation',
  'export.gif': 'animated, loop, animation',
  'export.hyperframes': 'html video, composition, developer',
  'export.remotion': 'react, video project, developer',
  'export.astro': 'astro, static site, website project, developer',
  'export.hugo': 'hugo, static site, website project, developer',
  'export.html': 'web page, webpage, website',
  'export.svg': 'vector, editable vector, drawing',
  'export.gladoffice': 'project file, glad, design file, re-editable, source',
  'export.pptx': 'powerpoint, slides, presentation',
  'export.handouts': 'word, notes, speaker notes, docx',
  'dialog.export.docx': 'word, document, docx, editable document',

  // the side panel's tabs

  // the Elements panel

  // the Text, Uploads, Draw and Animate panels

  // the page's toolbar (nothing selected)
  'toolbar.page.Format background': 'background image, backdrop, wallpaper',
  'toolbar.page.Colors': 'recolor, palette, color scheme, theme colors, colours',
  'toolbar.page.Add page': 'new page, insert page',
  'toolbar.page.Duplicate page': 'copy page, clone page',
  'toolbar.page.Delete page': 'remove page',
  'picker.color.Page background color': 'background colour, backdrop color, fill',

  // the selection's toolbar
  'toolbar.context.Format Painter': 'copy formatting, copy style, paintbrush',
  'toolbar.context.Lock': 'freeze, protect',
  'toolbar.context.Duplicate': 'copy, clone',
  'toolbar.context.Delete': 'remove, trash, erase',
  'toolbar.context.Group': 'combine, merge, join',
  'toolbar.flip.Flip horizontally': 'mirror, reflect',
  'toolbar.flip.Flip vertically': 'upside down, mirror vertically',
  'toolbar.effects.Effects': 'shadow, outline, glow, drop shadow, highlight',

  // text
  'picker.font.Font family': 'font, typeface, typography',
  'picker.color.Text color': 'font color, text colour',
  'toolbar.text.Increase font size': 'bigger, larger text, grow font',
  'toolbar.text.Decrease font size': 'smaller, shrink font',
  'toolbar.text.Bold': 'strong, heavy',
  'toolbar.text.Italic': 'slanted, oblique, emphasis',
  'toolbar.text.Strikethrough': 'strike, cross out, line through',
  'toolbar.text.Superscript': 'exponent, raised',
  'toolbar.text.Align': 'text align, justify, center text, left align, right align',
  'toolbar.text.Bulleted list': 'bullets, unordered list',
  'toolbar.text.Numbered list': 'numbering, ordered list',
  'toolbar.text.Uppercase': 'caps, capitals, all caps, upper case',
  'toolbar.text.Transform': 'warp, curve text, arc, bend',
  'toolbar.text.Text direction': 'rtl, right to left',
  'toolbar.text.Columns': 'text columns, multi column',
  'toolbar.text.Text highlight color': 'highlighter, marker',
  'toolbar.textbox.Text box options': 'autofit, shrink text on overflow, padding, margins, inset',

  // shapes and images
  'picker.color.Fill color': 'background, paint, colour fill',
  'toolbar.shape.Change shape': 'replace shape, swap shape',
  'toolbar.shape.Shape styles': 'quick styles, preset styles',
  'toolbar.shape.Border': 'outline, stroke',
  'toolbar.image.Crop': 'trim, cut, clip image',
  'toolbar.image.Filters':
    'adjust, brightness, contrast, saturation, blur, sepia, grayscale, black and white',
  'toolbar.image.Crop to shape': 'mask, circle crop, round image',
  'toolbar.image.Smart Upscale': 'enhance, super resolution, sharpen, enlarge picture',
  'toolbar.image.Remove background':
    'cutout, bg, background remover, transparent background, erase background',
  'toolbar.image.Radius': 'rounded corners, corner radius',

  // the status bar
  'panel.status.Pages': 'thumbnails, page strip, filmstrip, show pages, hide pages',
  'panel.status.Slide Master': 'master slide, layouts, template',
  'panel.status.Outline view': 'outline, text outline',
  'panel.status.Reading View': 'read mode',
  'panel.status.Slide Sorter': 'sort slides, grid view, rearrange slides, overview',
  'panel.status.fly-through':
    'fly-through mode, platformer, 3d model, depth road, scene behind slides, camera move',
  'shortcuts.list': 'hotkeys, keys, keyboard, help',
  'zoom.fit-page': 'fit to screen, whole page, fit to window',
  'zoom.level': 'zoom percent, magnification, 100%',
  'zoom.in': 'magnify, enlarge view',
  'zoom.out': 'shrink view, smaller view',

  // the slide or page strip and the notes
  'pages.Add page': 'new slide, insert slide, add slide, new page',
  'pages.New slide with layout': 'layout gallery, choose layout',
  'notes.toggle': 'speaker notes, presenter notes',

  // a video's timeline
  'timeline.play': 'preview, start, pause, playback, spacebar',
  'timeline.back-to-start': 'rewind, beginning, restart, home',
  'timeline.snap': 'magnet, snapping, align to grid',
  'timeline.zoom-in': 'expand timeline',
  'timeline.zoom-out': 'compress timeline',
  'timeline.fit': 'fit timeline, whole video',
  'timeline.fold': 'collapse timeline, hide timeline, show timeline',
  'timeline.scene-length-field': 'duration, scene duration, length, seconds',
  'timeline.add-caption': 'subtitle, captions, cc',
  'timeline.captions-menu': 'subtitles, srt, vtt, import captions',
  'scene.add': 'new scene, insert scene',

  // the keyboard only (the Keyboard shortcuts list)
  'shortcut.Add text': 'type, heading, words',
  'shortcut.Add rectangle': 'shape, square, box',
  'shortcut.Add circle': 'shape, ellipse, round',
  'shortcut.Add line': 'divider, rule, arrow',

  // what a closed menu, popover or side panel holds: found at its opener
  'toolbar.context.Position':
    'align, align left, align center, align right, align top, align middle, align bottom, distribute, distribute horizontally, distribute vertically, arrange, order, layer order, bring to front, bring forward, send backward, send to back, rotate, turn, angle, x y, coordinates',
  'toolbar.text.Line height & letter spacing':
    'line height, line spacing, leading, letter spacing, tracking, kerning, space before, space after, paragraph spacing',
  'toolbar.top.Slide show options':
    'normal, presenter view, speaker view, custom slide show, custom show, loop until esc, loop continuously, kiosk, start show, slideshow, present, f5',
  'panel.tab.templates': 'layouts, starter, designs, presets, start, open template library',
  'panel.tab.elements':
    'insert, shapes, lines, arrows, table, insert table, grid, icons, symbols, qr code, charts, graph, smartart, diagram, equation, math, embed, video, audio, background music, sound effects, screen recording, image library, stock photos, svg library, illustrations, slide zoom, section zoom, summary zoom, form controls, calculated result, light field, glow, light, ambient, hero background',
  'panel.tab.text':
    'heading, title, subheading, body text, paragraph, typography, slide number, page number, header, footer, wordart, font combinations',
  'panel.tab.uploads':
    'upload, upload images, video, audio, import, my files, photos, pictures, media',
  'panel.tab.draw': 'pen, highlighter, ink, freehand, sketch, eraser, erase ink, clear drawing',
  'panel.tab.animate':
    'animation, auto-animate, motion, transition, entrance, fade, fly in, effects',
  'panel.tab.layers': 'order, stack, objects list, selection pane, hide, show, lock',
  'panel.tab.comments': 'new comment, add comment, review, feedback, discussion, notes',
} satisfies Record<string, string>
