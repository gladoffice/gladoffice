// SPDX-License-Identifier: Apache-2.0
//! Where a sheet was left: its active cell and the cell its view starts at (spreadsheet.md,
//! Open where the file was saved).
use serde::Serialize;

use crate::refs::parse_address;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedView {
    pub row: usize,
    pub column: usize,
    pub top_row: usize,
    pub top_column: usize,
}

/// Reads the sheet's first view: a sheet has one for each window it was open in, and a saved
/// custom view has the same elements.
#[derive(Default)]
pub(crate) struct ViewReader {
    started: bool,
    ended: bool,
    top_left: (usize, usize),
    active_pane: Option<String>,
    active_cell: (usize, usize),
}

impl ViewReader {
    pub(crate) fn start(&mut self) {
        self.started = true;
    }

    pub(crate) fn end(&mut self) {
        self.ended = true;
    }

    pub(crate) fn started(&self) -> bool {
        self.started
    }

    pub(crate) fn is_open(&self) -> bool {
        self.started && !self.ended
    }

    /// `topLeftCell` of the sheetView, then of its frozen pane, which is the part that scrolls.
    pub(crate) fn starts_at(&mut self, cell: Option<String>) {
        self.top_left = cell
            .and_then(|cell| parse_address(&cell).ok())
            .unwrap_or(self.top_left);
    }

    pub(crate) fn pane(&mut self, active: Option<String>) {
        self.active_pane = active;
    }

    /// Excel writes a selection for every pane; the cell that takes the typing is the active one's.
    pub(crate) fn selection(&mut self, pane: Option<String>, cell: Option<String>) {
        let named = |pane: &Option<String>| pane.as_deref().unwrap_or("topLeft").to_owned();
        if named(&pane) == named(&self.active_pane) {
            self.active_cell = cell
                .and_then(|cell| parse_address(&cell).ok())
                .unwrap_or_default();
        }
    }

    /// `None` at A1, where a sheet starts anyway.
    pub(crate) fn finish(self) -> Option<SavedView> {
        let ((row, column), (top_row, top_column)) = (self.active_cell, self.top_left);
        (self.active_cell != (0, 0) || self.top_left != (0, 0)).then_some(SavedView {
            row,
            column,
            top_row,
            top_column,
        })
    }
}
