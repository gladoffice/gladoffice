// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! Functions GladOffice adds to IronCalc 0.7.1 (docs/spec/editors/spreadsheet.md, Formula
//! functions the headless engine adds): LET, HYPERLINK, FORECAST / FORECAST.LINEAR,
//! REGEXTEST and SUMPRODUCT, with element-wise comparison and negation inside SUMPRODUCT
//! (`arrays.rs`). Their names live outside the bitcode language tables (`lookup_added`), so
//! the tables stay byte-identical to upstream.
//!
//! Where this engine is not sure it matches Excel it answers "not computed" (`not_computed`):
//! #NAME?, which the save, the recalculation overlay and the CLI treat as "keep the value
//! the file stores". The whole formula is then not computed, even under IFERROR, and so is
//! every formula that reads its result.

mod arrays;
mod excel;
pub(crate) use excel::decimal;
pub(crate) use arrays::{refuse_large_range, refuse_large_text};
mod index_array;
mod statistics;
mod regex_subset;

#[cfg(feature = "use_regex_lite")]
use regex_lite as regex;

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use crate::{
    calc_result::CalcResult,
    constants::LAST_ROW,
    expressions::{parser::Node, token::Error, types::CellReferenceIndex},
    model::Model,
};

use super::Function;
use arrays::{legacy_form, shape_of, ArrayContext, ScalarContext, MAX_ARRAY_CELLS};
use regex_subset::{number_text, safe_pattern, strict_number};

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

const NOT_COMPUTED: &str = "Not computed here";
/// The most nodes the LETs of one formula may write out, all of their evaluations together.
const MAX_LET_NODES: usize = 20_000;

thread_local! {
    /// The formula being evaluated met something this engine does not compute.
    static FORMULA_NOT_COMPUTED: Cell<bool> = const { Cell::new(false) };
    /// What is left of the formula's LET budget (MAX_LET_NODES).
    static LET_BUDGET: Cell<usize> = const { Cell::new(MAX_LET_NODES) };
    /// Numbers the names of nested LETs, so none can capture a name from outside.
    static FRESH_NAMES: Cell<u64> = const { Cell::new(0) };
    /// The last row any sheet uses, for this evaluation (`used_rows`).
    static USED_ROWS: Cell<Option<i32>> = const { Cell::new(None) };
    /// Compiled REGEXTEST patterns (None: refused), by pattern and case.
    static PATTERNS: RefCell<HashMap<(String, bool), Option<regex::Regex>>> =
        RefCell::new(HashMap::new());
    /// The computed LET values in scope, by the name their uses are written with
    /// (`fn_let`, `let_value`).
    static LET_VALUES: RefCell<HashMap<String, LetValue>> = RefCell::new(HashMap::new());
}

/// A LET value computed once per context it is read in (`context_key`): its expression and
/// the results so far, each with whether it met something not computed.
struct LetValue {
    expression: Rc<Node>,
    shape: LetShape,
    results: Vec<((bool, Option<i32>), CalcResult, bool)>,
}

/// What SUMPRODUCT reads from a computed LET value's expression, worked out once when it is
/// bound, so a name read twice in the next value is not walked twice (`t2,t1+t1`: walking
/// the expressions again would double at every name).
#[derive(Clone, Copy)]
struct LetShape {
    calls_function: bool,
    whole_columns_only: bool,
    has_whole_column: bool,
}

impl LetShape {
    fn of(expression: &Node) -> Self {
        LetShape {
            calls_function: calls_function(expression),
            whole_columns_only: whole_columns_only(expression),
            has_whole_column: has_whole_column(expression),
        }
    }
}

/// The shape of a computed LET value's name (None for any other node).
fn let_shape(node: &Node) -> Option<LetShape> {
    let Node::WrongVariableKind(name) = node else {
        return None;
    };
    LET_VALUES.with(|values| values.borrow().get(name).map(|value| value.shape))
}

/// Whether the node is a computed LET value's name (ISREF then reads its value,
/// `information.rs`: a reference only when this call resolved one).
pub(crate) fn is_let_value(node: &Node) -> bool {
    let_shape(node).is_some()
}

/// A LET's computed values leave scope when it returns, however it returns.
struct LetValues(Vec<String>);

impl Drop for LetValues {
    fn drop(&mut self) {
        LET_VALUES.with(|values| {
            let mut values = values.borrow_mut();
            for name in &self.0 {
                values.remove(name);
            }
        });
    }
}

/// Excel's longest text in a cell or a formula's value, in characters.
pub(crate) const MAX_TEXT: usize = 32_767;

/// A text past `MAX_TEXT`: #VALUE!, as Excel answers (`REPT`, `&`, any function's result).
pub(crate) fn text_too_long(cell: CellReferenceIndex) -> CalcResult {
    CalcResult::new_error(
        Error::VALUE,
        cell,
        "Text longer than 32,767 characters".to_string(),
    )
}

