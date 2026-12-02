// SPDX-License-Identifier: Apache-2.0
//! Functions GladOffice adds to IronCalc 0.7.1 (docs/spec/editors/spreadsheet.md, Formula
//! functions the headless engine adds):
//! LET, HYPERLINK, FORECAST / FORECAST.LINEAR, REGEXTEST and SUMPRODUCT, plus element-wise
//! comparison and negation over ranges and arrays so `SUMPRODUCT((A2:A9="x")*B2:B9)` and
//! `SUMPRODUCT(--(A2:A9>0))` work. Their names live outside the bitcode language tables
//! (`lookup_added`), so the tables stay byte-identical to upstream.

#[cfg(feature = "use_regex_lite")]
use regex_lite as regex;

use std::cell::RefCell;

use crate::{
    calc_result::CalcResult,
    cast::NumberOrArray,
    expressions::{
        parser::{ArrayNode, Node},
        token::{Error, OpCompare},
        types::CellReferenceIndex,
    },
    model::Model,
};

use super::{util::compare_values, Function};

/// English names of the added functions (formula text and `_xlfn.` names alike).
pub(crate) fn lookup_added(name: &str) -> Option<Function> {
    match name.to_uppercase().as_str() {
        "LET" => Some(Function::Let),
        "HYPERLINK" => Some(Function::Hyperlink),
        "FORECAST" => Some(Function::Forecast),
        "FORECAST.LINEAR" => Some(Function::ForecastLinear),
        "REGEXTEST" => Some(Function::Regextest),
        "SUMPRODUCT" => Some(Function::Sumproduct),
        _ => None,
    }
}

pub(crate) fn added_name(kind: &Function) -> Option<&'static str> {
    match kind {
        Function::Let => Some("LET"),
        Function::Hyperlink => Some("HYPERLINK"),
        Function::Forecast => Some("FORECAST"),
        Function::ForecastLinear => Some("FORECAST.LINEAR"),
        Function::Regextest => Some("REGEXTEST"),
        Function::Sumproduct => Some("SUMPRODUCT"),
        _ => None,
    }
}

thread_local! {
    /// LET bindings in force: (formula cell, upper-case name, value). Keyed by the cell so a
    /// formula evaluated on the way (another cell's) never sees this cell's names.
    static LET_SCOPE: RefCell<Vec<(CellReferenceIndex, String, CalcResult)>> =
        const { RefCell::new(Vec::new()) };
}

/// A LET name as written in a file (`_xlpm.rate`) or typed (`rate`), upper-cased.
fn let_key(name: &str) -> String {
    let upper = name.to_uppercase();
    match upper.strip_prefix("_XLPM.") {
        Some(rest) => rest.to_string(),
        None => upper,
    }
}

/// The innermost LET value bound to `name` in the formula of `cell`.
pub(crate) fn let_lookup(name: &str, cell: CellReferenceIndex) -> Option<CalcResult> {
    let key = let_key(name);
    LET_SCOPE.with(|scope| {
        scope
            .borrow()
            .iter()
            .rev()
            .find(|(owner, bound, _)| *owner == cell && *bound == key)
            .map(|(_, _, value)| value.clone())
    })
}

/// Whether the expression calls a function anywhere.
fn calls_function(node: &Node) -> bool {
    match node {
        Node::FunctionKind { .. } | Node::InvalidFunctionKind { .. } => true,
        Node::UnaryKind { right, .. } => calls_function(right),
        Node::OpSumKind { left, right, .. }
        | Node::OpProductKind { left, right, .. }
        | Node::OpPowerKind { left, right }
        | Node::OpConcatenateKind { left, right }
        | Node::CompareKind { left, right, .. }
        | Node::OpRangeKind { left, right } => calls_function(left) || calls_function(right),
        Node::ImplicitIntersection { child, .. } => calls_function(child),
        _ => false,
    }
}

fn let_name(node: &Node) -> Option<String> {
    match node {
        Node::WrongVariableKind(name) => Some(let_key(name)),
        Node::DefinedNameKind((name, _, _)) => Some(let_key(name)),
        _ => None,
    }
}

