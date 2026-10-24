% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c' { <c e g c>2\arpeggio\f\> <c e g>2\! } \midi { } }
