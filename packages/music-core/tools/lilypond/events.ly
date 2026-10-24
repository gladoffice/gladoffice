% SPDX-License-Identifier: Apache-2.0
%
% GladOffice event recorder for LilyPond sources (docs/spec/music.md,
% "LilyPond sources").  Loaded with -dinclude-settings=events.ly before the
% source file; the source itself is never edited.  It adds performers to the
% MIDI contexts, so it records exactly the music of each score that LilyPond
% turns into MIDI, as one tab-separated line per event with exact rational
% moments.  The output path comes from `gladoffice-events-file' (defined in the
% guile-user module with -e on the command line) or the GLADOFFICE_LY_EVENTS environment variable.
%
% Line layout: KIND <tab> MAIN <tab> GRACE <tab> STAFF <tab> VOICE <tab> key=value ...
% MAIN and GRACE are moments in whole notes as num/den.  STAFF and VOICE are
% serial context ids (empty for score-level lines).  Exceptions, without a
% moment: `score N`, `context ID TYPE NAME PARENT` and `staff ID key=value ...`.

\version "2.24.0"

#(define glad-out
   (let* ((given (module-variable (resolve-module '(guile-user)) 'gladoffice-events-file))
          (path (if given (variable-ref given) (getenv "GLADOFFICE_LY_EVENTS"))))
     (if (and (string? path) (not (string-null? path)))
         (open-output-file path)
         (current-error-port))))

#(define glad-score-count 0)
#(define glad-ids (make-hash-table))
#(define glad-next-id 0)
#(define glad-staff-seen (make-hash-table))

#(define (glad-clean s)
   (list->string
    (map (lambda (c) (if (memv c '(#\tab #\newline #\return)) #\space c))
         (string->list s))))

#(define (glad-text x)
   (cond ((string? x) x)
         ((symbol? x) (symbol->string x))
         ((markup? x) (markup->string x))
         ((not x) "")
         (else (format #f "~a" x))))

#(define (glad-rat r)
   (format #f "~a/~a" (numerator r) (denominator r)))

#(define (glad-line fields)
   (display (string-join (map glad-clean fields) "\t") glad-out)
   (newline glad-out))

#(define (glad-context-id ctx)
   (if (not ctx)
       ""
       (or (hashq-ref glad-ids ctx)
           (let ((id (begin (set! glad-next-id (1+ glad-next-id))
                            (format #f "~a~a" (ly:context-name ctx) glad-next-id)))
                 (parent (ly:context-parent ctx)))
             (hashq-set! glad-ids ctx id)
             (let ((parent-id (if parent (glad-context-id parent) "")))
               (glad-line (list "context" id (symbol->string (ly:context-name ctx))
                                (ly:context-id ctx) parent-id)))
             id))))

% A property set in this very context, not inherited from an outer one.
#(define (glad-own ctx sym)
   (if (eq? (ly:context-property-where-defined ctx sym) ctx)
       (ly:context-property ctx sym #f)
       #f))

#(define (glad-pitch p)
   (format #f "~a/~a/~a" (ly:pitch-octave p) (ly:pitch-notename p)
           (glad-rat (ly:pitch-alteration p))))

% The staff a voice-level context sits in now (after any \change Staff),
% reported once per change of its names or transposition.
#(define (glad-staff ctx)
   (let* ((staff (or (ly:context-find ctx 'Staff) ctx))
          (id (glad-context-id staff))
          (group (ly:context-parent staff))
          (group (and group (not (eq? (ly:context-name group) 'Score)) group))
          (trans (ly:context-property ctx 'instrumentTransposition #f))
          (info (list (glad-text (glad-own staff 'instrumentName))
                      (glad-text (glad-own staff 'shortInstrumentName))
                      (glad-text (ly:context-property staff 'midiInstrument #f))
                      (glad-context-id group)
                      (if group (glad-text (glad-own group 'instrumentName)) "")
                      (if (ly:pitch? trans)
                          (format #f "~a/~a" (ly:pitch-steps trans) (ly:pitch-semitones trans))
                          "")
                      (let ((glyph (ly:context-property staff 'clefGlyph #f)))
                        (if (string? glyph)
                            (format #f "~a/~a/~a" glyph
                                    (ly:context-property staff 'clefPosition 0)
                                    (ly:context-property staff 'clefTransposition 0))
                            "")))))
     (if (not (equal? info (hashq-ref glad-staff-seen staff)))
         (begin
          (hashq-set! glad-staff-seen staff info)
          (glad-line (list "staff" id
                           (string-append "name=" (list-ref info 0))
                           (string-append "short=" (list-ref info 1))
                           (string-append "midi=" (list-ref info 2))
                           (string-append "group=" (list-ref info 3))
                           (string-append "groupname=" (list-ref info 4))
                           (string-append "trans=" (list-ref info 5))
                           (string-append "clef=" (list-ref info 6))))))
     id))

#(define (glad-event ctx kind fields)
   (let ((now (ly:context-current-moment ctx)))
     (glad-line (append (list kind
                              (glad-rat (ly:moment-main now))
                              (glad-rat (ly:moment-grace now))
                              (glad-staff ctx)
                              (glad-context-id ctx))
                        fields))))

#(define (glad-score-event ctx kind fields)
   (let ((now (ly:context-current-moment ctx)))
     (glad-line (append (list kind
                              (glad-rat (ly:moment-main now))
                              (glad-rat (ly:moment-grace now))
                              "" "")
                        fields))))

#(define (glad-prop ev sym)
   (ly:event-property ev sym #f))

#(define (glad-dir ev)
   (let ((d (glad-prop ev 'span-direction)))
     (string-append "dir=" (cond ((eqv? d START) "start")
                                 ((eqv? d STOP) "stop")
                                 (else "")))))

#(define (glad-duration d)
   (if (ly:duration? d)
       (format #f "dur=~a/~a/~a" (ly:duration-log d) (ly:duration-dot-count d)
               (glad-rat (ly:duration-scale d)))
       "dur="))

#(define (glad-class ev)
   (let ((c (glad-prop ev 'class)))
     (if (pair? c) (symbol->string (car c)) "")))

% What a note carries in its own articulations list.
#(define (glad-note-marks ev)
   (string-join
    (filter-map
     (lambda (a)
       (let ((c (glad-class a)))
         (cond ((string=? c "articulation-event")
                (glad-text (glad-prop a 'articulation-type)))
               ((string=? c "tie-event") "tie")
               ((string=? c "fingering-event")
                (format #f "fingering:~a" (glad-text (glad-prop a 'digit))))
               ((string=? c "string-number-event")
                (format #f "string:~a" (glad-text (glad-prop a 'string-number))))
               ((member c '("slur-event" "phrasing-slur-event" "text-script-event"
                            "absolute-dynamic-event" "crescendo-event" "decrescendo-event"
                            "sustain-event" "sostenuto-event" "una-corda-event"
                            "arpeggio-event" "trill-span-event" "beam-event"))
                #f)
               (else c))))
     (or (glad-prop ev 'articulations) '()))
    ","))

% Grace notes: the kind is marked by the grace functions redefined below.
#(define (glad-grace ctx)
   (let ((now (ly:context-current-moment ctx)))
     (if (eqv? 0 (ly:moment-grace now))
         ""
         (let ((kind (ly:context-property ctx 'gladofficeGrace #f)))
           (if (string? kind) kind "grace")))))

#(define (glad-voice-translator ctx)
   (make-performer
    (listeners
     ((note-event self ev)
      (let* ((p (glad-prop ev 'pitch))
             (drum (glad-prop ev 'drum-type))
             (trans (ly:context-property ctx 'instrumentTransposition #f))
             (table (ly:context-property ctx 'drumPitchTable #f))
             (drum-pitch (and drum (hash-table? table)
                              (or (hashq-ref table drum) (hash-ref table drum)))))
        (glad-event
         ctx "note"
         (list (string-append "pitch=" (if (ly:pitch? p) (glad-pitch p) ""))
               (string-append
                "key="
                (cond ((ly:pitch? drum-pitch)
                       (number->string (+ 60 (ly:pitch-semitones drum-pitch))))
                      ((ly:pitch? p)
                       (number->string
                        (+ 60 (ly:pitch-semitones p)
                           (if (ly:pitch? trans) (ly:pitch-semitones trans) 0))))
                      (else "")))
               (string-append "drum=" (if drum (glad-text drum) ""))
               (glad-duration (glad-prop ev 'duration))
               (string-append "marks=" (glad-note-marks ev))
               (string-append "grace=" (glad-grace ctx))))))
     ((rest-event self ev)
      (glad-event ctx "rest" (list (glad-duration (glad-prop ev 'duration))
                                   (string-append "grace=" (glad-grace ctx)))))
     ((multi-measure-rest-event self ev)
      (glad-event ctx "mmrest" (list (glad-duration (glad-prop ev 'duration)))))
     ((key-change-event self ev)
      (let ((tonic (glad-prop ev 'tonic))
            (alist (glad-prop ev 'pitch-alist)))
        (glad-event
         ctx "key"
         (list (string-append "tonic=" (if (ly:pitch? tonic) (glad-pitch tonic) ""))
               (string-append
                "alts="
                (string-join
                 (map (lambda (e) (format #f "~a:~a" (car e) (glad-rat (cdr e))))
                      (filter (lambda (e) (and (pair? e) (number? (car e)))) (or alist '())))
                 ","))))))
     ((absolute-dynamic-event self ev)
      (glad-event ctx "dynamic" (list (string-append "text=" (glad-text (glad-prop ev 'text))))))
     ((crescendo-event self ev)
      (glad-event ctx "cresc" (list (glad-dir ev)
                                    (string-append "type=" (glad-text (glad-prop ev 'span-type)))
                                    (string-append "text=" (glad-text (glad-prop ev 'span-text))))))
     ((decrescendo-event self ev)
      (glad-event ctx "decresc" (list (glad-dir ev)
                                      (string-append "type=" (glad-text (glad-prop ev 'span-type)))
                                      (string-append "text=" (glad-text (glad-prop ev 'span-text))))))
     ((slur-event self ev)
      (glad-event ctx "slur" (list (glad-dir ev)
                                   (string-append "id=" (glad-text (glad-prop ev 'spanner-id))))))
     ((phrasing-slur-event self ev)
      (glad-event ctx "phrasingslur" (list (glad-dir ev))))
     ((tie-event self ev)
      (glad-event ctx "tie" '()))
     ((sustain-event self ev)
      (glad-event ctx "sustain" (list (glad-dir ev))))
     ((sostenuto-event self ev)
      (glad-event ctx "sostenuto" (list (glad-dir ev))))
     ((una-corda-event self ev)
      (glad-event ctx "unacorda" (list (glad-dir ev))))
     ((arpeggio-event self ev)
      (glad-event ctx "arpeggio" '()))
     ((articulation-event self ev)
      (glad-event ctx "articulation"
                  (list (string-append "type=" (glad-text (glad-prop ev 'articulation-type))))))
     ((text-script-event self ev)
      (let ((d (glad-prop ev 'direction)))
        (glad-event ctx "text" (list (string-append "text=" (glad-text (glad-prop ev 'text)))
                                     (string-append "place=" (cond ((eqv? d UP) "above")
                                                                   ((eqv? d DOWN) "below")
                                                                   (else "")))))))
     ((trill-span-event self ev)
      (glad-event ctx "trillspan" (list (glad-dir ev))))
     ((tuplet-span-event self ev)
      (let ((n (glad-prop ev 'numerator))
            (d (glad-prop ev 'denominator)))
        (glad-event ctx "tuplet" (list (glad-dir ev)
                                       (format #f "ratio=~a/~a" (or n "") (or d ""))))))
     ((glissando-event self ev)
      (glad-event ctx "glissando" '()))
     ((tremolo-event self ev)
      (glad-event ctx "tremolo" (list (string-append "type=" (glad-text (glad-prop ev 'tremolo-type))))))
     ((tempo-change-event self ev)
      (let ((unit (glad-prop ev 'tempo-unit))
            (count (glad-prop ev 'metronome-count)))
        (glad-event ctx "tempomark"
                    (list (string-append "text=" (glad-text (glad-prop ev 'text)))
                          (glad-duration unit)
                          (string-append "count=" (cond ((number? count) (number->string count))
                                                        ((pair? count) (format #f "~a-~a" (car count) (cdr count)))
                                                        (else ""))))))))))

% Score level: timing (bar numbers, measure length, time signature, position
% inside the measure) and the MIDI tempo, written whenever they change.
#(define (glad-score-translator ctx)
   (let ((last-timing #f) (last-tempo #f))
     (make-performer
      ((initialize self)
       (set! glad-score-count (1+ glad-score-count))
       (set! glad-ids (make-hash-table))
       (set! glad-staff-seen (make-hash-table))
       (glad-line (list "score" (number->string glad-score-count))))
      ((stop-translation-timestep self)
       (let* ((bar (ly:context-property ctx 'currentBarNumber 1))
              (pos (ly:context-property ctx 'measurePosition #f))
              (len (ly:context-property ctx 'measureLength #f))
              (sig (ly:context-property ctx 'timeSignatureFraction #f))
              (timing (ly:context-property ctx 'timing #f))
              (state (list bar (and (ly:moment? len) (ly:moment-main len)) sig timing))
              (wpm (ly:context-property ctx 'tempoWholesPerMinute #f)))
         (if (not (equal? state last-timing))
             (begin
              (set! last-timing state)
              (glad-score-event
               ctx "timing"
               (list (format #f "bar=~a" bar)
                     (string-append "pos=" (if (ly:moment? pos) (glad-rat (ly:moment-main pos)) ""))
                     (string-append "len=" (if (ly:moment? len) (glad-rat (ly:moment-main len)) ""))
                     (string-append "sig=" (if (pair? sig) (format #f "~a/~a" (car sig) (cdr sig)) ""))
                     (string-append "timing=" (if timing "1" "0"))))))
         (if (and (ly:moment? wpm) (not (equal? (ly:moment-main wpm) last-tempo)))
             (begin
              (set! last-tempo (ly:moment-main wpm))
              (glad-score-event ctx "tempo" (list (string-append "wpm=" (glad-rat last-tempo))))))))
      ((finalize self)
       (glad-score-event ctx "end" '())
       (force-output glad-out)))))

% articulate.ly rewrites music for MIDI playback (staccato notes shortened by
% scaled durations and rests, trills and appoggiaturas written out), so a score
% recorded through it would not be the written score.  Whenever a source defines
% \articulate, it is replaced at once by a function that returns its music.
#(define glad-written (define-music-function (music) (ly:music?) music))
#(module-observe
  (current-module)
  (lambda (module)
    (let ((v (module-local-variable module 'articulate)))
      (if (and v (variable-bound? v) (not (eq? (variable-ref v) glad-written)))
          (variable-set! v glad-written)))))

% The grace functions as LilyPond defines them, plus a context property that
% tells the recorder which kind of grace it is.  Overrides such as the slashed
% flag are not applied in MIDI contexts, so they cannot tell it.
#(set-object-property! 'gladofficeGrace 'translation-type? string?)
#(set-object-property! 'gladofficeGrace 'translation-doc "GladOffice: grace kind")
#(define (glad-grace-kind kind start stop)
   (define-music-function (music) (ly:music?)
     (make-music
      'GraceMusic
      'element (make-sequential-music
                (list (context-spec-music (make-property-set 'gladofficeGrace kind) 'Bottom)
                      (ly:music-deep-copy start)
                      music
                      (ly:music-deep-copy stop)
                      (context-spec-music (make-music 'PropertyUnset 'symbol 'gladofficeGrace)
                                          'Bottom))))))
acciaccatura = #(glad-grace-kind "acciaccatura" startAcciaccaturaMusic stopAcciaccaturaMusic)
appoggiatura = #(glad-grace-kind "appoggiatura" startAppoggiaturaMusic stopAppoggiaturaMusic)
slashedGrace = #(glad-grace-kind "slashed" startSlashedGraceMusic stopSlashedGraceMusic)

\midi {
  \context { \Score \consists #glad-score-translator }
  \context { \Voice \consists #glad-voice-translator }
  \context { \DrumVoice \consists #glad-voice-translator }
  \context { \CueVoice \consists #glad-voice-translator }
  \context { \Dynamics \consists #glad-voice-translator }
}
