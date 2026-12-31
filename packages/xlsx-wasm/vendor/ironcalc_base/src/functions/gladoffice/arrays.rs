// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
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
                        .map(|node| super::index_array::node_value(node, cell))
                        .collect()
                })
                .collect()),
            other => Ok(vec![vec![other.clone()]]),
        }
    }
}

type Grid = Vec<Vec<CalcResult>>;

pub(super) fn array_name(name: &str) -> Option<String> {
    let name = name.to_ascii_uppercase();
    let key = name.trim_start_matches("_XLFN.").trim_start_matches("_XLWS.");
    matches!(key, "FILTER" | "UNIQUE" | "SORT" | "SORTBY" | "SEQUENCE" | "TRANSPOSE"
        | "TAKE" | "DROP" | "CHOOSECOLS" | "CHOOSEROWS" | "TOCOL" | "TOROW"
        | "HSTACK" | "VSTACK" | "MMULT" | "FREQUENCY").then(|| key.to_owned())
}

pub(super) fn produces_array(arg: &Node) -> bool {
    matches!(arg, Node::InvalidFunctionKind { name, .. } if array_name(name).is_some())
}

fn array_expression(arg: &Node) -> bool {
    match arg {
        Node::ArrayKind(_) => true,
        // INDEX of a plain range gives a range, whole columns too, which the functions read themselves.
        Node::FunctionKind { kind: Function::Index, args } => args.first().is_some_and(array_expression),
        Node::OpProductKind { .. } | Node::OpSumKind { .. } | Node::OpPowerKind { .. } =>
            children(arg).into_iter().any(|a| is_range_operand(a) || array_expression(a)),
        _ => produces_array(arg),
    }
}

fn array_result(grid: Grid) -> CalcResult {
    CalcResult::Array(grid.into_iter().map(|row| row.into_iter().map(|v| match v {
        CalcResult::Number(n) => ArrayNode::Number(n),
        CalcResult::String(s) => ArrayNode::String(s),
        CalcResult::Boolean(b) => ArrayNode::Boolean(b),
        CalcResult::Error { error, .. } => ArrayNode::Error(error),
        CalcResult::EmptyCell | CalcResult::EmptyArg => ArrayNode::Empty,
        _ => unreachable!(),
    }).collect()).collect())
}