/// A text's length in UTF-16 units, the unit of Excel's limit (an emoji counts 2).
pub(crate) fn text_units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// TEXT's formatter when the host brings its own (the CLI brings the editor's, so both answer
/// alike; docs/spec/editors/spreadsheet.md, TEXT): the value (a number, or a text) and the
/// format code give the text, None #VALUE!. Without one, IronCalc's own formats.
pub type TextFormat = Box<dyn Fn(Result<f64, &str>, &str) -> Option<String>>;

thread_local! {
    static TEXT_FORMAT: RefCell<Option<TextFormat>> = const { RefCell::new(None) };
}

pub(crate) fn set_text_format(format: Option<TextFormat>) {
    TEXT_FORMAT.with(|slot| *slot.borrow_mut() = format);
}

impl Model<'_> {
    /// TEXT of `value` under the code `code` evaluates to, by the host's formatter; None when
    /// there is none.
    pub(crate) fn host_text(
        &mut self,
        value: Result<f64, &str>,
        code: &Node,
        cell: CellReferenceIndex,
    ) -> Option<CalcResult> {
        if TEXT_FORMAT.with(|slot| slot.borrow().is_none()) {
            return None;
        }
        let code = match self.get_string(code, cell) {
            Ok(code) => code,
            Err(error) => return Some(error),
        };
        let text = TEXT_FORMAT.with(|slot| slot.borrow().as_ref().and_then(|f| f(value, &code)));
        Some(match text {
            Some(text) => CalcResult::String(text),
            None => CalcResult::new_error(Error::VALUE, cell, "Invalid format code".to_string()),
        })
    }
}

/// A finite non-zero number as mantissa in [1, 2) (sign kept) and binary exponent.
fn split_binary(value: f64) -> (f64, i32) {
    // a subnormal is scaled into the normal range first
    let (value, shift) = if value.abs() < f64::MIN_POSITIVE {
        (value * 2f64.powi(64), -64)
    } else {
        (value, 0)
    };
    let exponent = ((value.to_bits() >> 52) & 0x7ff) as i32 - 1023;
    (value / 2f64.powi(exponent), exponent + shift)
}

/// The product of `factors` divided by `divisor`, with no partial result overflowing or
/// underflowing: mantissas and exponents are combined apart, and the exponent applied once
/// at the end (0 for a zero factor; ±infinity or 0 only when the result itself is out of
/// range).
fn scaled_product(factors: &[f64], divisor: f64) -> f64 {
    if factors.contains(&0.0) {
        return 0.0;
    }
    let (mut mantissa, mut exponent) = (1.0, 0i32);
    for factor in factors {
        let (m, e) = split_binary(*factor);
        mantissa *= m;
        exponent += e;
    }
    let (m, e) = split_binary(divisor);
    mantissa /= m;
    exponent -= e;
    // applied in steps that stay inside the exponent range
    while exponent > 0 {
        let step = exponent.min(1000);
        mantissa *= 2f64.powi(step);
        exponent -= step;
    }
    while exponent < 0 {
        let step = exponent.max(-1000);
        mantissa *= 2f64.powi(step);
        exponent -= step;
    }
    mantissa
}

/// The predicted length of a text being built (`&`, CONCAT, CONCATENATE, TEXTJOIN, REPT,
/// SUBSTITUTE), counted before anything is allocated: `take` is false once it would pass
/// `MAX_TEXT`, and the builder answers `text_too_long`.
#[derive(Default)]
pub(crate) struct TextBudget(usize);

impl TextBudget {
    pub(crate) fn take(&mut self, units: usize) -> bool {
        self.0 = self.0.saturating_add(units);
        self.0 <= MAX_TEXT
    }

    pub(crate) fn take_text(&mut self, text: &str) -> bool {
        self.take(text_units(text))
    }
}

/// #NAME?, "not computed here": the formula keeps the value the file stores.
pub(crate) fn not_computed(cell: CellReferenceIndex, reason: &str) -> CalcResult {
    FORMULA_NOT_COMPUTED.with(|flag| flag.set(true));
    CalcResult::new_error(Error::NAME, cell, format!("{NOT_COMPUTED}: {reason}"))
}

/// The text DATEVALUE and VALUE read: an input method's full-width signs as half-width ones.
pub(crate) fn half_width(text: &str) -> String {
    let half = |c| match c {
        '\u{ff01}'..='\u{ff5e}' => char::from_u32(c as u32 - 0xfee0).unwrap_or(c),
        _ => c,
    };
    text.chars().map(half).collect()
}

/// A text DATEVALUE or VALUE could not read. Excel reads a date in Chinese, Japanese or Korean
/// words only where the computer's region writes it so, which this engine does not know.
pub(crate) fn unread_text(text: &str, cell: CellReferenceIndex, message: &str) -> CalcResult {
    if text.trim_start().starts_with(|c: char| c.is_ascii_digit()) && text.contains(['月', '월']) {
        return not_computed(cell, "a date in words");
    }
    CalcResult::new_error(Error::VALUE, cell, message.to_string())
}

