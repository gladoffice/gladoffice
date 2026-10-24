% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff << \new Voice = "a" \relative c'' { \voiceOne c4 d e f } \new Voice = "b" \relative c' { \voiceTwo a2 g } >> \midi { } }
