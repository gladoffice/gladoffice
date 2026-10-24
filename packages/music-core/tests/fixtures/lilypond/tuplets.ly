% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c'' { \time 2/4 \tuplet 3/2 { c8 d e } \tuplet 5/4 { f16 g a b c } | c2 } \midi { } }
