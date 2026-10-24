% SPDX-License-Identifier: Apache-2.0
% GladOffice unit-test snippet for one feature of the LilyPond event recorder.
\version "2.24.0"
\score { \new DrumStaff \drummode { bd4 hh sn hh | <bd cymc>2 sn } \midi { } }
