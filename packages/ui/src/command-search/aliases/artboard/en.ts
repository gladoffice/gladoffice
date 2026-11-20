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
  'toolbar.top.Presenter view': 'speaker view, presenter mode, second screen, notes view',
  'toolbar.top.Slide show options': 'start show, slideshow menu',
  'toolbar.top.From beginning': 'start slideshow, play from start, f5',
  'toolbar.top.From current slide': 'play from here, start here, shift f5',
  'toolbar.top.Custom slide show…': 'custom show, playlist, subset of slides',
  'toolbar.top.Resize design': 'change size, dimensions, canvas size, magic resize, format, copies',
  'toolbar.top.Resize video': 'change size, dimensions, aspect ratio, format',

  // the side panel's tabs
  'panel.tab.templates': 'layouts, starter, designs, presets, start',
  'panel.tab.elements':
    'insert, shapes, lines, icons, symbols, pictogram, graphics, stickers, objects, table, chart',
  'panel.tab.text': 'heading, title, typography, words, type',
  'panel.tab.uploads': 'import, my files, photos, pictures, media',
  'panel.tab.draw': 'pen, ink, highlighter, freehand, sketch, pencil',
  'panel.tab.animate': 'animation, motion, transition, entrance, fade, fly in, effects',
  'panel.tab.layers': 'order, stack, objects list, selection pane',
  'panel.tab.comments': 'review, feedback, discussion, notes',

  // the Elements panel
  'panel.elements.Insert table': 'grid, rows, columns, cells',
  'panel.elements.More rows and columns…': 'big table, custom table size',
  'panel.elements.Equation': 'math, formula, latex, symbols',
  'panel.elements.Embed': 'iframe, youtube, map, website, widget',
  'panel.elements.media.video': 'movie, clip, film, mp4',
  'panel.elements.media.audio': 'sound, music, mp3, voice',
  'panel.elements.Add background music': 'soundtrack, bgm, song',
  'panel.elements.Sound effects library': 'sfx, sounds, effects',
  'panel.elements.Image library': 'stock photos, pictures, images, photos',
  'panel.elements.SVG vector asset library': 'illustrations, clipart, vectors, graphics, stickers',
  'panel.icons.Add a QR code': 'qr, barcode, scan code, link, url',
  'panel.elements.Slide Zoom': 'link to slide, jump to slide, zoom link',
  'panel.elements.Section Zoom': 'link to section, jump to section',
  'panel.elements.Summary Zoom': 'overview, table of contents, agenda',
  'panel.elements.Calculated result': 'formula, calculator, computed value, sum',
  'panel.elements.Number input': 'number field, counter, interactive',
  'panel.elements.form.text': 'text field, input box, form field',
  'panel.elements.form.textarea': 'multiline, message box',
  'panel.elements.form.select': 'dropdown, combo box, picker',
  'panel.elements.form.checkbox': 'tick box, toggle',
  'panel.elements.form.radio': 'option button, choice',
  'panel.elements.form.button': 'cta, call to action, submit',

  // the Text, Uploads, Draw and Animate panels
  'panel.text.preset.heading': 'title, headline, h1, big text, add text',
  'panel.text.preset.subheading': 'subtitle, h2',
  'panel.text.preset.body': 'paragraph, body copy, small text',
  'panel.text.Slide number': 'page number, numbering',
  'panel.text.Header & Footer…': 'footer, header, date, page numbers',
  'panel.uploads.Upload': 'import, add image, add photo, open file, picture, file',
  'panel.draw.Eraser': 'erase, rubber',
  'panel.draw.Erase all ink on the slide': 'clear drawing, clear ink, remove ink',
  'panel.animate.Auto-animate all pages': 'magic animation, animate everything',
  'panel.comments.New comment': 'add comment, note, feedback',

  // the page's toolbar (nothing selected)
  'toolbar.page.Format background': 'background image, backdrop, wallpaper',
  'toolbar.page.Colors': 'recolor, palette, color scheme, theme colors, colours',
  'toolbar.page.Add page': 'new page, insert page',
  'toolbar.page.Duplicate page': 'copy page, clone page',
  'toolbar.page.Delete page': 'remove page',
  'picker.color.Page background color': 'background colour, backdrop color, fill',

  // the selection's toolbar
  'toolbar.context.Position': 'align, alignment, arrange, layer order, x y, coordinates',
  'toolbar.context.Align center': 'center horizontally, centre',
  'toolbar.context.Align middle': 'center vertically, centre vertically',
  'toolbar.context.Bring to front': 'move to top, raise, arrange',
  'toolbar.context.Send to back': 'move to bottom, lower, arrange',
  'toolbar.context.Bring forward': 'raise one, move up',
  'toolbar.context.Send backward': 'lower one, move down',
  'toolbar.context.Distribute H': 'space evenly, even spacing',
  'toolbar.context.Distribute V': 'space evenly, even spacing',
  'toolbar.context.Rotate': 'turn, angle, tilt, spin',
  'toolbar.context.Opacity': 'transparency, alpha, see-through, fade',
  'toolbar.context.Format Painter (Ctrl+Shift+C)': 'copy formatting, copy style, paintbrush',
  'toolbar.context.Lock': 'freeze, protect',
  'toolbar.context.Duplicate (Ctrl+D)': 'copy, clone',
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
  'toolbar.text.Line height & letter spacing': 'spacing, leading, tracking, kerning',
  'toolbar.text.Line height': 'leading, line spacing',
  'toolbar.text.Letter spacing': 'tracking, kerning, character spacing',
  'toolbar.text.Space before': 'paragraph spacing',
  'toolbar.text.Space after': 'paragraph spacing',
  'toolbar.text.WordArt styles': 'text effects, fancy text, outline text',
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
  'toolbar.image.Remove background':
    'cutout, bg, background remover, transparent background, erase background',
  'toolbar.image.Radius': 'rounded corners, corner radius',

  // the status bar
  'panel.status.Pages': 'thumbnails, page strip, filmstrip, show pages, hide pages',
  'panel.status.Slide Master': 'master slide, layouts, template',
  'panel.status.Outline view': 'outline, text outline',
  'panel.status.Reading View': 'read mode',
  'panel.status.Slide Sorter': 'sort slides, grid view, rearrange slides, overview',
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
} satisfies Record<string, string>