pub(crate) fn is_not_computed(value: &CalcResult) -> bool {
    matches!(value, CalcResult::Error { message, .. } if message.starts_with(NOT_COMPUTED))
}

/// A LET name as written in a file (`_xlpm.rate`) or typed (`rate`), upper-cased.
fn let_key(name: &str) -> String {
    let upper = name.to_uppercase();
    match upper.strip_prefix("_XLPM.") {
        Some(rest) => rest.to_string(),
        None => upper,
    }
}

fn let_name(node: &Node) -> Option<String> {
    match node {
        Node::WrongVariableKind(name) => Some(let_key(name)),
        Node::DefinedNameKind((name, _, _)) => Some(let_key(name)),
        _ => None,
    }
}

/// Whether the expression calls a function anywhere.
fn calls_function(node: &Node) -> bool {
    match node {
        Node::FunctionKind { .. } | Node::InvalidFunctionKind { .. } => true,
        Node::WrongVariableKind(_) => let_shape(node).is_some_and(|shape| shape.calls_function),
        _ => children(node).into_iter().any(calls_function),
    }
}

/// Whether a LET value is worth computing once: anything but a single reference, name or
/// constant, which stay written out so a function can read them as such (`ROW(x)`).
fn is_computed(node: &Node) -> bool {
    matches!(
        node,
        Node::FunctionKind { .. } | Node::InvalidFunctionKind { .. }
    ) || !children(node).is_empty()
}

/// Whether the expression calls RAND or RANDBETWEEN anywhere.
fn is_volatile(node: &Node) -> bool {
    match node {
        Node::FunctionKind {
            kind: Function::Rand | Function::Randbetween,
            ..
        } => true,
        _ => children(node).into_iter().any(is_volatile),
    }
}

fn children(node: &Node) -> Vec<&Node> {
    match node {
        Node::FunctionKind { args, .. } | Node::InvalidFunctionKind { args, .. } => {
            args.iter().collect()
        }
        Node::UnaryKind { right, .. } => vec![right],
        Node::ImplicitIntersection { child, .. } => vec![child],
        Node::OpSumKind { left, right, .. }
        | Node::OpProductKind { left, right, .. }
        | Node::OpPowerKind { left, right }
        | Node::OpConcatenateKind { left, right }
        | Node::CompareKind { left, right, .. }
        | Node::OpRangeKind { left, right } => vec![left, right],
        _ => vec![],
    }
}

/// The nodes a copy of `node` writes: an array constant counts every element.
fn node_count(node: &Node) -> usize {
    let own = match node {
        Node::ArrayKind(rows) => rows.iter().map(Vec::len).sum::<usize>(),
        _ => 0,
    };
    1 + own + children(node).into_iter().map(node_count).sum::<usize>()
}

/// Takes `nodes` from the formula's LET budget; false (and the budget spent) when it is short.
fn spend(nodes: usize) -> bool {
    LET_BUDGET.with(|budget| match budget.get().checked_sub(nodes) {
        Some(left) => {
            budget.set(left);
            true
        }
        None => {
            budget.set(0);
            false
        }
    })
}

/// A name no formula can spell, for a nested LET's own name.
fn fresh_name() -> String {
    let number = FRESH_NAMES.with(|count| {
        count.set(count.get().wrapping_add(1));
        count.get()
    });
    format!("\u{1}{number}")
}

/// A LET name in scope: its expression (shared, so a nested LET's copy of the scope copies
/// no expression) and that expression's size.
type Binding = (String, Rc<Node>, usize);

