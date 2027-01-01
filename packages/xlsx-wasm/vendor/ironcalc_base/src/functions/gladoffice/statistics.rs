// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
use super::{CalcResult, CellReferenceIndex, Error, Function, Model, Node};

#[path = "everyday.rs"]
mod everyday;
#[path = "bonds.rs"]
mod bonds;
#[path = "east_asian.rs"]
mod east_asian;

impl Model<'_> {
    // Resolve only at evaluation: replacing the name when parsing also changes the saved formula.
    pub(crate) fn legacy_statistic(&mut self, name: &str, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        use Function::*;
        let key = name.to_ascii_uppercase();
        let key = key.trim_start_matches("_XLFN.");
        if super::arrays::array_name(key).is_some() { return super::not_computed(cell, key); }
        let kind = match key {
            "AGGREGATE" => return self.aggregate(args, cell).unwrap_or_else(|e| e),
            _ if bonds::NAMES.contains(&key) => return self.bond(key, args, cell).unwrap_or_else(|e| e),
            "REPLACE" | "PROPER" | "CLEAN" | "NUMBERVALUE" | "ADDRESS" | "ENCODEURL"
            | "XMATCH" | "AREAS" | "PERMUT" | "PERMUTATIONA" | "MULTINOMIAL" | "PROB"
            | "SERIESSUM" | "FVSCHEDULE" | "MDETERM" | "TRIMMEAN" | "PERCENTILE.EXC"
            | "PERCENTRANK.EXC" | "QUARTILE.EXC" => {
                let result = self.everyday(key, args, cell).unwrap_or_else(|e| e);
                return match result {
                    CalcResult::Error { error: Error::NIMPL, .. } => super::not_computed(cell, key),
                    _ => result,
                };
            }
            _ if east_asian::NAMES.contains(&key) => {
                return match self.east_asian(key, args, cell).unwrap_or_else(|e| e) {
                    CalcResult::Error { error: Error::NIMPL, .. } => super::not_computed(cell, key),
                    result => result,
                };
            }
            "FIXED" | "DOLLAR" => return self.rounded_text(key, args, cell).unwrap_or_else(|e| e),
            "CHAR" | "CODE" | "UNICHAR" => return self.excel_character(key, args, cell),
            "STDEV" => StDevS,
            "STDEVP" => StDevP,
            "VAR" => VarS,
            "VARP" => VarP,
            "RANK" => RankEq,
            "NORMDIST" => NormDist,
            "NORMINV" => NormInv,
            "NORMSINV" => NormSInv,
            "CHIDIST" => ChisqDistRT,
            "CHIINV" => ChisqInvRT,
            "CHITEST" => ChisqTest,
            "FDIST" => FDistRT,
            "FINV" => FInvRT,
            "FTEST" => FTest,
            "TINV" => TInv2T,
            "TTEST" => TTest,
            "BETAINV" => BetaInv,
            "BINOMDIST" => BinomDist,
            "CRITBINOM" => BinomInv,
            "EXPONDIST" => ExponDist,
            "GAMMADIST" => GammaDist,
            "GAMMAINV" => GammaInv,
            "LOGINV" => LogNormInv,
            "POISSON" => PoissonDist,
            "WEIBULL" => WeibullDist,
            "ZTEST" => ZTest,
            "COVAR" => CovarianceP,
            "CONFIDENCE" => ConfidenceNorm,
            "TDIST" if args.len() == 3 => {
                let x = match self.get_number_no_bools(&args[0], cell) {
                    Ok(x) if x < 0.0 => return CalcResult::new_error(Error::NUM, cell, "Negative x".into()),
                    Ok(x) => Node::NumberKind(x),
                    Err(e) => return e,
                };
                let t = match self.get_number(&args[2], cell) {
                    Ok(n) if n.trunc() == 1.0 => TDistRT,
                    Ok(n) if n.trunc() == 2.0 => TDist2T,
                    Ok(_) => return CalcResult::new_error(Error::NUM, cell, "Invalid tails".into()),
                    Err(e) => return e,
                };
                return self.evaluate_function(&t, &[x, args[1].clone()], cell);
            }
            "NORMSDIST" | "BETADIST" | "HYPGEOMDIST" | "LOGNORMDIST" | "NEGBINOMDIST" => {
                let (kind, pos, cumulative) = match key {
                    "NORMSDIST" => (NormSdist, 1, true),
                    "BETADIST" => (BetaDist, 3, true),
                    "HYPGEOMDIST" => (HypGeomDist, 4, false),
                    "LOGNORMDIST" => (LogNormDist, 3, true),
                    _ => (NegbinomDist, 3, false),
                };
                if args.len() < pos {
                    return CalcResult::new_args_number_error(cell);
                }
                let mut adjusted = args.to_vec();
                adjusted.insert(pos, Node::BooleanKind(cumulative));
                return self.evaluate_function(&kind, &adjusted, cell);
            }
            op @ ("MODE" | "MODE.SNGL" | "PERCENTILE" | "PERCENTILE.INC" | "QUARTILE" | "QUARTILE.INC"
            | "PERCENTRANK" | "PERCENTRANK.INC") => {
                return self.order_statistic(op.trim_end_matches(".INC"), args, cell);
            }
            "TDIST" => return CalcResult::new_args_number_error(cell),
            _ => return CalcResult::new_error(Error::NAME, cell, format!("Invalid function: {name}")),
        };
        self.evaluate_function(&kind, args, cell)
    }

    fn order_statistic(&mut self, op: &str, args: &[Node], cell: CellReferenceIndex) -> CalcResult {
        let mode = op.starts_with("MODE");
        let rank = op.starts_with("PERCENTRANK");
        let exclusive = op.ends_with(".EXC");
        if args.is_empty() || (!mode && args.len() != 2 && !(rank && args.len() == 3)) {
            return CalcResult::new_args_number_error(cell);
        }
        let mut data = Vec::new();
        if exclusive || op == "TRIMMEAN" {
            let list = self.evaluate_node_in_context(&args[0], cell);
            match self.forecast_values(list, None, cell) {
                Ok(values) => data.extend(values.into_iter().flatten()),
                Err(e) => return e,
            }
        } else if mode {
            for arg in args {
                if matches!(arg, Node::StringKind(_)) {
                    return CalcResult::new_error(Error::VALUE, cell, "Text in MODE".into());
                }
                if let Err(e) = self.for_each_value(std::slice::from_ref(arg), cell, |n| data.push(n)) {
                    return e;
                }
            }
        } else if let Err(e) = self.for_each_value(&args[..1], cell, |n| data.push(n)) {
            return e;
        }
        let na = || CalcResult::new_error(Error::NA, cell, "No match".into());
        let num = || CalcResult::new_error(Error::NUM, cell, "Invalid sample or parameter".into());
        if mode {
            let mut counts = std::collections::HashMap::new();
            for x in &data {
                *counts.entry((x + 0.0).to_bits()).or_insert(0) += 1;
            }
            let best = counts.values().max().copied().unwrap_or(0);
            if best < 2 {
                return na();
            }
            return data
                .into_iter()
                .find(|x| counts[&(x + 0.0).to_bits()] == best)
                .map(CalcResult::Number)
                .unwrap_or_else(na);
        }
        if data.is_empty() {
            return num();
        }
        data.sort_unstable_by(f64::total_cmp);
        let last = data.len() - 1;
        let x = match self.get_number(&args[1], cell) {
            Ok(x) => x,
            Err(e) => return e,
        };
        if op == "TRIMMEAN" {
            if !(0.0..=1.0).contains(&x) { return num(); }
            let trim = (x * data.len() as f64) as usize / 2;
            let kept = &data[trim..data.len() - trim];
            if kept.is_empty() { return CalcResult::new_error(Error::DIV, cell, "Empty sample".into()); }
            return CalcResult::Number(kept.iter().sum::<f64>() / kept.len() as f64);
        }
        if rank {
            if x < data[0] || x > data[last] {
                return na();
            }
            let digits = match args.get(2).map(|a| self.get_number(a, cell)) {
                Some(Ok(d)) if d >= 1.0 => d.trunc(),
                Some(Ok(_)) => return num(),
                Some(Err(e)) => return e,
                None => 3.0,
            };
            let i = data.partition_point(|v| *v < x);
            let pos =
                if data[i] == x { i as f64 } else { (i - 1) as f64 + (x - data[i - 1]) / (data[i] - data[i - 1]) };
            let scale = 10f64.powf(digits.min(15.0));
            let ratio = if exclusive { (pos + 1.0) / (last + 2) as f64 } else { pos / last.max(1) as f64 };
            return CalcResult::Number((ratio * scale).trunc() / scale);
        }
        let fraction = if op.starts_with("QUARTILE") { x.trunc() / 4.0 } else { x };
        if !(0.0..=1.0).contains(&fraction) {
            return num();
        }
        let pos = if exclusive { fraction * (last + 2) as f64 - 1.0 } else { fraction * last as f64 };
        if pos < 0.0 || pos > last as f64 { return num(); }
        let lo = data[pos as usize];
        CalcResult::Number(lo + pos.fract() * (data[pos.ceil() as usize] - lo))
    }
}
