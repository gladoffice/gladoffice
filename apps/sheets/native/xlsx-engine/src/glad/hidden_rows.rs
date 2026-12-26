// SPDX-License-Identifier: Apache-2.0
//! The rows a sheet with `zeroHeight` hides by having no `<row>` for them, which no range read
//! can report (spreadsheet.md, Hidden rows without an element). Runs, as they reach the sheet's
//! last row.
use serde::Serialize;

use crate::workbook::SHEET_MAX_ROWS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowRun {
    pub start_row: usize,
    pub end_row: usize,
}

#[derive(Default)]
pub(crate) struct HiddenRows {
    pub(crate) zero_height: bool,
    next_row: usize,
    runs: Vec<RowRun>,
}

impl HiddenRows {
    /// The file has a `<row>` for `row`.
    pub(crate) fn seen(&mut self, row: usize) {
        if self.zero_height && row > self.next_row {
            self.runs.push(RowRun {
                start_row: self.next_row,
                end_row: row - 1,
            });
        }
        self.next_row = self.next_row.max(row + 1);
    }

    pub(crate) fn finish(mut self) -> Vec<RowRun> {
        self.seen(SHEET_MAX_ROWS);
        self.runs
    }
}