/// Replaces the LET names in scope by their expressions, every node written paid from the
/// formula's LET budget (None when it runs out). A nested LET's own names are renamed first,
/// so an expression put in from outside keeps meaning what it meant there
/// (`LET(x,Rate,LET(Rate,2,x))` is the workbook's Rate).
fn substitute(node: &Node, scope: &[Binding]) -> Option<Node> {
    let boxed = |child: &Node| substitute(child, scope).map(Box::new);
    if let Node::WrongVariableKind(_) | Node::DefinedNameKind(_) = node {
        let key = let_name(node).unwrap_or_default();
        return match scope.iter().rev().find(|(name, _, _)| *name == key) {
            Some((_, value, size)) => spend(*size).then(|| (**value).clone()),
            None => spend(1).then(|| node.clone()),
        };
    }
    if !spend(1) {
        return None;
    }
    Some(match node {
        Node::FunctionKind {
            kind: Function::Let,
            args,
        } => {
            let mut inner: Vec<Binding> = scope.to_vec();
            let mut renamed: Vec<(String, String)> = Vec::new();
            let mut out = Vec::with_capacity(args.len());
            for (index, arg) in args.iter().enumerate() {
                let declaration = index % 2 == 0 && index + 1 < args.len();
                let name = if declaration { let_name(arg) } else { None };
                if let Some(name) = name {
                    // the same name twice keeps one new name, so the LET still refuses it
                    let fresh = match renamed.iter().find(|(old, _)| *old == name) {
                        Some((_, fresh)) => fresh.clone(),
                        None => {
                            let fresh = fresh_name();
                            renamed.push((name, fresh.clone()));
                            fresh
                        }
                    };
                    out.push(Node::WrongVariableKind(fresh));
                } else if declaration {
                    out.push(arg.clone());
                } else {
                    out.push(substitute(arg, &inner)?);
                    if index % 2 == 1 {
                        if let Some(name) = let_name(&args[index - 1]) {
                            let fresh = renamed.iter().find(|(old, _)| *old == name)?.1.clone();
                            inner.retain(|(bound, _, _)| *bound != name);
                            inner.push((name, Rc::new(Node::WrongVariableKind(fresh)), 1));
                        }
                    }
                }
            }
            Node::FunctionKind {
                kind: Function::Let,
                args: out,
            }
        }
        Node::FunctionKind { kind, args } => Node::FunctionKind {
            kind: kind.clone(),
            args: args
                .iter()
                .map(|arg| substitute(arg, scope))
                .collect::<Option<_>>()?,
        },
        Node::InvalidFunctionKind { name, args } => Node::InvalidFunctionKind {
            name: name.clone(),
            args: args
                .iter()
                .map(|arg| substitute(arg, scope))
                .collect::<Option<_>>()?,
        },
        Node::UnaryKind { kind, right } => Node::UnaryKind {
            kind: kind.clone(),
            right: boxed(right)?,
        },
        Node::ImplicitIntersection { automatic, child } => Node::ImplicitIntersection {
            automatic: *automatic,
            child: boxed(child)?,
        },
        Node::OpSumKind { kind, left, right } => Node::OpSumKind {
            kind: kind.clone(),
            left: boxed(left)?,
            right: boxed(right)?,
        },
        Node::OpProductKind { kind, left, right } => Node::OpProductKind {
            kind: kind.clone(),
            left: boxed(left)?,
            right: boxed(right)?,
        },
        Node::OpPowerKind { left, right } => Node::OpPowerKind {
            left: boxed(left)?,
            right: boxed(right)?,
        },
        Node::OpConcatenateKind { left, right } => Node::OpConcatenateKind {
            left: boxed(left)?,
            right: boxed(right)?,
        },
        Node::CompareKind { kind, left, right } => Node::CompareKind {
            kind: kind.clone(),
            left: boxed(left)?,
            right: boxed(right)?,
        },
        Node::OpRangeKind { left, right } => Node::OpRangeKind {
            left: boxed(left)?,
            right: boxed(right)?,
        },
        // an array constant's elements are written out too
        other => {
            if !spend(node_count(other) - 1) {
                return None;
            }
            other.clone()
        }
    })
}

/// Whether the range spans every row of its columns (`A:A`, `B1:B1048576`).
fn is_whole_column(node: &Node) -> bool {
    matches!(
        node,
        Node::RangeKind {
            row1: 1,
            row2: LAST_ROW,
            absolute_row1: true,
            absolute_row2: true,
            ..
        }
    )
}

/// For SUMPRODUCT over whole columns: every range in the arguments is a whole column, and
/// nothing else could hold rows of another size (names, multi-row array constants).
fn whole_columns_only(node: &Node) -> bool {
    match node {
        Node::RangeKind { .. } => is_whole_column(node),
        Node::WrongVariableKind(_) => let_shape(node).is_some_and(|shape| shape.whole_columns_only),
        Node::DefinedNameKind(_) | Node::OpRangeKind { .. } => false,
        Node::ArrayKind(rows) => rows.len() <= 1,
        _ => children(node).into_iter().all(whole_columns_only),
    }
}

fn has_whole_column(node: &Node) -> bool {
    is_whole_column(node)
        || let_shape(node).is_some_and(|shape| shape.has_whole_column)
        || children(node).into_iter().any(has_whole_column)
}

