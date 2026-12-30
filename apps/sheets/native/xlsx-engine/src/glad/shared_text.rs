// SPDX-License-Identifier: Apache-2.0
//! One entry of the shared strings table, as Excel keeps it.
use crate::workbook::qualify_runs;
use crate::xml_util::normalize_cell_text;
use crate::{RichRun, SharedString};

/// Excel keeps at most 32,767 characters (UTF-16 units) in a cell. JavaScript copies the text
/// of every cell that names an entry, so one longer entry could exhaust the WASM heap.
pub(crate) const MAX_CELL_TEXT_UNITS: usize = 32_767;

/// `text` is all of the entry's text and `runs` its formatted part. Runs without text or past
/// the limit are dropped, and the value is the kept runs' text, so the two always agree.
pub(crate) fn shared_string(text: &str, mut runs: Vec<RichRun>) -> SharedString {
    let formatted: usize = runs.iter().map(|run| run.text.len()).sum();
    // text before the first run belongs to the value, unformatted
    if let Some(plain) = text.get(..text.len() - formatted).filter(|p| !p.is_empty()) {
        runs.insert(
            0,
            RichRun {
                text: plain.to_owned(),
                ..RichRun::default()
            },
        );
    }
    let mut room = MAX_CELL_TEXT_UNITS;
    runs.retain_mut(|run| {
        normalize_cell_text(&mut run.text);
        cut_to_utf16_units(&mut run.text, &mut room);
        !run.text.is_empty()
    });
    let text: String = runs.iter().map(|run| run.text.as_str()).collect();
    SharedString {
        text: text.into(),
        runs: qualify_runs(runs),
    }
}

/// Cuts `text` to the `room` left, never inside a surrogate pair; after a cut no room is left.
fn cut_to_utf16_units(text: &mut String, room: &mut usize) {
    for (at, character) in text.char_indices() {
        match room.checked_sub(character.len_utf16()) {
            Some(left) => *room = left,
            None => {
                *room = 0;
                text.truncate(at);
                return;
            }
        }
    }
}
