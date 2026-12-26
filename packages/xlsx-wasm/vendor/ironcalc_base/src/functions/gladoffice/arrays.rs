// SPDX-License-Identifier: Apache-2.0
//! Where ranges and arrays meet comparison and negation (docs/spec/editors/spreadsheet.md,
//! Formula functions the headless engine adds).
//!
//! Inside a SUMPRODUCT argument (the array context) `A1:A9="x"` and `-A1:A9` work element by
//! element. A whole column there is cut to the rows any sheet uses plus one blank row, and
//! SUMPRODUCT counts that blank row for every row cut away; a whole row, or a range over
//! `MAX_ARRAY_CELLS`, is not computed. Everywhere else a stored formula is a legacy one: a
//! range operand where a single value is expected is intersected with the formula's cell, as
//! Excel does (`legacy_form`), and one that reaches a function taking arrays (MAX, SUM, …)
//! is not computed unless the comparison has just one cell to read.

use std::cell::Cell;

use crate::{
    calc_result::{CalcResult, Range},
    constants::{LAST_COLUMN, LAST_ROW},
    expressions::{
        parser::{static_analysis::scalar_arguments_of, ArrayNode, Node},
        token::{Error, OpCompare, OpUnary},
        types::CellReferenceIndex,
    },
    model::Model,
};

use super::super::{util::compare_values, Function};
use super::{children, not_computed};

/// The most cells one range or array may hold in element-wise work.
pub(crate) const MAX_ARRAY_CELLS: i64 = 200_000;
/// The most bytes of text one element-wise grid may copy out of its cells (32 MiB).
const MAX_GRID_TEXT: usize = 32 << 20;

thread_local! {
    /// Depth of SUMPRODUCT argument evaluation (0: a scalar context).
    static ARRAY_DEPTH: Cell<u32> = const { Cell::new(0) };
    /// The row count a whole column is cut to in the current array context.
    static CUT_ROWS: Cell<Option<i32>> = const { Cell::new(None) };
}

/// The array context while it lives (SUMPRODUCT's arguments).
pub(crate) struct ArrayContext {
    previous_cut: Option<i32>,
}

impl ArrayContext {
    pub(crate) fn enter(cut_rows: Option<i32>) -> Self {
        ARRAY_DEPTH.with(|depth| depth.set(depth.get() + 1));
        ArrayContext {
            previous_cut: CUT_ROWS.with(|cut| cut.replace(cut_rows)),
        }
    }
}

impl Drop for ArrayContext {
    fn drop(&mut self) {
        ARRAY_DEPTH.with(|depth| depth.set(depth.get().saturating_sub(1)));
        CUT_ROWS.with(|cut| cut.set(self.previous_cut));
    }
}

/// A formula cell evaluated inside an array context starts in a scalar one of its own.
pub(crate) struct ScalarContext {
    depth: u32,
    cut: Option<i32>,
}

impl ScalarContext {
    pub(crate) fn enter() -> Self {
        ScalarContext {
            depth: ARRAY_DEPTH.with(|depth| depth.replace(0)),
            cut: CUT_ROWS.with(|cut| cut.replace(None)),
        }
    }
}

impl Drop for ScalarContext {
    fn drop(&mut self) {
        ARRAY_DEPTH.with(|depth| depth.set(self.depth));
        CUT_ROWS.with(|cut| cut.set(self.cut));
    }
}

fn is_range_operand(node: &Node) -> bool {
    matches!(
        node,
        Node::RangeKind { .. } | Node::OpRangeKind { .. } | Node::DefinedNameKind(_)
    )
}

fn needs_intersection(node: &Node) -> bool {
    match node {
        Node::CompareKind { left, right, .. } => {
            is_range_operand(left)
                || is_range_operand(right)
                || needs_intersection(left)
                || needs_intersection(right)
        }
        Node::UnaryKind { right, .. } => is_range_operand(right) || needs_intersection(right),
        _ => children(node).into_iter().any(needs_intersection),
    }
}

/// A stored formula is a legacy one (array formulas never reach this engine): a range
/// compared or signed where a single value is expected (`IF($A:$A="x",…)`, `=-B1:B3`) is
/// intersected with the formula's cell, as Excel does. None when nothing changes.
pub(crate) fn legacy_form(node: &Node) -> Option<Node> {
    needs_intersection(node).then(|| intersect_operands(node, true))
}

fn operand(node: &Node, scalar: bool) -> Box<Node> {
    Box::new(if scalar && is_range_operand(node) {
        Node::ImplicitIntersection {
            automatic: true,
            child: Box::new(node.clone()),
        }
    } else {
        intersect_operands(node, scalar)
    })
}