impl Model<'_> {
    // Only checked argument positions can request an array. A normal call stays uncomputed.
    pub(crate) fn array_argument(&mut self, arg: &Node, cell: CellReferenceIndex) -> CalcResult {
        if let Node::FunctionKind { kind: Function::Index, args } = arg {
            return self.fn_index(args, cell);
        }
        if let Node::InvalidFunctionKind { name, args } = arg {
            if let Some(key) = array_name(name) {
                return self.dynamic_array(&key, args, cell).map(array_result).unwrap_or_else(|e| e);
            }
        }
        self.evaluate_node_in_context(arg, cell)
    }

    /// The numbers of a calculated array in AGGREGATE. Hidden rows and nested totals count in
    /// one whatever the option says, as Microsoft documents. A function over a range is left to
    /// Excel, as in SUMPRODUCT.
    pub(crate) fn aggregate_array(&mut self, arg: &Node, skip_errors: bool, cell: CellReferenceIndex)
        -> Result<Vec<f64>, CalcResult> {
        let held = || not_computed(cell, "AGGREGATE");
        if !produces_array(arg) && super::calls_function(arg) { return Err(held()); }
        let value = {
            let _context = ArrayContext::enter(None);
            self.array_argument(arg, cell)
        };
        if !matches!(value, CalcResult::Array(_)) { return Err(held()); }
        let mut numbers = Vec::new();
        for item in self.grid_of(&value, cell)?.into_iter().flatten() {
            match item {
                CalcResult::Number(n) => numbers.push(n),
                CalcResult::Error { error: Error::NIMPL, .. } => return Err(held()),
                e @ CalcResult::Error { .. } if !skip_errors => return Err(e),
                _ => {}
            }
        }
        Ok(numbers)
    }

    fn argument_grid(&mut self, arg: &Node, cell: CellReferenceIndex) -> Result<Grid, CalcResult> {
        let value = self.array_argument(arg, cell);
        if value.is_error() && !matches!(arg, Node::ReferenceKind { .. }) {
            return Err(value);
        }
        self.grid_of(&value, cell)
    }

    pub(crate) fn array_consumer(&mut self, kind: &Function, args: &[Node], cell: CellReferenceIndex)
        -> Option<CalcResult> {
        use Function::*;
        if matches!(kind, Index) && args.first().is_some_and(produces_array) {
            return Some(match self.fn_index(args, cell) {
                CalcResult::Array(_) => not_computed(cell, "INDEX returning an array"),
                v => v,
            });
        }
        if !matches!(kind, Sum | Count | Counta | Average | Min | Max | Product | Rows | Columns | Xlookup) {
            if !matches!(kind, Index | Match | Sumproduct | Textjoin) && args.iter().any(produces_array) {
                return Some(not_computed(cell, "unchecked array argument"));
            }
            return None;
        }
        if !args.iter().any(array_expression) {
            return None;
        }
        let answer = match kind {
            Rows | Columns if args.len() == 1 => {
                let v = self.array_argument(&args[0], cell);
                if !is_grid(&v) { return Some(if v.is_error() { v } else { not_computed(cell, "shape") }); }
                let (h, w) = shape_of(&v);
                Ok(CalcResult::Number(if matches!(kind, Rows) { h } else { w } as f64))
            }
            Xlookup if (3..=6).contains(&args.len()) => self.array_lookup(args, cell),
            Rows | Columns | Xlookup => return None,
            _ => self.array_total(kind, args, cell),
        };
        Some(answer.unwrap_or_else(|e| e))
    }

    fn array_total(&mut self, kind: &Function, args: &[Node], cell: CellReferenceIndex)
        -> Result<CalcResult, CalcResult> {
        use Function::*;
        use CalcResult::*;
        let mut count = 0_usize;
        let mut total = 0.0_f64;
        for arg in args {
            let value = if array_expression(arg) || matches!(kind, Count | Counta) {
                self.array_argument(arg, cell)
            } else {
                self.evaluate_summand(arg, cell)
            };
            let direct = !is_grid(&value) && !matches!(arg, Node::ReferenceKind { .. });
            if matches!(value, Error { error: crate::expressions::token::Error::NIMPL, .. }) { return Err(not_computed(cell, "array operation")); }
            if produces_array(arg) && value.is_error() { return Err(value); }
            for item in self.grid_of(&value, cell)?.into_iter().flatten() {
                let n = match item {
                    // Whether Excel takes a blank in a function's array as 0 is not documented.
                    EmptyCell if produces_array(arg) && !matches!(kind, Sum) => {
                        return Err(not_computed(cell, "blank in an array"));
                    }
                    EmptyCell | EmptyArg => continue,
                    _ if matches!(kind, Counta) => 1.0,
                    Number(n) => n,
                    Boolean(_) if direct && matches!(kind, Count) => 1.0,
                    String(s) if direct && matches!(kind, Count) && s.parse::<f64>().is_ok() => 1.0,
                    e @ Error { .. } if !matches!(kind, Count) => return Err(e),
                    _ => continue,
                };
                total = match kind {
                    Min | Max | Product if count == 0 => n,
                    Min => total.min(n),
                    Max => total.max(n),
                    Product => total * n,
                    Count | Counta => total + 1.0,
                    _ => total + n,
                };
                if !total.is_finite() { return Err(not_computed(cell, "array overflow")); }
                count += 1;
            }
        }
        if matches!(kind, Average) {
            if count == 0 { return Err(CalcResult::new_error(crate::expressions::token::Error::DIV, cell, "Average".into())); }
            total /= count as f64;
        }
        Ok(Number(total))
    }

    fn array_lookup(&mut self, args: &[Node], cell: CellReferenceIndex) -> Result<CalcResult, CalcResult> {
        use super::super::xlookup::{linear_search, MatchMode, SearchMode};
        let target = self.evaluate_node_in_context(&args[0], cell);
        if target.is_error() { return Err(target); }
        if is_grid(&target) { return Err(not_computed(cell, "XLOOKUP target")); }
        let keys = self.argument_grid(&args[1], cell)?;
        let data = self.argument_grid(&args[2], cell)?;
        let vertical = keys[0].len() == 1;
        if keys.len() != data.len() || keys[0].len() != data[0].len() || (!vertical && keys.len() != 1) {
            return Err(not_computed(cell, "XLOOKUP shape"));
        }
        let mut option = |i: usize, default| match args.get(i) {
            None | Some(Node::EmptyArgKind) => Ok(default),
            Some(a) => self.get_number(a, cell),
        };
        let mode = match option(4, 0.0)? {
            0.0 => MatchMode::ExactMatch,
            -1.0 => MatchMode::ExactMatchSmaller,
            1.0 => MatchMode::ExactMatchLarger,
            2.0 => MatchMode::WildcardMatch,
            _ => return Err(not_computed(cell, "XLOOKUP mode")),
        };
        let search = match option(5, 1.0)? {
            1.0 => SearchMode::StartAtFirstItem,
            -1.0 => SearchMode::StartAtLastItem,
            _ => return Err(not_computed(cell, "XLOOKUP search")),
        };
        let keys: Vec<_> = keys.into_iter().flatten().collect();
        if keys.iter().any(|v| v.is_error() || matches!(v, CalcResult::EmptyCell)) {
            return Err(not_computed(cell, "XLOOKUP keys"));
        }
        Ok(match linear_search(&target, &keys, search, mode) {
            Some(i) => data.into_iter().flatten().nth(i).ok_or_else(|| not_computed(cell, "XLOOKUP shape"))?,
            None => match args.get(3) {
                None | Some(Node::EmptyArgKind) => CalcResult::new_error(Error::NA, cell, "XLOOKUP".into()),
                Some(arg) => self.evaluate_node_in_context(arg, cell),
            }
        })
    }
}