impl Model<'_> {
    /// LET(name1, value1, [name2, value2, …], calculation)
    pub(crate) fn fn_let(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() < 3 || args.len() % 2 == 0 {
            return CalcResult::new_args_number_error(cell);
        }
        let depth = LET_SCOPE.with(|scope| scope.borrow().len());
        let mut result = None;
        for pair in args[..args.len() - 1].chunks(2) {
            let Some(name) = let_name(&pair[0]) else {
                result = Some(CalcResult::new_error(
                    Error::VALUE,
                    cell,
                    "LET needs a name".to_string(),
                ));
                break;
            };
            let value = self.evaluate_node_in_context(&pair[1], cell);
            LET_SCOPE.with(|scope| scope.borrow_mut().push((cell, name, value)));
        }
        let result = result.unwrap_or_else(|| {
            self.evaluate_node_in_context(&args[args.len() - 1], cell)
        });
        LET_SCOPE.with(|scope| scope.borrow_mut().truncate(depth));
        result
    }

    /// HYPERLINK(link_location, [friendly_name]): the cell shows the friendly name, else the link.
    pub(crate) fn fn_hyperlink(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.is_empty() || args.len() > 2 {
            return CalcResult::new_args_number_error(cell);
        }
        let shown = if args.len() == 2 && !matches!(args[1], Node::EmptyArgKind) {
            &args[1]
        } else {
            &args[0]
        };
        match self.evaluate_node_in_context(shown, cell) {
            CalcResult::Range { left, right } if left == right => self.evaluate_cell(left),
            CalcResult::Range { .. } | CalcResult::Array(_) => {
                CalcResult::new_error(Error::VALUE, cell, "Expected a single value".to_string())
            }
            CalcResult::EmptyArg => CalcResult::Number(0.0),
            value => value,
        }
    }

    /// FORECAST(x, known_y's, known_x's) and FORECAST.LINEAR: the least-squares line at x.
    pub(crate) fn fn_forecast(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() != 3 {
            return CalcResult::new_args_number_error(cell);
        }
        let x = match self.get_number(&args[0], cell) {
            Ok(f) => f,
            Err(e) => return e,
        };
        let (_rows, _cols, values_y, values_x) = match self.fn_get_two_matrices(&args[1..], cell)
        {
            Ok(s) => s,
            Err(e) => return e,
        };
        if values_y.len() != values_x.len() {
            return CalcResult::new_error(Error::NA, cell, "Arrays differ in size".to_string());
        }
        let pairs: Vec<(f64, f64)> = values_x
            .iter()
            .zip(values_y.iter())
            .filter_map(|pair| match pair {
                (Some(x), Some(y)) => Some((*x, *y)),
                _ => None,
            })
            .collect();
        if pairs.is_empty() {
            return CalcResult::new_error(Error::DIV, cell, "No numeric pairs".to_string());
        }
        let n = pairs.len() as f64;
        let mean_x = pairs.iter().map(|(x, _)| x).sum::<f64>() / n;
        let mean_y = pairs.iter().map(|(_, y)| y).sum::<f64>() / n;
        let mut sxy = 0.0;
        let mut sxx = 0.0;
        for (px, py) in &pairs {
            sxy += (px - mean_x) * (py - mean_y);
            sxx += (px - mean_x) * (px - mean_x);
        }
        if sxx == 0.0 || !sxx.is_finite() {
            return CalcResult::new_error(Error::DIV, cell, "Known x's do not vary".to_string());
        }
        let slope = sxy / sxx;
        CalcResult::Number(mean_y + slope * (x - mean_x))
    }

    /// REGEXTEST(text, pattern, [case_sensitivity]): 0 (default) is case-sensitive, 1 ignores case.
    pub(crate) fn fn_regextest(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() < 2 || args.len() > 3 {
            return CalcResult::new_args_number_error(cell);
        }
        let text = match self.get_string(&args[0], cell) {
            Ok(s) => s,
            Err(e) => return e,
        };
        let pattern = match self.get_string(&args[1], cell) {
            Ok(s) => s,
            Err(e) => return e,
        };
        let ignore_case = if args.len() == 3 {
            match self.get_number(&args[2], cell) {
                Ok(f) if f == 0.0 => false,
                Ok(f) if f == 1.0 => true,
                Ok(_) => {
                    return CalcResult::new_error(
                        Error::VALUE,
                        cell,
                        "case_sensitivity must be 0 or 1".to_string(),
                    )
                }
                Err(e) => return e,
            }
        } else {
            false
        };
        match regex::RegexBuilder::new(&pattern)
            .case_insensitive(ignore_case)
            .build()
        {
            Ok(reg) => CalcResult::Boolean(reg.is_match(&text)),
            Err(_) => CalcResult::new_error(Error::VALUE, cell, "Invalid pattern".to_string()),
        }
    }

    /// SUMPRODUCT(array1, [array2], …): text, logicals and blanks in the arrays count as 0.
    /// An argument that calls a function (`ROW(A1:A3)`, `IF(…)`) would need array evaluation
    /// of that function, which this engine lacks (it answers one value): such a formula is
    /// #NAME? here, i.e. not computed, and Excel computes it on open.
    pub(crate) fn fn_sumproduct(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.is_empty() || args.len() > 255 {
            return CalcResult::new_args_number_error(cell);
        }
        if args.iter().any(calls_function) {
            return CalcResult::new_error(
                Error::NAME,
                cell,
                "SUMPRODUCT over a function's array result is not computed here".to_string(),
            );
        }
        let mut product: Option<Vec<Vec<f64>>> = None;
        for arg in args {
            let grid = match self.get_number_or_array(arg, cell) {
                Ok(NumberOrArray::Number(f)) => vec![vec![f]],
                Ok(NumberOrArray::Array(rows)) => {
                    let mut grid = Vec::with_capacity(rows.len());
                    for row in rows {
                        let mut out = Vec::with_capacity(row.len());
                        for value in row {
                            match value {
                                ArrayNode::Number(f) => out.push(f),
                                ArrayNode::Error(error) => {
                                    return CalcResult::new_error(error, cell, String::new())
                                }
                                _ => out.push(0.0),
                            }
                        }
                        grid.push(out);
                    }
                    grid
                }
                Err(error) => return error,
            };
            product = Some(match product {
                None => grid,
                Some(previous) => {
                    let same = previous.len() == grid.len()
                        && previous.iter().zip(&grid).all(|(a, b)| a.len() == b.len());
                    if !same {
                        return CalcResult::new_error(
                            Error::VALUE,
                            cell,
                            "SUMPRODUCT arrays must be the same size".to_string(),
                        );
                    }
                    previous
                        .iter()
                        .zip(&grid)
                        .map(|(a, b)| a.iter().zip(b).map(|(x, y)| x * y).collect())
                        .collect()
                }
            });
        }
        let total = product
            .unwrap_or_default()
            .iter()
            .flatten()
            .sum::<f64>();
        CalcResult::Number(total)
    }

    /// `range = value`, `array > array`, … element by element (Excel's array comparison);
    /// None when neither side is a range or an array, so the scalar path runs unchanged.
    pub(crate) fn compare_elementwise(
        &mut self,
        kind: &OpCompare,
        left: &CalcResult,
        right: &CalcResult,
        cell: CellReferenceIndex,
    ) -> Option<CalcResult> {
        let is_grid = |value: &CalcResult| {
            matches!(value, CalcResult::Array(_))
                || matches!(value, CalcResult::Range { left, right } if left != right)
        };
        if !is_grid(left) && !is_grid(right) {
            return None;
        }
        let l = self.grid_of(left);
        let r = self.grid_of(right);
        let rows = l.len().max(r.len());
        let columns = l
            .iter()
            .chain(r.iter())
            .map(|row| row.len())
            .max()
            .unwrap_or(0);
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
        let _ = cell;
        Some(CalcResult::Array(out))
    }

    /// `-range`, `--array`: negation element by element; None for a scalar operand.
    pub(crate) fn negate_elementwise(
        &mut self,
        value: &CalcResult,
        percent: bool,
    ) -> Option<CalcResult> {
        let is_grid = matches!(value, CalcResult::Array(_))
            || matches!(value, CalcResult::Range { left, right } if left != right);
        if !is_grid {
            return None;
        }
        let rows = self
            .grid_of(value)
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
        Some(CalcResult::Array(rows))
    }

    /// A range's or an array's values as a grid of scalars; a scalar is a 1×1 grid.
    fn grid_of(&mut self, value: &CalcResult) -> Vec<Vec<CalcResult>> {
        match value {
            CalcResult::Range { left, right } if left.sheet == right.sheet => (left.row
                ..=right.row)
                .map(|row| {
                    (left.column..=right.column)
                        .map(|column| {
                            self.evaluate_cell(CellReferenceIndex {
                                sheet: left.sheet,
                                row,
                                column,
                            })
                        })
                        .collect()
                })
                .collect(),
            CalcResult::Array(rows) => rows
                .iter()
                .map(|row| {
                    row.iter()
                        .map(|node| match node {
                            ArrayNode::Number(f) => CalcResult::Number(*f),
                            ArrayNode::Boolean(b) => CalcResult::Boolean(*b),
                            ArrayNode::String(s) => CalcResult::String(s.clone()),
                            ArrayNode::Error(error) => CalcResult::Error {
                                error: error.clone(),
                                origin: CellReferenceIndex {
                                    sheet: 0,
                                    row: 0,
                                    column: 0,
                                },
                                message: String::new(),
                            },
                        })
                        .collect()
                })
                .collect(),
            other => vec![vec![other.clone()]],
        }
    }
}
