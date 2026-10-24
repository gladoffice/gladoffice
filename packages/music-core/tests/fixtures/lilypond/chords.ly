% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \relative c' { \time 2/4 <c e g>4-. <d f a>4-> | <c e g c>2\fermata } \midi { } }
