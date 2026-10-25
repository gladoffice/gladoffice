% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c'' { \time 2/4 b8*7/8 r8*1/8 \tuplet 3/2 { c8 d e } r8 | c4*5/4 r16 c8 } \midi { } }
