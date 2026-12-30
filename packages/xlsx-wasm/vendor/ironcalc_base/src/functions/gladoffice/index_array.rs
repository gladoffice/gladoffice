// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! INDEX over a computed array and INDEX(…, 0), and MATCH over an array: Excel takes
//! INDEX's first argument as an array, which is why `MATCH(TRUE, INDEX(F2:F13>0, 0), 0)`
//! works in a plain formula (docs/spec/editors/spreadsheet.md, Formula functions the
//! headless engine adds).

use crate::{
    calc_result::CalcResult,
    expressions::{
        parser::{ArrayNode, Node},
        token::Error,
        types::CellReferenceIndex,
    },
    model::Model,
};

use super::super::util::{from_wildcard_to_regex, result_matches_regex, values_are_equal};
use super::{arrays::ArrayContext, not_computed};

pub(super) fn node_value(node: &ArrayNode, cell: CellReferenceIndex) -> CalcResult {
    match node {
        ArrayNode::Empty => CalcResult::EmptyCell,
        ArrayNode::Boolean(b) => CalcResult::Boolean(*b),
        ArrayNode::Number(n) => CalcResult::Number(*n),
        ArrayNode::String(s) => CalcResult::String(s.clone()),
        ArrayNode::Error(e) => CalcResult::new_error(e.clone(), cell, "Array element".to_string()),
    }
}

fn wrong_reference(cell: CellReferenceIndex) -> CalcResult {
    CalcResult::new_error(Error::REF, cell, "Wrong reference".to_string())
}

impl Model<'_> {
    /// INDEX's array argument: an operator over ranges (`F2:F13>0`) works element by
    /// element; a reference or a function is evaluated as upstream does.
    pub(crate) fn index_source(&mut self, node: &Node, cell: CellReferenceIndex) -> CalcResult {
        if matches!(
            node,
            Node::CompareKind { .. }
                | Node::UnaryKind { .. }
                | Node::OpSumKind { .. }
                | Node::OpProductKind { .. }
                | Node::OpPowerKind { .. }
        ) {
            let _context = ArrayContext::enter(None);
            return self.evaluate_node_in_context(node, cell);
        }
        self.array_argument(node, cell)
    }

    /// INDEX of an array; `row` or `column` 0 is the whole column or row, `column` -1 omitted.
    pub(crate) fn index_array(
        &mut self,
        rows: &[Vec<ArrayNode>],
        row: f64,
        column: f64,
        cell: CellReferenceIndex,
    ) -> CalcResult {
        let height = rows.len();
        let width = rows.first().map(Vec::len).unwrap_or(0);
        let (row, column) = match (row as usize, column) {
            (r, c) if c < 0.0 && height == 1 => (1, r),
            (r, c) if c < 0.0 && width == 1 => (r, 1),
            (r, c) if c < 0.0 => (r, 0),
            (r, c) => (r, c as usize),
        };
        if row > height || column > width {
            return wrong_reference(cell);
        }
        match (row, column) {
            (0, 0) => CalcResult::Array(rows.to_vec()),
            (0, c) => CalcResult::Array(rows.iter().map(|line| vec![line[c - 1].clone()]).collect()),
            (r, 0) => CalcResult::Array(vec![rows[r - 1].clone()]),
            (r, c) => node_value(&rows[r - 1][c - 1], cell),
        }
    }

    /// INDEX of a range with a 0 row or column: the whole column, row or range.
    pub(crate) fn index_range_part(
        &mut self,
        left: CellReferenceIndex,
        right: CellReferenceIndex,
        row: f64,
        column: f64,
        cell: CellReferenceIndex,
    ) -> CalcResult {
        let (row, column) = (row as i32, column.max(0.0) as i32);
        if row > right.row - left.row + 1 || column > right.column - left.column + 1 {
            return wrong_reference(cell);
        }
        let (top, bottom) = match row {
            0 => (left.row, right.row),
            r => (left.row + r - 1, left.row + r - 1),
        };
        let (first, last) = match column {
            0 => (left.column, right.column),
            c => (left.column + c - 1, left.column + c - 1),
        };
        let at = |row, column| CellReferenceIndex {
            sheet: left.sheet,
            row,
            column,
        };
        CalcResult::Range {
            left: at(top, first),
            right: at(bottom, last),
        }
    }

    /// MATCH in an array (a row or a column), exact match only.
    pub(crate) fn match_array(
        &mut self,
        target: &CalcResult,
        rows: &[Vec<ArrayNode>],
        match_type: i32,
        cell: CellReferenceIndex,
    ) -> CalcResult {
        if match_type != 0 {
            return not_computed(cell, "MATCH in an array other than an exact match");
        }
        let items: Vec<&ArrayNode> = match rows {
            [line] => line.iter().collect(),
            _ if rows.iter().all(|line| line.len() == 1) => rows.iter().map(|l| &l[0]).collect(),
            _ => return CalcResult::new_error(Error::NA, cell, "Not a vector".to_string()),
        };
        let pattern = match target {
            CalcResult::String(s) => Some(from_wildcard_to_regex(&s.to_lowercase(), true)),
            _ => None,
        };
        for (index, item) in items.into_iter().enumerate() {
            let value = node_value(item, cell);
            let hit = match &pattern {
                Some(Ok(reg)) => result_matches_regex(&value, reg),
                Some(Err(_)) => false,
                None => values_are_equal(&value, target),
            };
            if hit {
                return CalcResult::Number(index as f64 + 1.0);
            }
        }
        CalcResult::new_error(Error::NA, cell, "Not found".to_string())
    }
}
