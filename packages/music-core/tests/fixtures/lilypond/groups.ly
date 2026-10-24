% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c' { \time 2/4 c8*2/3 s s d8*2/3 e f | \tuplet 3/2 8 { g16 a b c d e } a,4*2/3 b8*2/3 } \midi { } }
