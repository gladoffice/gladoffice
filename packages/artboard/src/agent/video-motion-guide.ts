// SPDX-License-Identifier: Apache-2.0
/**
 * The motion craft guide for a video (docs/spec/video.md, 6, Motion guide): the CLI and MCP
 * server give it as `guide design video-motion`, the in-app agent of a video document as its
 * guide topic `video-motion`; a style's video prompt ends with it (the styles site, the CLI and
 * MCP `style_prompt`; stylepick.md 8.1, Video). The short form of packages/templates/TASTE.md 15 for any AI,
 * in the ops it has today. The pointer drawings are the SVG assets `svg-cursor-arrow` and
 * `svg-cursor-hand` (apps/svg/samples), here as plain SVG for an image `src`.
 * No imports: the CLI bundles this file as it is.
 */

const POINTER = (d: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="128" viewBox="0 0 96 128"><path d="${d}" fill="#ffffff" stroke="#16181d" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>`

/** the arrow pointer's outline, as the SVG asset `svg-cursor-arrow` draws it; its tip at (14, 10) */
export const ARROW_POINTER_PATH =
  'M14 10 L14 103.6 L37.4 82 L51.8 116.2 L66.2 110.1 L52.2 77.3 L82.4 77.3 Z'
/** the hand pointer's outline, as the SVG asset `svg-cursor-hand` draws it; its fingertip at (42, 9) */
export const HAND_POINTER_PATH =
  'M34 62 L34 18 C34 12.5 38 9 42 9 C46 9 50 12.5 50 18 L50 52 C50 47 53 45 57 45 C61 45 64 48 64 52 L64 56 C64 51 67 49 71 49 C75 49 78 52 78 56 L78 60 C78 56 81 54 84 54 C88 54 90 57 90 61 L90 86 C90 104 80 118 62 118 L52 118 C42 118 36 113 30 105 L14 82 C11 78 12 73 16 71 C20 69 24 70 27 74 L34 84 Z'

const dataUrl = (svg: string) => `data:image/svg+xml;base64,${btoa(svg)}`
/** an image `src` for each pointer (96 × 128) */
export const ARROW_POINTER_SRC = dataUrl(POINTER(ARROW_POINTER_PATH))
export const HAND_POINTER_SRC = dataUrl(POINTER(HAND_POINTER_PATH))

/**
 * The guide with `{arrowSrc}` and `{handSrc}` where the pointer pictures go: the English a
 * translation is made from (the styles site's guide files, styles-site.md, Prompt).
 */
export const VIDEO_MOTION_SOURCE = `Motion for a video: read this before you make or rework a video's motion. A video moves like a film when a camera travels through one world and every cut has a cause; it reads as slides when each scene is a layout that fills, holds and gets replaced. The recipes below are a vocabulary to mix, not a formula: pick the subject, camera language, transitions, palette and pacing from this video's own style and brief. Ops and fields: guide video and guide animation.

### 1. Treatment, before any op

Settle the brief first: who watches, where it plays, how long, and a must-have list (one line per object, move, fact or length it asks for). Use only the facts and numbers given; never infer a cause or distort a logo; after export, check every number on screen against the source.

A request of one sentence: pick the defaults and state them in the treatment instead of asking: social 10-20 s, promo 15-45 s, explainer 45-120 s; Douyin, Xiaohongshu, TikTok, Reels or Shorts mean vertical 9:16; sound on unless the user asks for silence. Never describe media you have not looked at: read the user's pictures and clips first.

Write six lines: the subject; the world it happens in; the carrier (one object or shape the eye follows across the cuts: a pan, a cursor, a drawn drop, a sun disc); the signature shot (the one move people remember); how the ending echoes the opening; what changes for the viewer (what they grasp or feel after it that the words alone would not give).

Four rules decide whether it reads as a film:
- **Film a subject, not a page.** Every shot names its subject (a drawn object, a cut-out, a pictogram, a product: one per video, the carrier) and its verb (flies, tips, fills, pours, stacks, spins). A shot without an acting subject is a slide.
- **No slide stacks.** One phrase of 1-5 words on screen at a time, at one size; supporting facts sit on the subject as a small tag. A headline with a subline only on the end card, and only while something there keeps moving.
- **Something turns** in at least half the shots: a tilted arrival, a tip, a spinning prop, a 2-4° roll of the camera group.
- **Cross, then land.** Travel crosses 40-70 % of the frame in one glide (linear for a stream or a conveyor); arrivals land with settle or reveal; overshoot only where an object lands.

### 2. Shot table, then lint it

One row per shot: time range in beats, the object (a noun you can point at, never "title" or "background"), what it does (a verb; "appears" and "fades in" are not verbs), the camera (hold, push, pull, lateral glide, dive, whip), the words on screen, the cause of the cut out, what to observe (what you watch for at normal speed to know the shot works; check each shot against it after design check). Lint:
- shots 1.5-4 s (warn over 6 s); a 20 s video has 6-10 shots, not 4 scenes;
- at least 3 kinds of camera move, never the same move on 3 shots in a row; neighbours differ in direction, light or geometry;
- at most a third of the shots led by text, and neither the first nor the last (the end card excepted);
- 3-5 kinds of transition, at most a third plain cuts, no fade or dissolve between two shots. An explainer or diagram video (one point proven by one diagram) follows guide video-explainer; built as a single shot, it is exempt from these shot rules.

Content right, motion still weak (rework these): a move in and out of equal size and length, so nothing lands; only a thumbnail or an icon moves while the frame stays a layout; the main action ends early and a slow push fills the rest of the shot.

Order of work: build the riskiest shot first as a sample, then a rough pass of the whole film, then polish. In the rough pass, ask of every shot what the rest of it does after its main action ends.

### 3. Beat map

With a library piece on the music lane, design read shows video.beats { bpm, beatsPerBar, firstBeat }: beat n is at firstBeat + n × 60000 / bpm ms on the video clock (subtract the scene's start for its own clock). Scene lengths are whole bars; cuts fall on a bar, landings on a beat. A move that must land on a hit starts 40-190 ms before it. Plan one acceleration (shots halving on the beat before the payoff) and one breath (a 0.3-0.75 s hold just before it). Give every step its absolute start with at.
Sound: put a hit on the moment of contact or settling, not where the move starts; take a move and its sound from one beat or event time, never two separate numbers; keep most actions silent, and check that no earlier accent steals the target hit.
Sound design: the timbre matches the material (paper, wood, metal, glass, water); a near-silence before a key moment lets it land; sound carries a cut (a pre-lap of the next shot's sound, or a tail across the cut); the instrument palette follows the style; the same sound on every hit reads as a machine gun, so vary each repeat with a sibling sound or a volume step, decided once by the hit's order, never at random per render (a sound clip has no pitch of its own).

### 4. Easing by role

In keyframes (addAnimation effect keyframes, params.kf), ease eases the segment that starts at that keyframe:
- reveal: an arrival, a long soft landing (350-650 ms for a main element, 120-220 ms for an accent);
- glide: the camera, anything travelling between two stops (900-1800 ms);
- leave: an exit or a push through something, 40-50 % shorter than the arrival;
- overshoot or spring-gentle: a small object landing (a dot, a pin, a cursor click), never a block of text, opacity or colour;
- linear: only where constant speed is the point (a ticker, a line drawing itself).
Mirror the eases at a cut (leave out of one shot, reveal into the next) so the speed matches.
Keyframes extras (every field, easing and param: guide keyframes): params.origin turns a lid, a sign or a seesaw about its hinge; an additive step (params.add, noise 4-8, noiseTurn 0.5-1) keeps a held subject or end card alive; a path with params.orient points a rocket or an arrow where it flies; spring(z,w), back(s) and elastic(n) only for the few landings that bounce.

### 5. Density

- One hero move per shot; secondary moves smaller and 100-200 ms later; at most a third of the elements in motion at once.
- Nothing stands still for more than 1.5 s. The end card holds at least 2 s after its last arrival and never freezes: the subject drifts 1-2 % or turns 1-3°, or the ground shifts, so nothing is still for more than about 1.2 s.
- A landed phrase stays still: no float, pulse or creep. Hold means the phrase holds while the subject keeps moving; the life comes from the subject, the camera or the world behind.

### 6. Transitions with a cause

- The camera is a group (groupElements) with keyframes; its children move as one. A dive pushes it into an object in the last 20-30 % of the shot with leave: for a group centred at (gx, gy) and a target centred at (cx, cy), the last keyframe has x = (gx - cx) × Z, y = (gy - cy) × Z, with Z large enough that the target covers the frame; the next shot starts on the target's colour or picture.
- An object of the shot grows past the frame, or a shape of the world (a page edge, a sail, a bar of the palette) crosses it, then a plain cut (setTransition none) on the beat.
- setTransition push, wipe, circle (an iris from the middle), zoom, cover or uncover, each where something on screen already moves that way. Use fade and dissolve only into the end card or not at all.
- A fast move is a blur: give its middle keyframe a blur of 8-16 px.
- Masks: an element's clipShape (circle [r,cx,cy], ellipse [rx,ry,cx,cy], polygon, inset with round, in % of its box) animates in keyframes; on a full-frame group holding the next shot, a circle growing from r 0 to 142 is an iris from any point, moving cx and cy slides a window, a slanted polygon is a split screen.
- Blend: screen for light leaks and glows, plus-lighter for additive light (overlapping beams and rays), multiply for duotones, overlay or soft-light for washes; on elements, never inside a clipped or animated group.

### 7. Type as motion

Three to seven words a shot, one line at a time. Names letter by letter, lines word by word, statements line by line, with text-rise, text-blur or text-pop (params.stagger about 24 ms a letter, 60-80 ms a word) or word-swap for a word that changes; vary the reveal through the video. Hold each line 0.5 s plus 0.3 s per word after it lands (Chinese, Japanese, Korean: 1.5 s plus 1 s per 4.5 characters). Words leave with the camera or by a quick exit, never by a fade after a hold.

Name every property a keyframes step animates in its first keyframe: one named later slides from rest from offset 0 instead of holding.

### 8. Photos and realism

- A photo is a place to enter, not a slide to zoom: push to the detail the words name, glide to reveal, or dive through a window or doorway in it. A slow zoom over the whole shot (Ken Burns) is texture, never the shot's idea.
- Keep a photo's scale under about 1.15 times its frame: library photos are 1536 px wide and go soft past it. Dive into a shape or a drawing, not into photo pixels.
- With a cut-out of the subject (a transparent picture aligned with its photo), stack photo, title, cut-out: the title sits behind the subject. Never move the cut-out more than 3-4 px against its own photo. A cut-out move must read as a design gesture, not a fake physical event: good are depth parallax with the camera, text behind the subject, a wipe or mask, a gentle breathe or pop, breaking out of the frame, a chosen collage or sticker look on a flat ground, a product on a clean ground; bad is a boat sailing or a person walking with no wake, bob, shadow or blur, a duplicate of the subject showing, a photo whose light or grain does not match, halos. Fake physics needs the user's footage or a drawn subject.
- One grade and grain for the whole film: setFilm (contrast 1.05-1.15, saturation 0.85-1.1, temperature ±0.1-0.3, vignette 0.2-0.4, grain 0.04-0.1, only over photos: on flat drawings it costs export time and file size for little), not filters photo by photo. Motion blur is on in the export: fast moves smear, so a whip needs no blur keyframes; setFilm sharp keeps text crisp. No crisp flat shape over a soft photo (draw it soft or leave it out). Heavy things move slowly; nothing rushes in faster than its weight.
- A drawn subject must look drawn by an illustrator, not a child, unless a naive style is the choice: name its style (editorial line art, technical or isometric at 45°/30°, naive), use at most three stroke weights (silhouette heaviest, details lightest), real proportions in one view, the two or three features that make each part recognisable, clean arcs and smooth curves (no lumpy circles), and draw silhouette first, details last.
- Be honest about text and photos: at best they make well-paced animated slides. Real motion comes from a subject that moves (a line drawing whose parts move or come apart with keyframes) or from real footage, so ask the user for footage when the subject has it.

### 9. The user's material

- **Footage** is the hero: give it the frame and keep type and shapes off its subject. Trim with setMediaClip (offset, rate, fades) and cut with splitElement; a clip plays by itself while it shows. A slot (design read: "(video slot, sample: …)" or "(empty video slot)") waits for the user's own material: fill it with updateElement src (their picture or video file), never another stand-in.
- **Lower third**: a bar and a name with a role, in the bottom third inside the safe area; the bar wipes in from the left (keyframes inset from [0, 100, 0, 0] to [0, 0, 0, 0], reveal, 400-500 ms), the words follow 120 ms later, all leave together in 250 ms; on screen 3-5 s.
- **Callout**: a ring or a short line pointing at one part of a picture or clip, with a label of a few words; one at a time, each gone before the next.
- **Captions**: setCaptions or addCaption, never typed into text boxes. The film must read with the sound off: nothing key is only heard, and narration always has captions.
- **Vertical (9:16)**: resize the video (resizeDocument), then recompose each shot for the tall frame; never crop the wide one.
- **Picture in picture**: the second clip or picture at a quarter of the frame's width, in a corner inside the safe area, with a corner radius and a thin border; it enters with the camera's direction.
- **Device frame**: a rounded rectangle a little larger than the screenshot, in a dark tone, the screenshot inside with a matching corner radius; both in one group so they move as one.

### 10. Recipe: a software demo

1. The screenshot fills most of the frame inside a camera group (with a device frame, optional). Each shot explains one area: the camera pushes to it (scale up to the screenshot's own pixels, at most 1.5 screen px per screenshot px), glide, then holds while the cursor works.
2. The cursor is a picture of a pointer inside the same group, so it stays on the screen while the camera moves: in the app, the SVG asset svg-cursor-arrow or svg-cursor-hand (search the SVG assets for cursor); anywhere else an image 32 × 43 px with one of these src values (the tip at 15 % across, 8 % down for the arrow; the fingertip at 44 %, 7 % for the hand):
   arrow: {arrowSrc}
   hand: {handSrc}
3. One keyframes step moves the cursor along its path: a glide between stops, a reveal into each target, a short hold (200-400 ms) before each click, never a straight constant-speed slide across the screen. At a click its scale dips to 0.85 and back in 150 ms.
4. Each click gets a ripple: a circle shape with an outline and no fill, centred on the tip, with keyframes from scale 0.2 and opacity 0, to opacity 1 at offset 0.05, to scale 2.4 and opacity 0 at the end (reveal, 500-600 ms), its at the click's time.
5. The interface reacts on the next frame (a menu opens, a value changes: a new picture or text shown with setElementTime), and a caption or a label of a few words names what just happened.

### 11. Recipes: a subject that acts

- **Travel**: x and y keys across 40-70 % of the frame with glide, turning 8-20° on the way; a follower (a tag, a shadow, a second part) takes the same keys 80-120 ms later and ends on an overshoot key.
- **Tilted arrival**: rotate from -8° to 0° with settle as it lands. **Tip**: a turn about a hinge, then back. **Spinning prop**: keyframes rotate 0 to 360 with linear over the shot.
- **Pivot**: a turn is about the element's centre. To turn about a hinge at (px, py) from the centre, add x = px - (px cos a - py sin a), y = py - (px sin a + py cos a) to each key, one key per 10-15° of turn; or put the element in a group centred on the hinge and turn the group.
- **Landing with overshoot**, keys only: scale 0, then 1.12 at 0.55, 0.97 at 0.75, 1 at the end.
- **Chart**: bars grow from one shared zero baseline to their exact values, the numbers shown; reveal a comparison one item at a time; the motion never changes what the proportions say.
- **Text as an object**: the one phrase rides with the subject or sits beside it; word-swap, text-rise or text-pop on that phrase; a camera rush over one giant word is a keyframed full-frame group.

design check reports motion problems for videos; read its findings before you call the video done. Then look at the frames, one per shot at its observe moment: read each cold first (what a stranger sees: the subject and its size, the brightest thing, what can be read), then compare it with the brief. Report each must-have with a time and what the frame shows there ("4.2 s: the kettle tips, about 40 % of the frame tall"), or FAIL when it is not seen. When you report, give each check as passed, failed or not_run: design check, the rendered frames you looked at, the exported MP4 watched and heard. Never call a check you did not run "looks good".
`

/**
 * The same guide for any tool (owner decision, 2026-11-18): the same sections, rules and
 * numbers, worded without GladOffice's op and field names or its check tools. A style's video
 * prompt for an outside AI ends with it (the styles site, the CLI and MCP `style_prompt`);
 * the in-app agent and `guide design video-motion` keep the op-named guide. Change both
 * together: `video-motion-guide.test.ts` holds them to the same headings and numbers.
 */
export const VIDEO_MOTION_NEUTRAL_SOURCE = `Motion for a video: read this before you make or rework a video's motion, whatever tool or code you animate with. A video moves like a film when a camera travels through one world and every cut has a cause; it reads as slides when each scene is a layout that fills, holds and gets replaced. The recipes below are a vocabulary to mix, not a formula: pick the subject, camera language, transitions, palette and pacing from this video's own style and brief.

### 1. Treatment, before you animate

Settle the brief first: who watches, where it plays, how long, and a must-have list (one line per object, move, fact or length it asks for). Use only the facts and numbers given; never infer a cause or distort a logo; after export, check every number on screen against the source.

A request of one sentence: pick the defaults and state them in the treatment instead of asking: social 10-20 s, promo 15-45 s, explainer 45-120 s; Douyin, Xiaohongshu, TikTok, Reels or Shorts mean vertical 9:16; sound on unless the user asks for silence. Never describe media you have not looked at: read the user's pictures and clips first.

Write six lines: the subject; the world it happens in; the carrier (one object or shape the eye follows across the cuts: a pan, a cursor, a drawn drop, a sun disc); the signature shot (the one move people remember); how the ending echoes the opening; what changes for the viewer (what they grasp or feel after it that the words alone would not give).

Four rules decide whether it reads as a film:
- **Film a subject, not a page.** Every shot names its subject (a drawn object, a cut-out, a pictogram, a product: one per video, the carrier) and its verb (flies, tips, fills, pours, stacks, spins). A shot without an acting subject is a slide.
- **No slide stacks.** One phrase of 1-5 words on screen at a time, at one size; supporting facts sit on the subject as a small tag. A headline with a subline only on the end card, and only while something there keeps moving.
- **Something turns** in at least half the shots: a tilted arrival, a tip, a spinning prop, a 2-4° roll of the camera.
- **Cross, then land.** Travel crosses 40-70 % of the frame in one glide (linear for a stream or a conveyor); arrivals land with a soft ease-out; overshoot only where an object lands.

### 2. Shot table, then lint it

One row per shot: time range in beats, the object (a noun you can point at, never "title" or "background"), what it does (a verb; "appears" and "fades in" are not verbs), the camera (hold, push, pull, lateral glide, dive, whip), the words on screen, the cause of the cut out, what to observe (what you watch for at normal speed to know the shot works; check each shot against it once the film plays). Lint:
- shots 1.5-4 s (warn over 6 s); a 20 s video has 6-10 shots, not 4 scenes;
- at least 3 kinds of camera move, never the same move on 3 shots in a row; neighbours differ in direction, light or geometry;
- at most a third of the shots led by text, and neither the first nor the last (the end card excepted);
- 3-5 kinds of transition, at most a third plain cuts, no cross-fade or dissolve between two shots.

Content right, motion still weak (rework these): a move in and out of equal size and length, so nothing lands; only a thumbnail or an icon moves while the frame stays a layout; the main action ends early and a slow push fills the rest of the shot.

Order of work: build the riskiest shot first as a sample, then a rough pass of the whole film, then polish. In the rough pass, ask of every shot what the rest of it does after its main action ends.

### 3. Beat map

With music, find its tempo (bpm), its beats per bar and the time of its first beat: beat n is at firstBeat + n × 60000 / bpm ms on the video's clock (subtract a scene's start for its own clock). Scene lengths are whole bars; cuts fall on a bar, landings on a beat. A move that must land on a hit starts 40-190 ms before it. Plan one acceleration (shots halving on the beat before the payoff) and one breath (a 0.3-0.75 s hold just before it). Give every move its absolute start time from the beat map.
Sound: put a hit on the moment of contact or settling, not where the move starts; take a move and its sound from one beat or event time, never two separate numbers; keep most actions silent, and check that no earlier accent steals the target hit.
Sound design: the timbre matches the material (paper, wood, metal, glass, water); a near-silence before a key moment lets it land; sound carries a cut (a pre-lap of the next shot's sound, or a tail across the cut); the instrument palette follows the style; the same sound on every hit reads as a machine gun, so vary each repeat with a sibling sound or a volume step, decided once by the hit's order, never at random per render.

### 4. Easing by role

Ease each segment of a move by its role (in most tools the easing on a keyframe eases the segment that starts there):
- ease-out: an arrival, a long soft landing (350-650 ms for a main element, 120-220 ms for an accent);
- ease-in-out: the camera, anything travelling between two stops (900-1800 ms);
- ease-in: an exit or a push through something, 40-50 % shorter than the arrival;
- a slight overshoot or a gentle spring: a small object landing (a dot, a pin, a cursor click), never a block of text, opacity or colour;
- linear: only where constant speed is the point (a ticker, a line drawing itself).
Mirror the eases at a cut (ease-in out of one shot, ease-out into the next) so the speed matches.
More: turn a lid, a sign or a seesaw about its hinge (put the transform origin there); a small noise added on top (4-8 px, 0.5-1° of turn) keeps a held subject or end card alive; something flying along a path turns to point where it flies (a rocket, an arrow); spring, back and elastic easings only for the few landings that bounce.

### 5. Density

- One hero move per shot; secondary moves smaller and 100-200 ms later; at most a third of the elements in motion at once.
- Nothing stands still for more than 1.5 s. The end card holds at least 2 s after its last arrival and never freezes: the subject drifts 1-2 % or turns 1-3°, or the ground shifts, so nothing is still for more than about 1.2 s.
- A landed phrase stays still: no float, pulse or creep. Hold means the phrase holds while the subject keeps moving; the life comes from the subject, the camera or the world behind.

### 6. Transitions with a cause

- The camera is a group that holds the whole shot and moves as one. A dive pushes it into an object in the last 20-30 % of the shot with an ease-in: for a group centred at (gx, gy), scaled by Z about its centre, and a target centred at (cx, cy), the last keyframe moves it by x = (gx - cx) × Z, y = (gy - cy) × Z, with Z large enough that the target covers the frame; the next shot starts on the target's colour or picture.
- An object of the shot grows past the frame, or a shape of the world (a page edge, a sail, a bar of the palette) crosses it, then a hard cut on the beat.
- Push, wipe, iris (a circle opening from the middle), zoom, cover or uncover transitions, each where something on screen already moves that way. Use a cross-fade or dissolve only into the end card or not at all.
- A fast move is a blur: give its middle keyframe a blur of 8-16 px.
- Masks: an animated clip shape (a circle, an ellipse, a polygon, a rounded inset, in % of the element's box); on a full-frame group holding the next shot, a circle growing from radius 0 to 142 % is an iris from any point, moving its centre slides a window, a slanted polygon is a split screen.
- Blend: screen for light leaks and glows, multiply for duotones, overlay or soft-light for washes.

### 7. Type as motion

Three to seven words a shot, one line at a time. Names letter by letter, lines word by word, statements line by line, each unit rising, blurring in or popping in turn (about 24 ms a letter, 60-80 ms a word), or a swap for a word that changes; vary the reveal through the video. Hold each line 0.5 s plus 0.3 s per word after it lands (Chinese, Japanese, Korean: 1.5 s plus 1 s per 4.5 characters). Words leave with the camera or by a quick exit, never by a fade after a hold.

Give every property a move animates a value in its first keyframe: one that first appears later slides from its rest value from the start (offset 0) instead of holding.

### 8. Photos and realism

- A photo is a place to enter, not a slide to zoom: push to the detail the words name, glide to reveal, or dive through a window or doorway in it. A slow zoom over the whole shot (Ken Burns) is texture, never the shot's idea.
- Keep a photo's scale under about 1.15 times its frame: a photo about 1536 px wide goes soft past it. Dive into a shape or a drawing, not into photo pixels.
- With a cut-out of the subject (a transparent picture aligned with its photo), stack photo, title, cut-out: the title sits behind the subject. Never move the cut-out more than 3-4 px against its own photo. A cut-out move must read as a design gesture, not a fake physical event: good are depth parallax with the camera, text behind the subject, a wipe or mask, a gentle breathe or pop, breaking out of the frame, a chosen collage or sticker look on a flat ground, a product on a clean ground; bad is a boat sailing or a person walking with no wake, bob, shadow or blur, a duplicate of the subject showing, a photo whose light or grain does not match, halos. Fake physics needs the user's footage or a drawn subject.
- One grade and grain for the whole film (contrast 1.05-1.15, saturation 0.85-1.1, temperature ±0.1-0.3, vignette 0.2-0.4, grain 0.04-0.1, only over photos: on flat drawings it costs export time and file size for little), not filters photo by photo. Export with motion blur where you can: fast moves smear, so a whip needs no blur keyframes; keep text out of the grade and the blur so it stays crisp. No crisp flat shape over a soft photo (draw it soft or leave it out). Heavy things move slowly; nothing rushes in faster than its weight.
- A drawn subject must look drawn by an illustrator, not a child, unless a naive style is the choice: name its style (editorial line art, technical or isometric at 45°/30°, naive), use at most three stroke weights (silhouette heaviest, details lightest), real proportions in one view, the two or three features that make each part recognisable, clean arcs and smooth curves (no lumpy circles), and draw silhouette first, details last.
- Be honest about text and photos: at best they make well-paced animated slides. Real motion comes from a subject that moves (a line drawing whose parts move or come apart) or from real footage, so ask the user for footage when the subject has it.

### 9. The user's material

- **Footage** is the hero: give it the frame and keep type and shapes off its subject. Trim it (in point, speed, fades) and cut it into shots; a clip plays by itself while it shows. A place left for the user's own picture or clip gets their material, never another stand-in.
- **Lower third**: a bar and a name with a role, in the bottom third inside the safe area; the bar wipes in from the left (an inset clip, top, right, bottom, left in %, from [0, 100, 0, 0] to [0, 0, 0, 0], ease-out, 400-500 ms), the words follow 120 ms later, all leave together in 250 ms; on screen 3-5 s.
- **Callout**: a ring or a short line pointing at one part of a picture or clip, with a label of a few words; one at a time, each gone before the next.
- **Captions**: real captions (a subtitle track or the tool's captions), never typed into text boxes. The film must read with the sound off: nothing key is only heard, and narration always has captions.
- **Vertical (9:16)**: make the video vertical, then recompose each shot for the tall frame; never crop the wide one.
- **Picture in picture**: the second clip or picture at a quarter of the frame's width, in a corner inside the safe area, with a corner radius and a thin border; it enters with the camera's direction.
- **Device frame**: a rounded rectangle a little larger than the screenshot, in a dark tone, the screenshot inside with a matching corner radius; both in one group so they move as one.

### 10. Recipe: a software demo

1. The screenshot fills most of the frame inside a camera group (with a device frame, optional). Each shot explains one area: the camera pushes to it (scale up to the screenshot's own pixels, at most 1.5 screen px per screenshot px), glide, then holds while the cursor works.
2. The cursor is a picture of a pointer inside the same group, so it stays on the screen while the camera moves: an image 32 × 43 px with one of these src values (the tip at 15 % across, 8 % down for the arrow; the fingertip at 44 %, 7 % for the hand):
   arrow: {arrowSrc}
   hand: {handSrc}
3. One animation moves the cursor along its path: an ease-in-out glide between stops, an ease-out into each target, a short hold (200-400 ms) before each click, never a straight constant-speed slide across the screen. At a click its scale dips to 0.85 and back in 150 ms.
4. Each click gets a ripple: a circle with an outline and no fill, centred on the tip, with keyframes from scale 0.2 and opacity 0, to opacity 1 at offset 0.05, to scale 2.4 and opacity 0 at the end (ease-out, 500-600 ms), starting at the click's time.
5. The interface reacts on the next frame (a menu opens, a value changes: a new picture or text appears at that moment), and a caption or a label of a few words names what just happened.

### 11. Recipes: a subject that acts

- **Travel**: x and y keyframes across 40-70 % of the frame with an ease-in-out glide, turning 8-20° on the way; a follower (a tag, a shadow, a second part) takes the same keyframes 80-120 ms later and ends on an overshoot.
- **Tilted arrival**: rotate from -8° to 0° with an ease-out as it lands. **Tip**: a turn about a hinge, then back. **Spinning prop**: rotate 0 to 360 linearly over the shot.
- **Pivot**: a turn is about the element's centre. To turn about a hinge at (px, py) from the centre, add x = px - (px cos a - py sin a), y = py - (px sin a + py cos a) to each keyframe, one keyframe per 10-15° of turn; or put the element in a group centred on the hinge and turn the group.
- **Landing with overshoot**, keyframes only: scale 0, then 1.12 at 0.55, 0.97 at 0.75, 1 at the end.
- **Chart**: bars grow from one shared zero baseline to their exact values, the numbers shown; reveal a comparison one item at a time; the motion never changes what the proportions say.
- **Text as an object**: the one phrase rides with the subject or sits beside it; a swap, rise or pop on that phrase; a camera rush over one giant word is a full-frame group moving past it.

Check the film before you call it done: look for the motion problems above, then at the frames, one per shot at its observe moment: read each cold first (what a stranger sees: the subject and its size, the brightest thing, what can be read), then compare it with the brief. Report each must-have with a time and what the frame shows there ("4.2 s: the kettle tips, about 40 % of the frame tall"), or FAIL when it is not seen. When you report, give each check as passed, failed or not_run: your checks of the motion, the rendered frames you looked at, the exported MP4 watched and heard. Never call a check you did not run "looks good".
`

/**
 * The light field recipes (docs/spec/video.md, 14): each one the ops of one shot, as the
 * guide prints them. Numbers to tune after looking at frames; `video-motion-guide.test.ts`
 * applies each recipe as given.
 */
export const LIGHT_FIELD_RECIPES = {
  /** a point, a hair line, then silk: reveal, then amp, spread and phase spread over 1.85 s, a glow flaring at the start (scene #070a1c) */
  silk: [
    {
      op: 'addLightField',
      page: 0,
      id: 'silk',
      field: {
        seed: 8080,
        layers: [
          {
            kind: 'strands',
            form: 'ribbon',
            count: 120,
            points: 220,
            reveal: 0,
            amp: 0,
            spread: 0,
            phaseSpread: 0,
            twist: 2.1,
            turn: 31.5,
            rx: 180,
          },
          { kind: 'glow', size: 120, alpha: 0, colors: ['#d2e8ff'] },
        ],
        keys: {
          'layers.0.amp': [
            { at: 550, value: 0, ease: 'settle' },
            { at: 1850, value: 215 },
          ],
          'layers.0.spread': [
            { at: 550, value: 0, ease: 'settle' },
            { at: 1850, value: 300 },
          ],
          'layers.0.phaseSpread': [
            { at: 550, value: 0, ease: 'settle' },
            { at: 1850, value: 5.2 },
          ],
          'layers.1.alpha': [
            { at: 150, value: 0 },
            { at: 220, value: 1.6, ease: 'settle' },
            { at: 700, value: 0.9, ease: 'glide' },
            { at: 1500, value: 0.03 },
          ],
          'layers.1.size': [
            { at: 150, value: 110 },
            { at: 700, value: 95 },
          ],
        },
      },
    },
    {
      op: 'keyLightField',
      id: 'silk',
      path: 'layers.0.reveal',
      keys: [
        { at: 300, value: 0, ease: 'reveal' },
        { at: 900, value: 1 },
      ],
    },
  ],
  /** depth of field: a silk ribbon turned so one end is near, the focus pulled from its near end to its far end (scene #070a1c) */
  rack: [
    {
      op: 'addLightField',
      page: 0,
      id: 'rack',
      field: {
        seed: 8080,
        camera: { aperture: 30 },
        layers: [
          {
            kind: 'strands',
            form: 'ribbon',
            amp: 215,
            spread: 300,
            phaseSpread: 5.2,
            twist: 2.1,
            turn: 31.5,
            rx: 180,
            ry: 35,
          },
        ],
      },
    },
    {
      op: 'keyLightField',
      id: 'rack',
      path: 'camera.focus',
      keys: [
        { at: 200, value: 900, ease: 'glide' },
        { at: 1800, value: 2200 },
      ],
    },
  ],
  /** the silk ribbon's next shot: it turns end on into a vortex, twists, the camera flies down it (z with its target tz, or it turns round), then all converges to a point and flares (scene #070a1c) */
  tunnel: [
    {
      op: 'addLightField',
      page: 0,
      id: 'tunnel',
      field: {
        seed: 8080,
        camera: { roll: -3 },
        layers: [
          {
            kind: 'strands',
            form: 'ribbon',
            count: 120,
            points: 220,
            reveal: 1,
            amp: 215,
            spread: 300,
            phaseSpread: 5.2,
            twist: 2.1,
            turn: 31.5,
            rx: 180,
            ry: 11.5,
          },
          { kind: 'glow', size: 95, alpha: 0.03, colors: ['#d2e8ff'] },
        ],
        keys: {
          'layers.0.ry': [
            { at: 0, value: 11.5, ease: 'glide' },
            { at: 2230, value: 88.7 },
          ],
          'layers.0.twist': [
            { at: 0, value: 2.1, ease: 'glide' },
            { at: 2230, value: 7.9 },
          ],
          'layers.0.phase': [
            { at: 0, value: 0, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2230, value: 3.4 },
          ],
          'layers.0.spin': [
            { at: 0, value: 0, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2230, value: 2.8 },
          ],
          'layers.0.amp': [
            { at: 0, value: 215, ease: 'glide' },
            { at: 2230, value: 43, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 0 },
          ],
          'layers.0.spread': [
            { at: 0, value: 300, ease: 'glide' },
            { at: 2230, value: 810, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 0 },
          ],
          'layers.0.phaseSpread': [
            { at: 0, value: 5.2, ease: 'glide' },
            { at: 2230, value: 1.04 },
          ],
          'camera.tz': [
            { at: 0, value: 0, ease: 'leave' },
            { at: 2230, value: -1700 },
          ],
          'camera.roll': [
            { at: 0, value: -3, ease: 'leave' },
            { at: 2230, value: -54 },
          ],
          exposure: [
            { at: 0, value: 1, ease: 'glide' },
            { at: 2230, value: 1.75, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 3.4 },
          ],
          bloom: [
            { at: 0, value: 1, ease: 'glide' },
            { at: 2230, value: 1.5, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 2.3 },
          ],
          'layers.1.alpha': [
            { at: 2230, value: 0.03, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 1.6 },
          ],
          'layers.1.size': [
            { at: 2230, value: 360, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2450, value: 190 },
          ],
        },
      },
    },
    {
      op: 'keyLightField',
      id: 'tunnel',
      path: 'camera.z',
      keys: [
        { at: 0, value: 1400, ease: 'leave' },
        { at: 2230, value: -300 },
      ],
    },
  ],
  /** rings round a glowing core in a dust shell, the camera going round at 1900; the rings gather, the light dips to black, a white flash, the rings blast apart and re-forge in blue as a crack of light opens (scene #030406) */
  orbit: [
    {
      op: 'addLightField',
      page: 0,
      id: 'orbit',
      field: {
        seed: 7,
        bloom: 0.9,
        camera: { y: 150, z: 1900, fov: 38 },
        layers: [
          {
            kind: 'strands',
            form: 'rings',
            count: 75,
            points: 128,
            radius: 400,
            spread: 0.56,
            tilt: 62,
            rx: 88,
            width: 0.8,
            alpha: 0.22,
            colors: ['#ff9a3c', '#ffc27a', '#ffe9c8'],
          },
          {
            kind: 'strands',
            form: 'rings',
            count: 75,
            points: 128,
            radius: 400,
            spread: 0.56,
            tilt: 62,
            rx: 88,
            width: 0.8,
            alpha: 0,
            colors: ['#4fb4ff', '#9fd4ff', '#e8f4ff'],
          },
          { kind: 'glow', size: 45, alpha: 0.6, colors: ['#ffb35c'] },
          { kind: 'glow', size: 40, alpha: 0, colors: ['#8fd0ff'] },
          {
            kind: 'dust',
            shape: 'shell',
            count: 2000,
            radius: 410,
            spread: 0.25,
            size: 1.2,
            alpha: 0.28,
            twinkle: 0.6,
            turn: 8,
            rx: 88,
            colors: ['#ffd29a', '#cfe6ff'],
          },
          {
            kind: 'strands',
            form: 'ribbon',
            count: 6,
            points: 60,
            length: 330,
            amp: 3,
            freq: 9,
            spread: 10,
            flow: 12,
            rz: 90,
            width: 3,
            alpha: 0,
            reveal: 0,
            colors: ['#ff8a2a', '#fff6ea'],
          },
        ],
        keys: {
          exposure: [
            { at: 0, value: 1 },
            { at: 4790, value: 1 },
            { at: 4800, value: 0 },
            { at: 4950, value: 0 },
            { at: 4951, value: 1 },
          ],
          'layers.0.gather': [
            { at: 4300, value: 0, ease: 'glide' },
            { at: 4800, value: 0.26 },
            { at: 4950, value: 0.38 },
          ],
          'layers.0.blast': [
            { at: 4950, value: 0 },
            { at: 4955, value: 520, ease: 'settle' },
            { at: 5700, value: 160 },
          ],
          'layers.0.alpha': [
            { at: 5060, value: 0.22, ease: 'glide' },
            { at: 5660, value: 0 },
          ],
          'layers.1.alpha': [
            { at: 5020, value: 0, ease: 'glide' },
            { at: 5750, value: 0.26 },
          ],
          'layers.1.reveal': [
            { at: 5000, value: 0.62, ease: 'glide' },
            { at: 5700, value: 1 },
            { at: 8000, value: 1.05 },
          ],
          'layers.2.alpha': [
            { at: 0, value: 0.55, ease: 'glide' },
            { at: 3000, value: 0.6, ease: 'glide' },
            { at: 4700, value: 1.1 },
            { at: 5300, value: 0.9, ease: 'glide' },
            { at: 6400, value: 0 },
          ],
          'layers.3.alpha': [
            { at: 5300, value: 0, ease: 'glide' },
            { at: 6400, value: 0.9 },
          ],
          'layers.4.blast': [
            { at: 4950, value: 0 },
            { at: 4955, value: 300, ease: 'settle' },
            { at: 5800, value: 60 },
          ],
          'layers.5.alpha': [
            { at: 4950, value: 0, ease: 'settle' },
            { at: 5050, value: 2.5 },
            { at: 5850, value: 2.5, ease: 'glide' },
            { at: 6600, value: 0 },
          ],
          'layers.5.reveal': [
            { at: 4950, value: 0, ease: 'reveal' },
            { at: 5400, value: 1 },
          ],
          flash: [
            { at: 4950, value: 0 },
            { at: 4955, value: 1, ease: 'settle' },
            { at: 5150, value: 0.06, ease: 'settle' },
            { at: 5400, value: 0 },
          ],
          bloom: [
            { at: 4900, value: 0.9 },
            { at: 4955, value: 2.4, ease: 'settle' },
            { at: 5600, value: 0.9 },
          ],
          'layers.0.spin': [
            { at: 0, value: 0 },
            { at: 8000, value: 3.06 },
          ],
          'layers.1.spin': [
            { at: 0, value: 0 },
            { at: 8000, value: 3.06 },
          ],
          'camera.x': [
            { at: 0, value: 0, ease: 'settle' },
            { at: 3000, value: 1900, ease: 'leave' },
            { at: 5000, value: 0, ease: 'settle' },
            { at: 7000, value: -1900 },
          ],
        },
      },
    },
    {
      op: 'keyLightField',
      id: 'orbit',
      path: 'camera.z',
      keys: [
        { at: 0, value: 1900, ease: 'leave' },
        { at: 3000, value: 0, ease: 'settle' },
        { at: 5000, value: -1900, ease: 'leave' },
        { at: 7000, value: 0 },
      ],
    },
  ],
  /** film 01's wireframe rush: a pinhole, the grid tube unfolding from a dot, rings rushing past on the camera's speed curve (phase), then squeezed to a slit (scene #000000) */
  grid: [
    {
      op: 'addLightField',
      page: 0,
      id: 'grid',
      field: {
        seed: 1,
        bloom: 1,
        camera: { z: 0, tz: -1000, fov: 62 },
        layers: [
          {
            kind: 'strands',
            form: 'grid',
            count: 68,
            points: 29,
            spread: 640,
            radius: 360,
            length: 2680,
            freq: 3.36,
            z: -2920,
            reveal: 0,
            alpha: 0,
            width: 1.5,
            colors: ['#93b47b', '#b5cfa2', '#e0ead7'],
          },
          { kind: 'glow', z: -1000, size: 60, alpha: 0, colors: ['#e0ead7'] },
        ],
        keys: {
          'layers.0.reveal': [
            { at: 1000, value: 0.012, ease: 'cubic-bezier(0.215,0.61,0.355,1)' },
            { at: 3600, value: 1 },
          ],
          'layers.0.alpha': [
            { at: 980, value: 0 },
            { at: 1050, value: 0.8 },
            { at: 5000, value: 0.8, ease: 'cubic-bezier(0.645,0.045,0.355,1)' },
            { at: 6500, value: 0.3 },
          ],
          'layers.0.spread': [
            { at: 5000, value: 640, ease: 'cubic-bezier(0.645,0.045,0.355,1)' },
            { at: 6500, value: 64 },
          ],
          'layers.1.alpha': [
            { at: 500, value: 0 },
            { at: 1000, value: 0.9, ease: 'cubic-bezier(0.5,0,0.75,0)' },
            { at: 1900, value: 0 },
          ],
          'layers.1.size': [
            { at: 500, value: 40 },
            { at: 1000, value: 70 },
          ],
        },
      },
    },
    {
      op: 'keyLightField',
      id: 'grid',
      path: 'layers.0.phase',
      keys: [
        { at: 1000, value: 0, ease: 'cubic-bezier(0.45,0,0.6,0.2)' },
        { at: 3600, value: 3250, ease: 'cubic-bezier(0.33,0.3,0.67,0.63)' },
        { at: 5000, value: 7205 },
        { at: 6000, value: 10355, ease: 'cubic-bezier(0.33,0.36,0.67,0.72)' },
        { at: 6500, value: 11802 },
      ],
    },
  ],
  /** film 04: a word blown into specks by a wind front, riding a flow, landing left to right on a new word (night #04060e behind; the old text clipped away by the front) */
  word: [
    {
      op: 'addLightField',
      page: 0,
      id: 'word',
      field: {
        seed: 404,
        bloom: 0.55,
        layers: [
          {
            kind: 'dust',
            count: 30000,
            from: { text: 'NORTHWIND', font: 'Inter', weight: 700, size: 252, tracking: 4 },
            to: { text: 'HALCYON', font: 'Inter', weight: 600, size: 190, tracking: 54 },
            y: 42,
            colors: ['#78d6ff', '#76a0ff', '#b88aff', '#ff8cba', '#ffc47c'],
            size: 1.3,
            alpha: 0.5,
            twinkle: 0.15,
            curl: 380,
            curlScale: 600,
            swirl: -420,
            radius: 380,
            scatter: 120,
            trail: 0.12,
            stagger: 0.5,
            spiral: 1.5,
          },
        ],
        keys: {
          'layers.0.front': [
            { at: 2000, value: -1100 },
            { at: 3550, value: 1100 },
          ],
          'layers.0.wind': [
            { at: 1900, value: 0, ease: 'cubic-bezier(0.42,0,1,1)' },
            { at: 2800, value: 1 },
            { at: 4400, value: 1, ease: 'cubic-bezier(0.42,0,0.58,1)' },
            { at: 6600, value: 0.12 },
          ],
          'layers.0.alpha': [
            { at: 5600, value: 0.5 },
            { at: 7000, value: 0.8 },
          ],
        },
      },
    },
    {
      op: 'keyLightField',
      id: 'word',
      path: 'layers.0.converge',
      keys: [
        { at: 4300, value: 0, ease: 'cubic-bezier(0.3,0,0.8,0.8)' },
        { at: 7000, value: 1 },
      ],
    },
  ],
}

const recipe = (ops: readonly object[]) => ops.map((op) => JSON.stringify(op)).join(' then ')

/** the guide's light field section (GladOffice's own element: not in the tool-neutral twin) */
export const LIGHT_FIELDS_SECTION = `
### Light fields

- **When**: a light field (addLightField) is glowing strands, dust and glows in 3D for a hero or abstract shot: light, energy, a logo reveal's lead-in, the bed a title lands on. Never behind text that must be read (the text comes after it calms, or beside it); one per scene; keep strands × points (count × points over its strands layers) at most about 30 000 so the export stays fast (about 0.5 s a 1080p frame; a field is capped at 60 000 points, about 1 s a frame). Strands flow by themselves, so a held field still moves.
- **Keys and clock**: keys are by path (layers.0.reveal, camera.z, exposure, flash) in ms on the element's clock, which starts at its time start (setElementTime) or its group's; between two keys the number eases with the first key's ease, outside them it holds. keyLightField replaces one path's keys (null removes them); setLightField replaces the fields given (camera merges).
- **Silk ribbon** (a point, a hair line, then silk over 1.85 s; the scene's background #070a1c): ${recipe(LIGHT_FIELD_RECIPES.silk)}
- **Vortex and tunnel fly-through** (the silk's next shot: it turns end on, twists, the camera flies down it, its target tz moving with z or it turns round, then all converges to a point and flares; #070a1c): ${recipe(LIGHT_FIELD_RECIPES.tunnel)}
- **Wireframe grid rush** (film 01: a pinhole at 0.5 s, the grid unfolds from a dot over 2.6 s, rings rush past as phase follows the camera's speed curve, 0 to 3150 units a second, then the tube squeezes to a slit over 1.5 s with alpha down to 0.375 of itself; #000000): ${recipe(LIGHT_FIELD_RECIPES.grid)}
- **Ink on a pale ground**: a field on paper (#f3f0ea) or a light page takes blend ink (normal-over, alpha at most 0.6, no bloom; light would wash pale colours to white): setLightField {"blend":"ink","background":"#f3f0ea"} with mid tints (#6a68c8, #8f80d8, #aa94dc, #cec0f0), alpha 0.5-0.6 and width 3-4 for glass fibres.
- **Orbit field, collapse, white flash, ring** (rings round a glowing core in a dust shell, the camera going round; they gather, the light dips to black, a white flash, the rings blast apart and re-forge in blue as a crack of light opens; #030406): ${recipe(LIGHT_FIELD_RECIPES.orbit)}
- **Rack focus** (depth of field: camera aperture, the blur in px of light far behind the focus, 0 all sharp; camera focus, the distance in focus, keyed from the near end to the far one; nearer light blurs more, dust out of focus turns to soft round bokeh; 20 to 40 for a macro look, at most about 1.5 times the frame's cost; #070a1c): ${recipe(LIGHT_FIELD_RECIPES.rack)}
- **Word to word through a wind** (dust sampled from the old word: a wind \`front\` keyed left to right releases it into a curl flow round a clockwise \`swirl\`, \`scatter\` turns it to cloud, \`trail\` streaks it; \`converge\` lands it on the new word left to right by \`stagger\`, turning \`spiral\`; \`from\`/\`to\` take a text in a font the document has or a picture data URL; the old text is a text element whose clip follows the front, the night a rect wiped in with it; ≤30 000 specks, about 0.1 s a 1080p frame): ${recipe(LIGHT_FIELD_RECIPES.word)}
`

/** a text of the guide, English or translated, with its pointer pictures in place */
export const withPointers = (text: string) =>
  text.replace(/\{arrowSrc\}/g, ARROW_POINTER_SRC).replace(/\{handSrc\}/g, HAND_POINTER_SRC)

export const VIDEO_MOTION_GUIDE = withPointers(VIDEO_MOTION_SOURCE) + LIGHT_FIELDS_SECTION
/** the tool-neutral guide with its pointer pictures in place */
export const VIDEO_MOTION_NEUTRAL = withPointers(VIDEO_MOTION_NEUTRAL_SOURCE)
