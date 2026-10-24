% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c'' { \key g \major \time 3/4 \partial 4 d4 | g2 a4 | b2. } \midi { \tempo 4 = 90 } }
