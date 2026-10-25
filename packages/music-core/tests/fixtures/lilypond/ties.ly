% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c'' { \time 2/4 c4 d~ | d e8 <f a>~ | <f a>2 } \midi { } }
