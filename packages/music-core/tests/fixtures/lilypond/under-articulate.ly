% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\include "articulate.ly"
\score { \articulate \new Staff { c'4-. d'4-. e'2\trill } \midi { } }
