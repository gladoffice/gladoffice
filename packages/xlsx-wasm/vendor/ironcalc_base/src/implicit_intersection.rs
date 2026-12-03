// SPDX-License-Identifier: MIT OR Apache-2.0
// Modified by GladOffice.
use crate::{calc_result::Range, expressions::types::CellReferenceIndex};

/// It returns the closest cell from cell_reference to range in the same column/row
/// Examples
///  * i_i(B5, A2:A9) -> B5
///  * i_i(B5, A7:A9) -> None
///  * i_i(B5, A2:D2) -> B2
pub(crate) fn implicit_intersection(
    cell_reference: &CellReferenceIndex,
    range: &Range,
) -> Option<CellReferenceIndex> {
    let left = &range.left;
    let right = &range.right;
    // GladOffice: Excel intersects by row and column whatever sheet the range is on
    // (`=-Inputs!A1:A3` in Sheet1!D2 reads Inputs!A2); a range across sheets has none
    if left.sheet != right.sheet {
        return None;
    }
    let sheet = left.sheet;
    let row = cell_reference.row;
    let column = cell_reference.column;
    // GladOffice: a one-column range meets the cell's row, a one-row range its column, on
    // any sheet (`=-Inputs!A1:C1` in B1 reads Inputs!B1: the row matches as well, so the
    // shape decides, not which test comes first)
    if row >= left.row && row <= right.row && left.column == right.column {
        return Some(CellReferenceIndex {
            sheet,
            row,
            column: left.column,
        });
    } else if column >= left.column && column <= right.column && left.row == right.row {
        return Some(CellReferenceIndex {
            sheet,
            row: left.row,
            column,
        });
    } else if left.row == right.row && left.column == right.column {
        // If the range is a single cell, then return it.
        return Some(CellReferenceIndex {
            sheet,
            row: left.row,
            column: right.column,
        });
    }
    None
}
