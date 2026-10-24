% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c'' { c4 \acciaccatura d8 c4 \appoggiatura b8 c4 \grace { a16 b } c4 } \midi { } }
