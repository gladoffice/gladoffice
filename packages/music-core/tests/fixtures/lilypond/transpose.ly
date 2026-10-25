% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new Staff \with { instrumentName = "Clarinet in B♭" midiInstrument = "clarinet" } { \transposition bes \key d \major d''4 e'' fis'' g'' } \midi { } }