impl Model<'_> {
    /// A formula cell's evaluation: a scalar context of its own, and "not computed" for the
    /// whole formula when any part of it was.
    pub(crate) fn evaluate_formula(&mut self, node: &Node, cell: CellReferenceIndex) -> CalcResult {
        let _scalar = ScalarContext::enter();
        let outer = FORMULA_NOT_COMPUTED.with(|flag| flag.replace(false));
        let outer_budget = LET_BUDGET.with(|budget| budget.replace(MAX_LET_NODES));
        let result = match legacy_form(node) {
            Some(legacy) => self.evaluate_node_in_context(&legacy, cell),
            None => self.evaluate_node_in_context(node, cell),
        };
        LET_BUDGET.with(|budget| budget.set(outer_budget));
        let inner = FORMULA_NOT_COMPUTED.with(|flag| flag.replace(outer));
        if inner {
            // a formula reading this one is not computed either
            FORMULA_NOT_COMPUTED.with(|flag| flag.set(true));
            if !is_not_computed(&result) {
                return CalcResult::new_error(Error::NAME, cell, NOT_COMPUTED.to_string());
            }
        }
        result
    }

    /// A formula's stored result read again: one not computed spreads to its reader.
    pub(crate) fn note_evaluated(&self, value: &CalcResult) {
        if is_not_computed(value) {
            FORMULA_NOT_COMPUTED.with(|flag| flag.set(true));
        }
    }

    /// LET(name1, value1, [name2, value2, …], calculation). A name that is a reference,
    /// another name or a constant is replaced by it, so a reference stays a reference
    /// (`ROW(x)`); any other value is computed once, where it is first read
    /// (`let_value`), and SUMPRODUCT still sees what it stands for.
    pub(crate) fn fn_let(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() < 3 || args.len() % 2 == 0 {
            return CalcResult::new_args_number_error(cell);
        }
        const TOO_LARGE: &str = "a LET too large once written out";
        let mut scope: Vec<Binding> = Vec::new();
        let mut computed = LetValues(Vec::new());
        for pair in args[..args.len() - 1].chunks(2) {
            let Some(name) = let_name(&pair[0]) else {
                return CalcResult::new_error(Error::VALUE, cell, "LET needs a name".to_string());
            };
            if scope.iter().any(|(bound, _, _)| *bound == name) {
                // Excel refuses the formula
                return not_computed(cell, "a LET name declared twice");
            }
            if is_volatile(&pair[1]) {
                return not_computed(cell, "a LET value that changes on every calculation");
            }
            let Some(value) = substitute(&pair[1], &scope) else {
                return not_computed(cell, TOO_LARGE);
            };
            if is_computed(&value) {
                let fresh = fresh_name();
                let shape = LetShape::of(&value);
                LET_VALUES.with(|values| {
                    values.borrow_mut().insert(
                        fresh.clone(),
                        LetValue {
                            expression: Rc::new(value),
                            shape,
                            results: Vec::new(),
                        },
                    )
                });
                computed.0.push(fresh.clone());
                scope.push((name, Rc::new(Node::WrongVariableKind(fresh)), 1));
            } else {
                let size = node_count(&value);
                scope.push((name, Rc::new(value), size));
            }
        }
        let Some(calculation) = substitute(&args[args.len() - 1], &scope) else {
            return not_computed(cell, TOO_LARGE);
        };
        self.evaluate_node_in_context(&calculation, cell)
    }

    /// A computed LET value read (`fn_let`): evaluated the first time it is read in this
    /// context, the same result after; None for a name that is not one.
    pub(crate) fn let_value(&mut self, name: &str, cell: CellReferenceIndex) -> Option<CalcResult> {
        let context = arrays::context_key();
        let (expression, known) = LET_VALUES.with(|values| {
            let values = values.borrow();
            let value = values.get(name)?;
            let known = value
                .results
                .iter()
                .find(|(key, _, _)| *key == context)
                .map(|(_, result, missed)| (result.clone(), *missed));
            Some((value.expression.clone(), known))
        })?;
        if let Some((result, missed)) = known {
            if missed {
                FORMULA_NOT_COMPUTED.with(|flag| flag.set(true));
            }
            return Some(result);
        }
        let outer = FORMULA_NOT_COMPUTED.with(|flag| flag.replace(false));
        let result = self.evaluate_node_in_context(&expression, cell);
        let missed = FORMULA_NOT_COMPUTED.with(|flag| flag.replace(outer));
        if missed {
            FORMULA_NOT_COMPUTED.with(|flag| flag.set(true));
        }
        LET_VALUES.with(|values| {
            if let Some(value) = values.borrow_mut().get_mut(name) {
                value.results.push((context, result.clone(), missed));
            }
        });
        Some(result)
    }

    /// HYPERLINK(link_location, [friendly_name]): the cell shows the friendly name, else the
    /// link; an error in the link is the result.
    pub(crate) fn fn_hyperlink(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.is_empty() || args.len() > 2 {
            return CalcResult::new_args_number_error(cell);
        }
        let link = self.hyperlink_part(&args[0], cell);
        if link.is_error() {
            return link;
        }
        if args.len() == 2 && !matches!(args[1], Node::EmptyArgKind) {
            return self.hyperlink_part(&args[1], cell);
        }
        link
    }

    fn hyperlink_part(&mut self, node: &Node, cell: CellReferenceIndex) -> CalcResult {
        match self.evaluate_node_in_context(node, cell) {
            CalcResult::Range { left, right } if left == right => self.evaluate_cell(left),
            CalcResult::Range { .. } | CalcResult::Array(_) => {
                not_computed(cell, "HYPERLINK over an array")
            }
            CalcResult::EmptyArg => CalcResult::Number(0.0),
            value => value,
        }
    }

    /// A FORECAST list as written: a range, an array or one number.
    fn forecast_list(
        &mut self,
        node: &Node,
        cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        match self.evaluate_node_in_context(node, cell) {
            value @ (CalcResult::Range { .. } | CalcResult::Array(_) | CalcResult::Number(_)) => {
                Ok(value)
            }
            error @ CalcResult::Error { .. } => Err(error),
            _ => Err(CalcResult::new_error(
                Error::VALUE,
                cell,
                "Expected numbers".to_string(),
            )),
        }
    }

    /// The values of a FORECAST list (a whole column cut to `cut_rows`); None for what is
    /// not a number.
    fn forecast_values(
        &mut self,
        list: CalcResult,
        cut_rows: Option<i32>,
        cell: CellReferenceIndex,
    ) -> Result<Vec<Option<f64>>, CalcResult> {
        let list = match (list, cut_rows) {
            (CalcResult::Range { left, mut right }, Some(rows)) => {
                right.row = rows;
                CalcResult::Range { left, right }
            }
            (list, _) => list,
        };
        let mut values = Vec::new();
        for value in self.grid_of(&list, cell)?.into_iter().flatten() {
            match value {
                CalcResult::Number(f) => values.push(Some(f)),
                error @ CalcResult::Error { .. } => return Err(error),
                _ => values.push(None),
            }
        }
        Ok(values)
    }

    /// Forgets what the last evaluation learned about the workbook (`Model::evaluate`).
    pub(crate) fn begin_evaluation(&self) {
        USED_ROWS.with(|rows| rows.set(None));
    }

    /// The last row any sheet uses, worked out once per evaluation.
    pub(crate) fn used_rows(&self) -> i32 {
        if let Some(rows) = USED_ROWS.with(Cell::get) {
            return rows;
        }
        let rows = self
            .workbook
            .worksheets
            .iter()
            .map(|sheet| sheet.dimension().max_row)
            .max()
            .unwrap_or(1);
        USED_ROWS.with(|cached| cached.set(Some(rows)));
        rows
    }

    /// FORECAST(x, known_y's, known_x's) and FORECAST.LINEAR: the least-squares line at x.
    /// The lists' sizes are compared as written; only when both are whole columns are they
    /// cut to the used rows (the rows below hold no pairs).
    pub(crate) fn fn_forecast(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() != 3 {
            return CalcResult::new_args_number_error(cell);
        }
        let x = match self.get_number(&args[0], cell) {
            Ok(f) => f,
            Err(e) => return e,
        };
        let ys = match self.forecast_list(&args[1], cell) {
            Ok(list) => list,
            Err(error) => return error,
        };
        let xs = match self.forecast_list(&args[2], cell) {
            Ok(list) => list,
            Err(error) => return error,
        };
        let count = |list: &CalcResult| {
            let (rows, columns) = shape_of(list);
            rows * columns
        };
        if count(&ys) != count(&xs) {
            return CalcResult::new_error(Error::NA, cell, "Arrays differ in size".to_string());
        }
        let whole = |list: &CalcResult| matches!(list, CalcResult::Range { left, right } if left.row == 1 && right.row == LAST_ROW);
        let cut_rows = (whole(&ys) && whole(&xs)).then(|| self.used_rows());
        let ys = match self.forecast_values(ys, cut_rows, cell) {
            Ok(values) => values,
            Err(error) => return error,
        };
        let xs = match self.forecast_values(xs, cut_rows, cell) {
            Ok(values) => values,
            Err(error) => return error,
        };
        let pairs: Vec<(f64, f64)> = xs
            .iter()
            .zip(ys.iter())
            .filter_map(|pair| match pair {
                (Some(x), Some(y)) => Some((*x, *y)),
                _ => None,
            })
            .collect();
        let Some(&(first_x, _)) = pairs.first() else {
            return CalcResult::new_error(Error::DIV, cell, "No numeric pairs".to_string());
        };
        if pairs.iter().all(|(px, _)| *px == first_x) {
            return CalcResult::new_error(Error::DIV, cell, "Known x's do not vary".to_string());
        }
        // x's and y's past a quarter of the largest number are divided by 4 (exact, a power
        // of two), so no mean, deviation or distance below can overflow: each then lies
        // within half the largest number (`{-1.6E308,1.6E308,…}`: -1.6E308 minus the mean,
        // 0.96E308, is -2.56E308). The x scale cancels in the slope × distance; the y scale
        // is applied to the result.
        let quarter = f64::MAX / 4.0;
        let largest_x = pairs.iter().map(|(px, _)| px.abs()).fold(x.abs(), f64::max);
        let largest_y = pairs.iter().map(|(_, py)| py.abs()).fold(0.0, f64::max);
        let x_unit = if largest_x > quarter { 4.0 } else { 1.0 };
        let y_unit = if largest_y > quarter { 4.0 } else { 1.0 };
        let x = x / x_unit;
        let pairs: Vec<(f64, f64)> = pairs
            .iter()
            .map(|(px, py)| (px / x_unit, py / y_unit))
            .collect();
        let n = pairs.len() as f64;
        // each value divided first, so a sum near the largest number cannot overflow
        let mean_x = pairs.iter().map(|(x, _)| x / n).sum::<f64>();
        let mean_y = pairs.iter().map(|(_, y)| y / n).sum::<f64>();
        // deviations scaled to at most 1 before they are multiplied, so their squares and
        // products cannot overflow (`{-1E200,1E200}`)
        let scale_x = pairs
            .iter()
            .map(|(px, _)| (px - mean_x).abs())
            .fold(0.0, f64::max);
        let scale_y = pairs
            .iter()
            .map(|(_, py)| (py - mean_y).abs())
            .fold(0.0, f64::max);
        if scale_x == 0.0 {
            return CalcResult::new_error(Error::DIV, cell, "Known x's do not vary".to_string());
        }
        if !scale_x.is_finite() || !scale_y.is_finite() {
            return CalcResult::new_error(Error::NUM, cell, "The values overflow".to_string());
        }
        if scale_y == 0.0 {
            return CalcResult::Number(mean_y * y_unit);
        }
        let mut sxy = 0.0;
        let mut sxx = 0.0;
        for (px, py) in &pairs {
            let dx = (px - mean_x) / scale_x;
            sxy += dx * ((py - mean_y) / scale_y);
            sxx += dx * dx;
        }
        // slope × distance = (sxy/sxx) × scale_y × (x - mean_x) / scale_x, multiplied as
        // mantissas and binary exponents so no partial product underflows or overflows on
        // its way (`FORECAST(1E200,{-1E-200,1E-200},{-1E200,1E200})` is 1E-200 although its
        // slope, 1E-400, is no f64; a steep `FORECAST(0,{0,1E300},{0,1E-10})` too)
        let distance = x - mean_x;
        let value = (mean_y + scaled_product(&[sxy / sxx, scale_y, distance], scale_x)) * y_unit;
        if !value.is_finite() {
            return CalcResult::new_error(Error::NUM, cell, "The forecast overflows".to_string());
        }
        CalcResult::Number(value)
    }

    /// One scalar REGEXTEST argument as text: one cell of a range, the 15-digit text of a
    /// number; an array or a larger range is not computed (Excel would spill).
    fn regex_argument(
        &mut self,
        node: &Node,
        cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        let value = match self.evaluate_node_in_context(node, cell) {
            CalcResult::Range { left, right } if left == right => self.evaluate_cell(left),
            CalcResult::Range { .. } | CalcResult::Array(_) => {
                return Err(not_computed(cell, "REGEXTEST over an array"))
            }
            value => value,
        };
        if value.is_error() {
            return Err(value);
        }
        Ok(value)
    }

    fn regex_text(&mut self, node: &Node, cell: CellReferenceIndex) -> Result<String, CalcResult> {
        match self.regex_argument(node, cell)? {
            CalcResult::Number(f) => {
                number_text(f).ok_or_else(|| not_computed(cell, "a number REGEXTEST reads as text"))
            }
            CalcResult::String(s) => Ok(s),
            CalcResult::Boolean(b) => Ok(if b { "TRUE" } else { "FALSE" }.to_string()),
            _ => Ok(String::new()),
        }
    }

    /// REGEXTEST(text, pattern, [case_sensitivity]): 0 (default) is case-sensitive, 1 ignores
    /// case; the pattern must be in the subset both engines compute alike (`regex_subset.rs`).
    pub(crate) fn fn_regextest(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.len() < 2 || args.len() > 3 {
            return CalcResult::new_args_number_error(cell);
        }
        let text = match self.regex_text(&args[0], cell) {
            Ok(s) => s,
            Err(e) => return e,
        };
        let pattern = match self.regex_text(&args[1], cell) {
            Ok(s) => s,
            Err(e) => return e,
        };
        let mode = if args.len() == 3 {
            let value = match self.regex_argument(&args[2], cell) {
                Ok(value) => value,
                Err(e) => return e,
            };
            match value {
                CalcResult::Number(f) => Some(f),
                CalcResult::Boolean(b) => Some(if b { 1.0 } else { 0.0 }),
                CalcResult::String(s) => strict_number(&s),
                _ => Some(0.0),
            }
        } else {
            Some(0.0)
        };
        let ignore_case = match mode {
            Some(f) if f == 0.0 => false,
            Some(f) if f == 1.0 => true,
            _ => {
                return CalcResult::new_error(
                    Error::VALUE,
                    cell,
                    "case_sensitivity must be 0 or 1".to_string(),
                )
            }
        };
        let Some(normal) = safe_pattern(&pattern, &text) else {
            return not_computed(cell, "a pattern outside the shared subset");
        };
        let compiled = PATTERNS.with(|cache| {
            let mut cache = cache.borrow_mut();
            if cache.len() > 256 {
                cache.clear();
            }
            cache
                .entry((normal.clone(), ignore_case))
                .or_insert_with(|| {
                    regex::RegexBuilder::new(&normal)
                        .case_insensitive(ignore_case)
                        .build()
                        .ok()
                })
                .clone()
        });
        match compiled {
            Some(reg) => CalcResult::Boolean(reg.is_match(&text)),
            None => not_computed(cell, "a pattern outside the shared subset"),
        }
    }

    /// SUMPRODUCT(array1, [array2], …): text, logicals and blanks in ranges and arrays count
    /// as 0. An argument that calls a function would need array evaluation of that function,
    /// which this engine lacks: not computed.
    pub(crate) fn fn_sumproduct(&mut self, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        if args.is_empty() || args.len() > 255 {
            return CalcResult::new_args_number_error(cell);
        }
        if args.iter().any(|arg| !arrays::produces_array(arg) && calls_function(arg)) {
            return not_computed(cell, "SUMPRODUCT over a function's array result");
        }
        let whole = args.iter().any(has_whole_column);
        if whole
            && !args
                .iter()
                .all(|arg| has_whole_column(arg) && whole_columns_only(arg))
        {
            return not_computed(cell, "SUMPRODUCT mixing whole columns with other ranges");
        }
        let cut_rows = whole.then(|| (self.used_rows() + 1).min(LAST_ROW));
        // each argument is multiplied in as it comes: one grid besides the running product
        let mut product: Option<Vec<Vec<f64>>> = None;
        {
            let _context = ArrayContext::enter(cut_rows);
            for arg in args {
                let grid = match self.sumproduct_grid(arg, cell) {
                    Ok(grid) => grid,
                    Err(error) => return error,
                };
                match product.as_mut() {
                    None => product = Some(grid),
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
                        for (row, factors) in previous.iter_mut().zip(&grid) {
                            for (value, factor) in row.iter_mut().zip(factors) {
                                *value *= factor;
                            }
                        }
                    }
                }
            }
        }
        let product = product.unwrap_or_default();
        let mut total = product.iter().flatten().sum::<f64>();
        if let Some(rows) = cut_rows {
            if product.len() != rows as usize {
                return not_computed(cell, "SUMPRODUCT over whole columns of another size");
            }
            // every row cut away is blank like the last row kept
            let blank_row: f64 = product.last().map(|row| row.iter().sum()).unwrap_or(0.0);
            total += blank_row * f64::from(LAST_ROW - rows);
        }
        // an overflow (or one infinity cancelling another) is #NUM!, as in arithmetic
        if !total.is_finite() {
            return CalcResult::new_error(Error::NUM, cell, "SUMPRODUCT overflows".to_string());
        }
        CalcResult::Number(total)
    }

    /// One SUMPRODUCT argument as numbers. A cell reference counts like a one-cell range.
    fn sumproduct_grid(
        &mut self,
        arg: &Node,
        cell: CellReferenceIndex,
    ) -> Result<Vec<Vec<f64>>, CalcResult> {
        let value = self.array_argument(arg, cell);
        let from_reference = matches!(arg, Node::ReferenceKind { .. });
        let grid = match value {
            CalcResult::Error {
                error: Error::NIMPL,
                ..
            } => return Err(not_computed(cell, "an array operation this engine lacks")),
            error @ CalcResult::Error { .. } => return Err(error),
            CalcResult::Number(f) => return Ok(vec![vec![f]]),
            value @ (CalcResult::Range { .. } | CalcResult::Array(_)) => {
                self.grid_of(&value, cell)?
            }
            value if from_reference => vec![vec![value]],
            _ => return Err(not_computed(cell, "SUMPRODUCT of a single non-number")),
        };
        if grid.iter().map(|row| row.len() as i64).sum::<i64>() > MAX_ARRAY_CELLS {
            return Err(not_computed(cell, "an array too big"));
        }
        if matches!(arg, Node::RangeKind { .. }) && grid.len() == 1 {
            if let [CalcResult::String(s)] = grid[0].as_slice() {
                if self.cast_number(s).is_some() {
                    return Err(not_computed(cell, "SUMPRODUCT of one numeric text cell"));
                }
            }
        }
        let mut out = Vec::with_capacity(grid.len());
        for row in grid {
            let mut line = Vec::with_capacity(row.len());
            for value in row {
                match value {
                    CalcResult::Number(f) => line.push(f),
                    CalcResult::Error {
                        error: Error::NIMPL,
                        ..
                    } => return Err(not_computed(cell, "an array operation this engine lacks")),
                    error @ CalcResult::Error { .. } => return Err(error),
                    _ => line.push(0.0),
                }
            }
            out.push(line);
        }
        Ok(out)
    }
}
