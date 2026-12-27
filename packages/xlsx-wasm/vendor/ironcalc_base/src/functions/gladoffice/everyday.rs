// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
use super::super::{not_computed, shape_of, strict_number};
use super::{CalcResult, CellReferenceIndex, Error, Model, Node};
use crate::expressions::utils::{is_valid_row, number_to_column, quote_name};
use crate::functions::xlookup::{linear_search, MatchMode, SearchMode};
use std::fmt::Write;

impl Model<'_> {
    pub(super) fn everyday(
        &mut self, key: &str, args: &[Node], cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        use CalcResult::{EmptyCell, Number, String as Text};
        let held = || not_computed(cell, key);
        let invalid = || CalcResult::new_error(Error::VALUE, cell, key.into());
        let num = || CalcResult::new_error(Error::NUM, cell, key.into());
        let na = || CalcResult::new_error(Error::NA, cell, key.into());
        let numbers = |model: &mut Self, arg: &Node| {
            let value = model.evaluate_node_in_context(arg, cell);
            model.forecast_values(value, None, cell)?.into_iter()
                .map(|n| n.ok_or_else(invalid)).collect::<Result<Vec<_>, _>>()
        };
        let result = match (key, args) {
            ("CLEAN", [arg]) => {
                let mut s = self.get_string(arg, cell)?;
                s.retain(|c| c >= ' ');
                return Ok(Text(s));
            }
            ("PROPER", [arg]) => {
                let mut start = true;
                let mut out = String::new();
                for c in self.get_string(arg, cell)?.chars() {
                    if start { out.extend(c.to_uppercase()); } else { out.extend(c.to_lowercase()); }
                    start = !c.is_alphabetic();
                }
                return Ok(Text(out));
            }
            ("REPLACE", [old, start, count, new]) => {
                let s = self.get_string(old, cell)?;
                let start = self.get_number(start, cell)?.trunc();
                let count = self.get_number(count, cell)?.trunc();
                if start < 1.0 || count < 0.0 { return Err(invalid()); }
                let mut chars = s.chars();
                let mut out: String = chars.by_ref().take(start as usize - 1).collect();
                out.push_str(&self.get_string(new, cell)?);
                out.extend(chars.skip(count as usize));
                return Ok(Text(out));
            }
            ("ENCODEURL", [arg]) => {
                let mut out = String::new();
                for b in self.get_string(arg, cell)?.bytes() {
                    if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
                        out.push(b as char);
                    } else {
                        let _ = write!(out, "%{b:02X}");
                    }
                }
                return Ok(Text(out));
            }
            ("NUMBERVALUE", [arg, rest @ ..]) if rest.len() <= 2 => {
                let s = self.get_string(arg, cell)?.replace(' ', "");
                let mut separator = |i, default| match rest.get(i) {
                    None | Some(Node::EmptyArgKind) => Ok(default),
                    Some(a) => self.get_string(a, cell)?.chars().next().ok_or_else(held),
                };
                let decimal = separator(0, '.')?;
                let group = separator(1, ',')?;
                if decimal == group || [decimal, group].iter().any(|c| c.is_alphanumeric() || "+-%".contains(*c)) {
                    return Err(held());
                }
                if s.is_empty() { return Ok(Number(0.0)); }
                if s.contains(['e', 'E']) && s.contains(group) { return Err(held()); }
                let raw = s.trim_end_matches('%');
                let mut normalized = String::new();
                let mut point = false;
                for c in raw.chars() {
                    if c == decimal { point = true; normalized.push('.'); }
                    else if c == group && !point { continue; }
                    else if c == '.' || c == group { return Err(invalid()); }
                    else { normalized.push(c); }
                }
                strict_number(&normalized).ok_or_else(invalid)? / 100f64.powi((s.len() - raw.len()) as i32)
            }
            ("ADDRESS", [row, col, rest @ ..]) if rest.len() <= 3 => {
                let row = self.get_number(row, cell)? as i32;
                let col = self.get_number(col, cell)? as i32;
                let mode = match rest.first() {
                    None | Some(Node::EmptyArgKind) => 1,
                    Some(a) => self.get_number(a, cell)? as i32,
                };
                let a1 = match rest.get(1) {
                    None | Some(Node::EmptyArgKind) => true,
                    Some(a) => self.get_boolean(a, cell)?,
                };
                if !a1 && (row <= 0 || col <= 0) { return Err(held()); }
                if !is_valid_row(row) || !(1..=4).contains(&mode) { return Err(invalid()); }
                let letter = number_to_column(col).ok_or_else(invalid)?;
                let sheet = match rest.get(2) {
                    Some(a) => {
                        let name = self.get_string(a, cell)?;
                        if name.is_empty() || name.contains('[') { return Err(held()); }
                        format!("{}!", quote_name(&name))
                    }
                    None => String::new(),
                };
                let (r, c) = (mode <= 2, mode % 2 == 1);
                let rc = |n: i32, abs| if abs { n.to_string() } else { format!("[{n}]") };
                let dollar = |abs| if abs { "$" } else { "" };
                return Ok(Text(if a1 { format!("{sheet}{}{letter}{}{row}", dollar(c), dollar(r)) }
                    else { format!("{sheet}R{}C{}", rc(row, r), rc(col, c)) }));
            }
            ("AREAS", [Node::ReferenceKind { .. } | Node::RangeKind { .. }]) => 1.0,
            ("XMATCH", [lookup, list, rest @ ..]) if rest.len() <= 2 => {
                let target = self.evaluate_node_in_context(lookup, cell);
                if matches!(target, CalcResult::Error { .. }) { return Err(target); }
                if !matches!(target, Number(_) | Text(_) | CalcResult::Boolean(_)) { return Err(held()); }
                let mut option = |i, default| match rest.get(i) {
                    None | Some(Node::EmptyArgKind) => Ok(default),
                    Some(a) => self.get_number(a, cell),
                };
                let mode = match option(0, 0.0)? {
                    0.0 => MatchMode::ExactMatch,
                    -1.0 => MatchMode::ExactMatchSmaller,
                    1.0 => MatchMode::ExactMatchLarger,
                    2.0 => MatchMode::WildcardMatch,
                    _ => return Err(held()),
                };
                let direction = match option(1, 1.0)? {
                    1.0 => SearchMode::StartAtFirstItem,
                    -1.0 => SearchMode::StartAtLastItem,
                    _ => return Err(held()),
                };
                let list = self.array_argument(list, cell);
                let (h, w) = shape_of(&list);
                if h != 1 && w != 1 { return Err(held()); }
                let values: Vec<_> = self.grid_of(&list, cell)?.into_iter().flatten().collect();
                if values.iter().any(|v| v.is_error() || matches!(v, EmptyCell)) { return Err(held()); }
                (linear_search(&target, &values, direction, mode).ok_or_else(na)? + 1) as f64
            }
            ("PERMUT" | "PERMUTATIONA", [n, k]) => {
                let n = self.get_number(n, cell)?.trunc();
                let k = self.get_number(k, cell)?.trunc();
                if key == "PERMUTATIONA" && n == 0.0 && k == 0.0 { return Err(held()); }
                if n < 0.0 || k < 0.0 || (n == 0.0 && k > 0.0) { return Err(num()); }
                if key == "PERMUTATIONA" { n.powf(k) }
                else if n == 0.0 || k > n || k > 170.0 { return Err(num()); }
                else { (0..k as i32).map(|i| n - i as f64).product() }
            }
            ("MULTINOMIAL", [_, ..]) => {
                let (mut total, mut product) = (0.0_f64, 1.0_f64);
                for arg in args {
                    for n in numbers(self, arg)? {
                        if n < 0.0 { return Err(num()); }
                        if n.fract() != 0.0 { return Err(held()); }
                        for i in 1..=total.min(n) as u64 {
                            product *= (total.max(n) + i as f64) / i as f64;
                            if !product.is_finite() { return Err(num()); }
                        }
                        total += n;
                    }
                }
                product.round()
            }
            ("PROB", [xs, ps, low, rest @ ..]) if rest.len() <= 1 => {
                let xs = numbers(self, xs)?;
                let ps = numbers(self, ps)?;
                let low = self.get_number(low, cell)?;
                let high = match rest.first() { Some(a) => self.get_number(a, cell)?, None => low };
                if xs.len() != ps.len() { return Err(na()); }
                if low > high { return Err(held()); }
                if ps.iter().any(|p| *p <= 0.0 || *p > 1.0) || (ps.iter().sum::<f64>() - 1.0).abs() > 1e-14 {
                    return Err(num());
                }
                xs.iter().zip(ps).filter(|(x, _)| (low..=high).contains(*x)).map(|(_, p)| p).sum()
            }
            ("SERIESSUM", [x, n, m, coefficients]) => {
                let x = self.get_number(x, cell)?;
                let n = self.get_number(n, cell)?;
                let m = self.get_number(m, cell)?;
                numbers(self, coefficients)?.iter().enumerate().map(|(i, c)| c * x.powf(n + i as f64 * m)).sum()
            }
            ("FVSCHEDULE", [principal, schedule]) => {
                let mut principal = self.get_number(principal, cell)?;
                let rates = self.evaluate_node_in_context(schedule, cell);
                for rate in self.grid_of(&rates, cell)?.into_iter().flatten() {
                    match rate {
                        Number(r) => principal *= 1.0 + r,
                        EmptyCell => (),
                        e @ CalcResult::Error { .. } => return Err(e),
                        _ => return Err(invalid()),
                    }
                }
                principal
            }
            ("MDETERM", [arg]) => {
                let matrix = self.evaluate_node_in_context(arg, cell);
                let (h, w) = shape_of(&matrix);
                if h != w { return Err(invalid()); }
                let mut a = self.forecast_values(matrix, None, cell)?.into_iter()
                    .collect::<Option<Vec<_>>>().ok_or_else(invalid)?;
                let n = h as usize;
                let mut det = 1.0;
                for i in 0..n {
                    let mut pivot = i;
                    for j in i + 1..n {
                        if a[j*n+i].abs() > a[pivot*n+i].abs() { pivot = j; }
                    }
                    if a[pivot*n+i] == 0.0 { return Ok(Number(0.0)); }
                    if pivot != i {
                        for k in i..n { a.swap(i*n+k, pivot*n+k); }
                        det = -det;
                    }
                    det *= a[i*n+i];
                    for j in i + 1..n {
                        let ratio = a[j*n+i] / a[i*n+i];
                        for k in i + 1..n { a[j*n+k] -= ratio * a[i*n+k]; }
                    }
                }
                det
            }
            ("PERCENTILE.EXC" | "QUARTILE.EXC" | "PERCENTRANK.EXC" | "TRIMMEAN", _) =>
                return Ok(self.order_statistic(key, args, cell)),
            _ => return Err(held()),
        };
        if result.is_finite() { Ok(Number(result)) } else { Err(num()) }
    }
}