fn transpose(grid: Grid) -> Grid {
    let mut columns = vec![Vec::with_capacity(grid.len()); grid[0].len()];
    for row in grid {
        for (column, item) in columns.iter_mut().zip(row) { column.push(item); }
    }
    columns
}

fn sort_order(a: &CalcResult, b: &CalcResult) -> std::cmp::Ordering {
    use CalcResult::*;
    match (a, b) {
        (EmptyCell, EmptyCell) => std::cmp::Ordering::Equal,
        (EmptyCell, _) => std::cmp::Ordering::Greater,
        (_, EmptyCell) => std::cmp::Ordering::Less,
        _ => compare_values(a, b).cmp(&0),
    }
}

impl Model<'_> {
    fn dynamic_array(&mut self, key: &str, args: &[Node], cell: CellReferenceIndex)
        -> Result<Grid, CalcResult> {
        use CalcResult::{EmptyCell, Number};
        let held = || not_computed(cell, key);
        let error = |e| CalcResult::new_error(e, cell, key.into());
        let invalid = || error(Error::VALUE);
        let size = |h: usize, w: usize| {
            if h == 0 || w == 0 { Err(error(Error::CALC)) }
            else if h.saturating_mul(w) > MAX_ARRAY_CELLS as usize { Err(held()) }
            else { Ok(()) }
        };
        let number = |model: &mut Self, i: usize, default| match args.get(i) {
            None | Some(Node::EmptyArgKind) => Ok(default),
            Some(a) => model.get_number(a, cell),
        };
        let flag = |model: &mut Self, i: usize| match args.get(i) {
            None | Some(Node::EmptyArgKind) => Ok(false),
            Some(a) => model.get_boolean(a, cell),
        };
        let n = args.len();
        if n == 0 { return Err(held()); }
        if key == "SEQUENCE" && n <= 4 {
            let (h, w) = (number(self, 0, 1.)? as i32, number(self, 1, 1.)? as i32);
            if h < 0 || w < 0 { return Err(invalid()); }
            size(h as usize, w as usize)?;
            let (start, step) = (number(self, 2, 1.)?, number(self, 3, 1.)?);
            if !(start + step * (h * w - 1) as f64).is_finite() { return Err(held()); }
            return Ok((0..h).map(|r| (0..w).map(|c| Number(start + step * (r*w+c) as f64))
                .collect()).collect());
        }
        let _context = ArrayContext::enter(None);
        let mut a = self.argument_grid(&args[0], cell)?;
        let (h, w) = (a.len(), a[0].len());
        match key {
            "TRANSPOSE" if n == 1 => Ok(transpose(a)),
            "FILTER" if n == 2 || n == 3 => {
                let mask = self.argument_grid(&args[1], cell)?;
                let across = mask.len() == 1 && mask[0].len() == w;
                if across { a = transpose(a); }
                else if mask.len() != h || mask[0].len() != 1 { return Err(invalid()); }
                let mut out = Vec::new();
                for (line, include) in a.into_iter().zip(mask.into_iter().flatten()) {
                    if self.cast_to_bool(include, cell)? { out.push(line); }
                }
                if out.is_empty() {
                    return if n == 3 { self.argument_grid(&args[2], cell) } else { Err(error(Error::CALC)) };
                }
                Ok(if across { transpose(out) } else { out })
            }
            "TAKE" | "DROP" if n == 2 || n == 3 => {
                for (i, len) in [(1, h), (2, w)] {
                    if !matches!(args.get(i), None | Some(Node::EmptyArgKind)) {
                        let amount = number(self, i, 0.)? as i32;
                        let k = (amount.unsigned_abs() as usize).min(len);
                        let cut = if amount < 0 { len-k } else { k };
                        let tail = (amount < 0) == (key == "TAKE");
                        if tail { a.drain(..cut); } else { a.truncate(cut); }
                        if a.is_empty() { return Err(error(Error::CALC)); }
                    }
                    a = transpose(a);
                }
                Ok(a)
            }
            "CHOOSECOLS" | "CHOOSEROWS" if n >= 2 => {
                if key == "CHOOSECOLS" { a = transpose(a); }
                let mut out = Vec::new();
                let mut text = 0;
                for arg in &args[1..] {
                    let indices = self.argument_grid(arg, cell)?;
                    if indices.len() > 1 && indices[0].len() > 1 { return Err(held()); }
                    for value in indices.into_iter().flatten() {
                        let i = self.cast_to_number(value, cell)? as i64;
                        if i == 0 || i.unsigned_abs() > a.len() as u64 { return Err(invalid()); }
                        let line = &a[if i < 0 { a.len() - (-i) as usize } else { i as usize - 1 }];
                        size(out.len()+1, line.len())?;
                        for v in line {
                            if let CalcResult::String(s) = v { text += s.len(); }
                        }
                        if text > MAX_GRID_TEXT { return Err(held()); }
                        out.push(line.clone());
                    }
                }
                Ok(if key == "CHOOSECOLS" { transpose(out) } else { out })
            }
            "TOCOL" | "TOROW" if n <= 3 => {
                let ignore = number(self, 1, 0.)? as i32;
                if !(0..=3).contains(&ignore) { return Err(invalid()); }
                if flag(self, 2)? { a = transpose(a); }
                let row: Vec<_> = a.into_iter().flatten().filter(|v| match v {
                    EmptyCell => ignore & 1 == 0,
                    CalcResult::Error { .. } => ignore & 2 == 0,
                    _ => true,
                }).collect();
                size(1, row.len())?;
                Ok(if key == "TOCOL" { transpose(vec![row]) } else { vec![row] })
            }
            "HSTACK" | "VSTACK" => {
                let across = key == "HSTACK";
                if across { a = transpose(a); }
                let mut width = a[0].len();
                for arg in &args[1..] {
                    let mut b = self.argument_grid(arg, cell)?;
                    if across { b = transpose(b); }
                    width = width.max(b[0].len());
                    size(a.len()+b.len(), width)?;
                    a.extend(b);
                }
                for row in &mut a { row.resize_with(width, || error(Error::NA)); }
                Ok(if across { transpose(a) } else { a })
            }
            "SORT" | "SORTBY" => {
                let mut across = false;
                let mut keys = Vec::new();
                if key == "SORT" {
                    if n > 4 { return Err(held()); }
                    across = flag(self, 3)?;
                    if across { a = transpose(a); }
                    let index = number(self, 1, 1.)? as usize;
                    if index == 0 || index > a[0].len() { return Err(invalid()); }
                    let values = a.iter().map(|r| r[index-1].clone()).collect::<Vec<_>>();
                    keys.push((values, number(self, 2, 1.)?));
                } else {
                    if n < 2 { return Err(held()); }
                    for i in (1..n).step_by(2) {
                        let by = self.argument_grid(&args[i], cell)?;
                        if i == 1 {
                            across = by.len() == 1 && by[0].len() == w;
                            if across { a = transpose(a); }
                        }
                        let shape = if across { (1,w) } else { (h,1) };
                        if (by.len(), by[0].len()) != shape { return Err(invalid()); }
                        size(keys.len()+1, a.len())?;
                        keys.push((by.into_iter().flatten().collect(), number(self, i+1, 1.)?));
                    }
                }
                let mut indices: Vec<_> = (0..a.len()).collect();
                for (values, order) in keys.into_iter().rev() {
                    if order.abs() != 1. { return Err(invalid()); }
                    if values.iter().any(CalcResult::is_error) { return Err(held()); }
                    indices.sort_by(|&x,&y| {
                        let (l,r) = (&values[x], &values[y]);
                        if order < 0. && !matches!(l, EmptyCell) && !matches!(r, EmptyCell) {
                            sort_order(r,l)
                        } else { sort_order(l,r) }
                    });
                }
                let out = indices.into_iter().map(|i| a[i].clone()).collect();
                Ok(if across { transpose(out) } else { out })
            }
            "UNIQUE" if n <= 3 => {
                let (across, once) = (flag(self, 1)?, flag(self, 2)?);
                if across { a = transpose(a); }
                if a.iter().flatten().any(CalcResult::is_error) { return Err(held()); }
                let cmp = |x: &usize, y: &usize| a[*x].iter().zip(&a[*y])
                    .map(|(l,r)| sort_order(l,r)).find(|o| !o.is_eq()).unwrap_or(std::cmp::Ordering::Equal);
                let mut indices: Vec<_> = (0..a.len()).collect();
                indices.sort_by(cmp);
                let mut keep = vec![false; a.len()];
                for group in indices.chunk_by(|x,y| cmp(x,y).is_eq()) {
                    if !once || group.len() == 1 { keep[group[0]] = true; }
                }
                let out: Grid = a.into_iter().zip(keep).filter_map(|(r,k)| k.then_some(r)).collect();
                if out.is_empty() { return Err(error(Error::CALC)); }
                Ok(if across { transpose(out) } else { out })
            }
            "MMULT" if n == 2 => {
                let b = transpose(self.argument_grid(&args[1], cell)?);
                if b[0].len() != w { return Err(invalid()); }
                size(h, b.len())?;
                let mut out = Vec::new();
                for row in &a {
                    let mut line = Vec::new();
                    for col in &b {
                        let mut sum = 0.;
                        for pair in row.iter().zip(col) {
                            match pair {
                                (Number(x), Number(y)) => sum += x*y,
                                (e, f) if e.is_error() || f.is_error() => return Err(held()),
                                _ => return Err(invalid()),
                            }
                        }
                        if !sum.is_finite() { return Err(held()); }
                        line.push(Number(sum));
                    }
                    out.push(line);
                }
                Ok(out)
            }
            "FREQUENCY" if n == 2 => {
                let numbers = |grid: Grid| grid.into_iter().flatten().filter_map(|v| match v {
                    Number(x) => Some(Ok(x)),
                    e @ CalcResult::Error { .. } => Some(Err(e)),
                    _ => None,
                }).collect::<Result<Vec<_>, _>>();
                let bins = numbers(self.argument_grid(&args[1], cell)?)?;
                if bins.windows(2).any(|p| p[0] >= p[1]) { return Err(held()); }
                size(bins.len()+1, 1)?;
                let mut counts = vec![0.; bins.len()+1];
                for x in numbers(a)? { counts[bins.partition_point(|b| *b < x)] += 1.; }
                Ok(counts.into_iter().map(|n| vec![Number(n)]).collect())
            }
            _ => Err(held()),
        }
    }
}
