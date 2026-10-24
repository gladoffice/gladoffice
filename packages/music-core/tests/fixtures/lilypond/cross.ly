% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new PianoStaff \with { instrumentName = "Piano" } << \new Staff = "up" \relative c'' { c8 d \change Staff = "down" c, b \change Staff = "up" c'2 } \new Staff = "down" { \clef bass s4 c2. } >> \midi { } }