fn intersect_operands(node: &Node, scalar: bool) -> Node {
    let same = |child: &Node| Box::new(intersect_operands(child, scalar));
    match node {
        Node::CompareKind { kind, left, right } => Node::CompareKind {
            kind: kind.clone(),
            left: operand(left, scalar),
            right: operand(right, scalar),
        },
        Node::UnaryKind { kind, right } => Node::UnaryKind {
            kind: kind.clone(),
            right: operand(right, scalar),
        },
        Node::FunctionKind {
            kind: Function::Let,
            args,
        } => Node::FunctionKind {
            kind: Function::Let,
            args: args
                .iter()
                .enumerate()
                .map(|(index, arg)| intersect_operands(arg, scalar && index + 1 == args.len()))
                .collect(),
        },
        Node::FunctionKind { kind, args } => {
            let scalars = scalar_arguments_of(kind, args.len());
            Node::FunctionKind {
                kind: kind.clone(),
                args: args
                    .iter()
                    .zip(scalars)
                    .map(|(arg, scalar)| intersect_operands(arg, scalar))
                    .collect(),
            }
        }
        Node::InvalidFunctionKind { name, args } => Node::InvalidFunctionKind {
            name: name.clone(),
            args: args
                .iter()
                .map(|arg| intersect_operands(arg, false))
                .collect(),
        },
        Node::OpSumKind { kind, left, right } => Node::OpSumKind {
            kind: kind.clone(),
            left: same(left),
            right: same(right),
        },
        Node::OpProductKind { kind, left, right } => Node::OpProductKind {
            kind: kind.clone(),
            left: same(left),
            right: same(right),
        },
        Node::OpPowerKind { left, right } => Node::OpPowerKind {
            left: same(left),
            right: same(right),
        },
        Node::OpConcatenateKind { left, right } => Node::OpConcatenateKind {
            left: same(left),
            right: same(right),
        },
        other => other.clone(),
    }
}

fn in_array_context() -> bool {
    ARRAY_DEPTH.with(|depth| depth.get() > 0)
}

/// What an expression's value may depend on besides its cells: inside an array context or
/// not, and the rows a whole column is cut to there.
pub(crate) fn context_key() -> (bool, Option<i32>) {
    (in_array_context(), CUT_ROWS.with(|cut| cut.get()))
}

/// The cells of a range; one with a negative side (never read so, utils.rs) counts as
/// too many, so no size check passes it to an allocation.
fn cells_in(range: &Range) -> i64 {
    let rows = (range.right.row - range.left.row + 1) as i64;
    let columns = (range.right.column - range.left.column + 1) as i64;
    if rows < 1 || columns < 1 {
        return i64::MAX;
    }
    rows * columns
}

/// Upstream's cast of a range to an array for arithmetic (cast.rs, `=SUM(A1:J200000*1)`): a
/// range larger than one whole column is not computed, before it is built (upstream computes
/// a whole column, `SUM(SIN(A:A))`).
pub(crate) fn refuse_large_range(
    left: CellReferenceIndex,
    right: CellReferenceIndex,
    cell: CellReferenceIndex,
) -> Option<CalcResult> {
    (cells_in(&Range { left, right }) > LAST_ROW as i64)
        .then(|| not_computed(cell, "a range too large for element-wise work"))
}

/// The same cast's text: past `MAX_GRID_TEXT` bytes copied out of the cells, not computed
/// (`SUMPRODUCT(A1:A2000*1)` over a long shared string, as `grid_of` counts it).
pub(crate) fn refuse_large_text(bytes: usize, cell: CellReferenceIndex) -> Option<CalcResult> {
    (bytes > MAX_GRID_TEXT).then(|| not_computed(cell, "an array holding too much text"))
}

fn is_grid(value: &CalcResult) -> bool {
    matches!(value, CalcResult::Range { .. } | CalcResult::Array(_))
}

/// Rows and columns of a range or an array; a single value is 1×1.
pub(crate) fn shape_of(value: &CalcResult) -> (i64, i64) {
    match value {
        // a negative side reads as too large (cells_in)
        CalcResult::Range { left, right } if right.row < left.row || right.column < left.column => {
            (i64::MAX >> 32, i64::MAX >> 32)
        }
        CalcResult::Range { left, right } => (
            (right.row - left.row + 1) as i64,
            (right.column - left.column + 1) as i64,
        ),
        CalcResult::Array(rows) => (
            rows.len() as i64,
            rows.first().map(|row| row.len()).unwrap_or(0) as i64,
        ),
        _ => (1, 1),
    }
}

