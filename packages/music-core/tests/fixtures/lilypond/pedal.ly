% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c' { c2 << { e2 } { s4\sustainOn s4\sustainOff\sustainOn } >> | c1\sustainOff } \midi { } }
