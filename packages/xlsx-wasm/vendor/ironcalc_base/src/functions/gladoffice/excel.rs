// SPDX-License-Identifier: Apache-2.0
use super::{CalcResult, CellReferenceIndex, Error, Model, Node};

const C1: &str = "€\u{81}‚ƒ„…†‡ˆ‰Š‹Œ\u{8d}Ž\u{8f}\u{90}‘’“”•–—˜™š›œ\u{9d}žŸ";

impl Model<'_> {
    pub(crate) fn sum_pairs(
        &mut self, args: &[Node], cell: CellReferenceIndex, term: fn(f64, f64) -> f64,
    ) -> Result<CalcResult, CalcResult> {
        let [x, y] = args else { return Err(CalcResult::new_args_number_error(cell)) };
        let mut values = |arg| {
            let list = self.evaluate_node_in_context(arg, cell);
            self.forecast_values(list, None, cell)
        };
        let xs = values(x)?;
        let ys = values(y)?;
        if xs.len() != ys.len() {
            return Err(CalcResult::new_error(Error::NA, cell, "Unequal lengths".into()));
        }
        xs.into_iter().zip(ys)
            .filter_map(|(x, y)| Some(term(x?, y?)))
            .reduce(|a, b| a + b)
            .map(CalcResult::Number)
            .ok_or_else(|| CalcResult::new_error(Error::DIV, cell, "No numeric pairs".into()))
    }

    pub(super) fn rounded_text(
        &mut self, name: &str, args: &[Node], cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        let currency = name == "DOLLAR";
        if args.is_empty() || args.len() > if currency { 2 } else { 3 } {
            return Err(CalcResult::new_args_number_error(cell));
        }
        let number = if currency && matches!(args[0], Node::RangeKind { .. }) {
            self.get_number(&Node::ImplicitIntersection {
                automatic: true, child: Box::new(args[0].clone()),
            }, cell)?
        } else {
            self.get_number(&args[0], cell)?
        };
        let digits = match args.get(1).map(|arg| self.evaluate_node_in_context(arg, cell)) {
            None | Some(CalcResult::EmptyArg | CalcResult::EmptyCell) => 2.0,
            Some(value) => self.cast_to_number(value, cell)?.trunc(),
        };
        let group = match args.get(2) {
            Some(arg) => self.get_number(arg, cell)? == 0.0,
            None => true,
        };
        if digits > 127.0 {
            return Err(CalcResult::new_error(Error::VALUE, cell, "Too many decimal places".into()));
        }
        let rounded = decimal(number, digits, f64::round);
        // Pad the decimal spelling so extra places never expose binary noise.
        let text = rounded.abs().to_string();
        let (whole, fraction) = text.split_once('.').unwrap_or((&text, ""));
        let mut result = String::new();
        if rounded < 0.0 {
            result.push(if currency { '(' } else { '-' });
        }
        if currency {
            result.push('$');
        }
        for (i, digit) in whole.chars().enumerate() {
            if group && i > 0 && (whole.len() - i) % 3 == 0 {
                result.push(',');
            }
            result.push(digit);
        }
        if digits > 0.0 {
            result.push('.');
            result.push_str(&format!("{fraction:0<width$}", width = digits as usize));
        }
        if currency && rounded < 0.0 {
            result.push(')');
        }
        Ok(CalcResult::String(result))
    }

    pub(crate) fn statistic_argument(&mut self, arg: &Node, cell: CellReferenceIndex) -> CalcResult {
        let value = self.evaluate_node_in_context(arg, cell);
        if matches!(value, CalcResult::String(_) | CalcResult::Boolean(_)) && !matches!(arg, Node::ReferenceKind { .. }) {
            return self.cast_to_number(value, cell).map(CalcResult::Number).unwrap_or_else(|e| e);
        }
        value
    }

    pub(super) fn excel_character(&mut self, name: &str, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        let [arg] = args else { return CalcResult::new_args_number_error(cell) };
        let invalid = || CalcResult::new_error(Error::VALUE, cell, "Invalid character".into());
        if name == "CODE" {
            let text = match self.get_string(arg, cell) {
                Ok(s) => s,
                Err(e) => return e,
            };
            let Some(c) = text.chars().next() else { return invalid() };
            let byte = C1.chars().position(|v| v == c).map_or_else(|| u8::try_from(c).unwrap_or(b'?'), |i| 128 + i as u8);
            return CalcResult::Number(byte as f64);
        }
        let n = match self.get_number(arg, cell) {
            Ok(f) => f as u32,
            Err(e) => return e,
        };
        let c = match (name, n) {
            ("UNICHAR", 0xd800..=0xdfff) => return CalcResult::new_error(Error::NA, cell, "Surrogate".into()),
            (_, 0) | ("CHAR", 256..) => None,
            ("CHAR", 128..=159) => C1.chars().nth((n - 128) as usize),
            _ => char::from_u32(n),
        };
        c.map_or_else(invalid, |c| CalcResult::String(c.to_string()))
    }
}

// Round the 15 significant decimal digits as integers, so scaling cannot move a half down.
pub(crate) fn decimal(value: f64, digits: f64, round: fn(f64) -> f64) -> f64 {
    if value == 0.0 { return value; }
    let shift = 14.0 - value.abs().log10().floor();
    // a whole number of more digits than 15 stays as it is
    if shift < 0.0 && digits >= 0.0 { return value; }
    let digits = digits.min(shift);
    let scale = 10f64.powf(shift.min(308.0));
    let extra = 10f64.powf((shift - 308.0).max(0.0));
    // Scaling 939.01382419233744 by 1e12 alone rounds the product up to a false half.
    let magnitude = value.abs() * extra;
    let whole = (magnitude * scale).floor();
    let significant = whole + magnitude.mul_add(scale, -whole).round();
    let units = round(significant / 10f64.powf(shift - digits));
    if units == 0.0 { return 0.0; }
    let result = if digits > 308.0 { units / 1e308 / 10f64.powf(digits - 308.0) }
        else if digits >= 0.0 { units / 10f64.powf(digits) }
        else { units * 10f64.powf(-digits) };
    result.copysign(value)
}