/// A blank compares with a logical as FALSE (`=A9=FALSE` is TRUE for a blank A9).
fn blank_as_false(left: CalcResult, right: CalcResult) -> (CalcResult, CalcResult) {
    match (left, right) {
        (CalcResult::EmptyCell, b @ CalcResult::Boolean(_)) => (CalcResult::Boolean(false), b),
        (a @ CalcResult::Boolean(_), CalcResult::EmptyCell) => (a, CalcResult::Boolean(false)),
        pair => pair,
    }
}

impl Model<'_> {
    /// A range as an expression sees it: unchanged outside an array context; inside one a
    /// whole column is cut, and a whole row or a range too big is not computed.
    pub(crate) fn context_range(&mut self, range: Range, cell: CellReferenceIndex) -> CalcResult {
        if !in_array_context() {
            return CalcResult::Range {
                left: range.left,
                right: range.right,
            };
        }
        let mut range = range;
        if range.left.column == 1 && range.right.column == LAST_COLUMN {
            return not_computed(cell, "a whole row in an array");
        }
        if range.left.row == 1 && range.right.row == LAST_ROW {
            match CUT_ROWS.with(|cut| cut.get()) {
                Some(rows) => range.right.row = rows,
                None => return not_computed(cell, "a whole column in an array"),
            }
        }
        if cells_in(&range) > MAX_ARRAY_CELLS {
            return not_computed(cell, "an array too big");
        }
        CalcResult::Range {
            left: range.left,
            right: range.right,
        }
    }

    /// The operands of a comparison: `Err` holds the finished result (an element-wise array
    /// or an error), `Ok` the scalars to compare.
    pub(crate) fn compare_operands(
        &mut self,
        kind: &OpCompare,
        left: CalcResult,
        right: CalcResult,
        cell: CellReferenceIndex,
    ) -> Result<(CalcResult, CalcResult), CalcResult> {
        if in_array_context() && (is_grid(&left) || is_grid(&right)) {
            return Err(self.compare_elementwise(kind, &left, &right, cell));
        }
        // a range in a single-value argument was intersected already (`legacy_form`); here it
        // reaches a function that would take the whole array (MAX, SUM, …)
        let mut scalar = |value| match value {
            CalcResult::Range { left, right } if left == right => match self.evaluate_cell(left) {
                error @ CalcResult::Error { .. } => Err(error),
                result => Ok(result),
            },
            CalcResult::Range { .. } | CalcResult::Array(_) => {
                Err(not_computed(cell, "a comparison over an array"))
            }
            other => Ok(other),
        };
        Ok(blank_as_false(scalar(left)?, scalar(right)?))
    }

    /// Arithmetic between two arrays (`arithmetic.rs`), checked before the result is built:
    /// one too big is not computed, and so, in an array context, are two of different sizes
    /// (Excel stretches a single row or column; this engine answers #VALUE! there).
    pub(crate) fn array_arithmetic_refused(
        &mut self,
        left: (usize, usize),
        right: (usize, usize),
        cell: CellReferenceIndex,
    ) -> Option<CalcResult> {
        let rows = left.0.max(right.0) as i64;
        let columns = left.1.max(right.1) as i64;
        // SUMPRODUCT's own limit inside it; elsewhere upstream's, one whole column (cast.rs)
        let limit = if in_array_context() {
            MAX_ARRAY_CELLS
        } else {
            LAST_ROW as i64
        };
        if rows * columns > limit {
            return Some(not_computed(cell, "an array too big"));
        }
        if left != right && in_array_context() {
            return Some(not_computed(cell, "arrays of different sizes"));
        }
        None
    }

    /// The operand of a unary minus or percent, as `compare_operands`.
    pub(crate) fn unary_operand(
        &mut self,
        kind: &OpUnary,
        value: CalcResult,
        cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        if !is_grid(&value) {
            return Ok(value);
        }
        if in_array_context() {
            return Err(self.negate_elementwise(&value, matches!(kind, OpUnary::Percentage), cell));
        }
        Err(not_computed(cell, "a sign over an array"))
    }

    /// `range = value`, `array > array`, … element by element (Excel's array comparison).
    fn compare_elementwise(
        &mut self,
        kind: &OpCompare,
        left: &CalcResult,
        right: &CalcResult,
        cell: CellReferenceIndex,
    ) -> CalcResult {
        // the result's size before any of it is built
        let (left_rows, left_columns) = shape_of(left);
        let (right_rows, right_columns) = shape_of(right);
        if left_rows.max(right_rows) * left_columns.max(right_columns) > MAX_ARRAY_CELLS {
            return not_computed(cell, "an array too big");
        }
        let l = match self.grid_of(left, cell) {
            Ok(grid) => grid,
            Err(error) => return error,
        };
        let r = match self.grid_of(right, cell) {
            Ok(grid) => grid,
            Err(error) => return error,
        };
        let rows = l.len().max(r.len());
        let columns = l.iter().chain(r.iter()).map(Vec::len).max().unwrap_or(0);
        let pick = |grid: &Vec<Vec<CalcResult>>, row: usize, column: usize| -> Option<CalcResult> {
            let row = if grid.len() == 1 { 0 } else { row };
            let line = grid.get(row)?;
            let column = if line.len() == 1 { 0 } else { column };
            line.get(column).cloned()
        };
        let mut out = Vec::with_capacity(rows);
        for row in 0..rows {
            let mut line = Vec::with_capacity(columns);
            for column in 0..columns {
                let node = match (pick(&l, row, column), pick(&r, row, column)) {
                    (Some(CalcResult::Error { error, .. }), _)
                    | (_, Some(CalcResult::Error { error, .. })) => ArrayNode::Error(error),
                    (Some(a), Some(b)) => {
                        let (a, b) = blank_as_false(a, b);
                        let order = compare_values(&a, &b);
                        ArrayNode::Boolean(match kind {
                            OpCompare::Equal => order == 0,
                            OpCompare::NonEqual => order != 0,
                            OpCompare::LessThan => order == -1,
                            OpCompare::GreaterThan => order == 1,
                            OpCompare::LessOrEqualThan => order < 1,
                            OpCompare::GreaterOrEqualThan => order > -1,
                        })
                    }
                    _ => ArrayNode::Error(Error::NA),
                };
                line.push(node);
            }
            out.push(line);
        }
        CalcResult::Array(out)
    }

    /// `-range`, `--array`, `range%`: element by element.
    fn negate_elementwise(
        &mut self,
        value: &CalcResult,
        percent: bool,
        cell: CellReferenceIndex,
    ) -> CalcResult {
        let grid = match self.grid_of(value, cell) {
            Ok(grid) => grid,
            Err(error) => return error,
        };
        let rows = grid
            .into_iter()
            .map(|row| {
                row.into_iter()
                    .map(|item| {
                        let number = match item {
                            CalcResult::Number(f) => Ok(f),
                            CalcResult::Boolean(b) => Ok(if b { 1.0 } else { 0.0 }),
                            CalcResult::EmptyCell | CalcResult::EmptyArg => Ok(0.0),
                            CalcResult::String(s) => self.cast_number(&s).ok_or(Error::VALUE),
                            CalcResult::Error { error, .. } => Err(error),
                            _ => Err(Error::VALUE),
                        };
                        match number {
                            Ok(f) if percent => ArrayNode::Number(f / 100.0),
                            Ok(f) => ArrayNode::Number(-f),
                            Err(error) => ArrayNode::Error(error),
                        }
                    })
                    .collect()
            })
            .collect();
        CalcResult::Array(rows)
    }

    /// A range's or an array's values as a grid of scalars; a scalar is a 1×1 grid.
    pub(crate) fn grid_of(
        &mut self,
        value: &CalcResult,
        cell: CellReferenceIndex,
    ) -> Result<Vec<Vec<CalcResult>>, CalcResult> {
        match value {
            CalcResult::Range { left, right } => {
                if left.sheet != right.sheet {
                    return Err(CalcResult::new_error(
                        Error::VALUE,
                        cell,
                        "Ranges are in different sheets".to_string(),
                    ));
                }
                if cells_in(&Range {
                    left: *left,
                    right: *right,
                }) > MAX_ARRAY_CELLS
                {
                    return Err(not_computed(cell, "an array too big"));
                }
                // every cell's text is a copy: a long shared string in many cells counts each time
                let mut text = 0usize;
                let mut grid = Vec::with_capacity((right.row - left.row + 1) as usize);
                for row in left.row..=right.row {
                    let mut line = Vec::with_capacity((right.column - left.column + 1) as usize);
                    for column in left.column..=right.column {
                        let value = self.evaluate_cell(CellReferenceIndex {
                            sheet: left.sheet,
                            row,
                            column,
                        });
                        if let CalcResult::String(s) = &value {
                            text += s.len();
                            if text > MAX_GRID_TEXT {
                                return Err(not_computed(cell, "an array holding too much text"));
                            }
                        }
                        line.push(value);
                    }
                    grid.push(line);
                }
                Ok(grid)
            }
            CalcResult::Array(rows) => Ok(rows
                .iter()
                .map(|row| {
                    row.iter()
                        .map(|node| match node {
                            ArrayNode::Number(f) => CalcResult::Number(*f),
                            ArrayNode::Boolean(b) => CalcResult::Boolean(*b),
                            ArrayNode::String(s) => CalcResult::String(s.clone()),
                            ArrayNode::Error(error) => {
                                CalcResult::new_error(error.clone(), cell, String::new())
                            }
                        })
                        .collect()
                })
                .collect()),
            other => Ok(vec![vec![other.clone()]]),
        }
    }
}
