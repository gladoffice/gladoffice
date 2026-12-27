// SPDX-License-Identifier: Apache-2.0
use super::super::not_computed;
use super::{CalcResult, CellReferenceIndex, Error, Model, Node};
use crate::formatter::dates::{convert_to_serial_number, from_excel_date};
use chrono::{Datelike, Months, NaiveDate};

pub(super) const NAMES: &[&str] = &[
    "DISC", "INTRATE", "RECEIVED", "PRICEDISC", "PRICEMAT", "YIELDDISC", "YIELDMAT",
    "ACCRINTM", "ACCRINT", "COUPDAYBS", "COUPDAYS", "COUPDAYSNC", "COUPNCD", "COUPNUM",
    "COUPPCD", "PRICE", "YIELD", "DURATION", "MDURATION", "VDB",
];

type Amount = Result<f64, CalcResult>;

fn serial(date: NaiveDate) -> f64 {
    convert_to_serial_number(date) as f64
}

struct Schedule {
    anchor: NaiveDate,
    frequency: i32,
}

impl Schedule {
    // Always shift from the original date so a short February cannot move later coupons.
    fn date(&self, index: i32) -> NaiveDate {
        let end = self.anchor.succ_opt().is_some_and(|d| d.day() == 1);
        let date = if end { self.anchor + chrono::Days::new(1) } else { self.anchor };
        let months = Months::new(index.unsigned_abs() * (12 / self.frequency as u32));
        let shifted = if index < 0 { date - months } else { date + months };
        if end { shifted - chrono::Days::new(1) } else { shifted }
    }

    fn period(&self, date: NaiveDate) -> i32 {
        let months = (date.year() - self.anchor.year()) * 12
            + date.month() as i32 - self.anchor.month() as i32;
        let i = months.div_euclid(12 / self.frequency);
        i - i32::from(self.date(i) > date)
    }
}

struct Counts {
    basis: i32,
    cell: CellReferenceIndex,
}

impl Counts {
    fn fraction(&self, model: &mut Model, start: NaiveDate, end: NaiveDate) -> Amount {
        use Node::NumberKind as N;
        match model.fn_yearfrac(&[N(serial(start)), N(serial(end)), N(self.basis as f64)], self.cell) {
            CalcResult::Number(n) => Ok(n),
            error => Err(error),
        }
    }

    fn days(&self, model: &mut Model, start: NaiveDate, end: NaiveDate) -> Amount {
        if matches!(self.basis, 0 | 4) {
            return Ok((360.0 * self.fraction(model, start, end)?).round());
        }
        Ok((end - start).num_days() as f64)
    }

    fn length(&self, start: NaiveDate, end: NaiveDate, frequency: f64) -> f64 {
        match self.basis {
            1 => (end - start).num_days() as f64,
            3 => 365.0 / frequency,
            _ => 360.0 / frequency,
        }
    }
}

impl Model<'_> {
    pub(super) fn bond(
        &mut self, key: &str, args: &[Node], cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        let held = || not_computed(cell, key);
        let num = || CalcResult::new_error(Error::NUM, cell, key.into());
        let date = |n: f64| from_excel_date(n.trunc() as i64)
            .map_err(|_| CalcResult::new_error(Error::VALUE, cell, key.into()));
        let mut arg = |i: usize, default| match args.get(i) {
            None | Some(Node::EmptyArgKind) => Ok(default),
            Some(a) => match self.get_number(a, cell) {
                Err(CalcResult::Error { error: Error::NIMPL, .. }) => Err(held()),
                other => other,
            },
        };
        let positive = |n| if n > 0.0 { Ok(n) } else { Err(num()) };
        let nonnegative = |n| if n >= 0.0 { Ok(n) } else { Err(num()) };
        let frequency = |n: f64| match n as i32 {
            f @ (1 | 2 | 4) => Ok(f),
            _ => Err(num()),
        };
        let finish = |n: f64| if n.is_finite() { Ok(CalcResult::Number(n)) } else { Err(num()) };
        let (required, basis_index, max) = match key {
            "VDB" => (5, 0, 7),
            "ACCRINT" => (6, 6, 8),
            "ACCRINTM" => (3, 4, 5),
            "PRICE" | "YIELD" => (6, 6, 7),
            "DURATION" | "MDURATION" | "PRICEMAT" | "YIELDMAT" => (5, 5, 6),
            _ if key.starts_with("COUP") => (3, 3, 4),
            _ => (4, 4, 5),
        };
        if !(required..=max).contains(&args.len()) { return Err(held()); }
        if key == "VDB" {
            let cost = nonnegative(arg(0, 0.0)?)?;
            let salvage = nonnegative(arg(1, 0.0)?)?;
            let life = positive(arg(2, 0.0)?)?;
            let start = nonnegative(arg(3, 0.0)?)?;
            let end = arg(4, 0.0)?;
            let factor = positive(arg(5, 2.0)?)?;
            let switch = arg(6, 0.0)? == 0.0;
            if end < start || end > life { return Err(num()); }
            if life.fract() != 0.0 || salvage > cost { return Err(held()); }
            let rate = (factor / life).min(1.0);
            let book = |t: f64| cost * (1.0 - rate).powf(t);
            // The straight-line test book(t) * (1 - rate * (life - t)) >= salvage
            // increases by book(t) * rate² * (life - t - 1) each period.
            let mut high = end.ceil() as u64;
            let mut low = if switch { 0 } else { high };
            while low < high {
                let mid = low + (high - low) / 2;
                let t = mid as f64;
                if book(t) * (1.0 - rate * (life - t)) >= salvage { high = mid; }
                else { low = mid + 1; }
            }
            let change = low as f64;
            let balance = |t: f64| {
                if t > change {
                    return salvage + (book(change) - salvage) * (life - t) / (life - change);
                }
                let value = book(t.floor()).max(salvage);
                value - t.fract() * (value * rate).min(value - salvage)
            };
            return finish(balance(start) - balance(end));
        }

        let basis = arg(basis_index, 0.0)? as i32;
        if !(0..=4).contains(&basis) { return Err(num()); }
        let count = Counts { basis, cell };
        let start = date(arg(0, 0.0)?)?;
        let end = date(arg(1, 0.0)?)?;
        if key == "ACCRINT" {
            let settlement = date(arg(2, 0.0)?)?;
            let rate = positive(arg(3, 0.0)?)?;
            let par = positive(arg(4, 1000.0)?)?;
            let frequency = frequency(arg(5, 0.0)?)?;
            let from_issue = arg(7, 1.0)? != 0.0;
            if start >= settlement { return Err(num()); }
            if start >= end { return Err(held()); }
            let schedule = Schedule { anchor: end, frequency };
            let mut left = if !from_issue && settlement > end { end } else { start };
            let mut i = schedule.period(left);
            let mut periods = 0.0;
            while left < settlement {
                let (prev, next) = (schedule.date(i), schedule.date(i + 1));
                let days = count.days(self, left, settlement.min(next))?;
                periods += days / count.length(prev, next, frequency as f64);
                left = next;
                i += 1;
            }
            return finish(par * rate * periods / frequency as f64);
        }
        if start >= end { return Err(num()); }
        let x = arg(2, 0.0)?;
        match key {
            "DISC" | "INTRATE" | "YIELDDISC" | "RECEIVED" | "PRICEDISC" | "ACCRINTM" => {
                positive(x)?;
                let y = positive(arg(3, if key == "ACCRINTM" { 1000.0 } else { 0.0 })?)?;
                let years = count.fraction(self, start, end)?;
                return finish(match key {
                    "DISC" => (y - x) / y / years,
                    "INTRATE" | "YIELDDISC" => (y - x) / x / years,
                    "RECEIVED" => x / positive(1.0 - y * years)?,
                    "PRICEDISC" => y * (1.0 - x * years),
                    _ => x * y * years,
                });
            }
            "PRICEMAT" | "YIELDMAT" => {
                let issue = date(x)?;
                if issue > start { return Err(held()); }
                let rate = nonnegative(arg(3, 0.0)?)?;
                let value = nonnegative(arg(4, 0.0)?)?;
                let years = count.fraction(self, start, end)?;
                let accrued = rate * count.fraction(self, issue, start)?;
                let payment = 1.0 + rate * count.fraction(self, issue, end)?;
                return finish(if key == "PRICEMAT" {
                    100.0 * (payment / (1.0 + value * years) - accrued)
                } else {
                    (payment / (positive(value)? / 100.0 + accrued) - 1.0) / years
                });
            }
            _ => (),
        }

        let frequency = frequency(arg(basis_index - 1, 0.0)?)?;
        let f = frequency as f64;
        let schedule = Schedule { anchor: end, frequency };
        let i = schedule.period(start);
        let (prev, next) = (schedule.date(i), schedule.date(i + 1));
        let length = count.length(prev, next, f);
        let value = if key.starts_with("COUP") { 0.0 } else { nonnegative(arg(3, 0.0)?)? };
        let redemption = if basis_index == 6 { positive(arg(4, 0.0)?)? } else { 100.0 };
        let elapsed = count.days(self, prev, start)?;
        let remaining = if matches!(basis, 0 | 4) { length - elapsed } else { count.days(self, start, next)? };
        match key {
            "COUPDAYBS" => return finish(elapsed),
            "COUPDAYS" => return finish(length),
            "COUPDAYSNC" => return finish(remaining),
            "COUPNCD" => return finish(serial(next)),
            "COUPPCD" => return finish(serial(prev)),
            "COUPNUM" => return finish(-i as f64),
            _ => (),
        }
        let coupon = nonnegative(x)? * 100.0 / f;
        let accrued = coupon * elapsed / length;
        let first = remaining / length;
        if key == "YIELD" { positive(value)?; }
        if i == -1 && matches!(key, "PRICE" | "YIELD") {
            let time = (length - elapsed) / length / f;
            return finish(if key == "PRICE" {
                (redemption + coupon) / (1.0 + time * value) - accrued
            } else {
                (redemption + coupon - value - accrued) / (value + accrued) / time
            });
        }
        // The time-weighted value also gives the price derivative for Newton's method.
        let flows = |yield_rate: f64| {
            let base = 1.0 + yield_rate / f;
            let mut discount = base.powf(-first);
            let (mut price, mut weighted) = (0.0, 0.0);
            for k in 0..-i {
                let cash = if k == -i - 1 { coupon + redemption } else { coupon };
                let pv = cash * discount;
                price += pv;
                weighted += pv * (first + k as f64) / f;
                discount /= base;
            }
            (price, weighted)
        };
        if key == "YIELD" {
            let mut rate = 0.0;
            for _ in 0..100 {
                let (price, weighted) = flows(rate);
                let residual = price - accrued - value;
                if residual.abs() < value * 1e-12 { return finish(rate); }
                rate += residual * (1.0 + rate / f) / weighted;
                if rate <= -f || !rate.is_finite() { break; }
            }
            return Err(num());
        }
        let (price, weighted) = flows(value);
        finish(match key {
            "PRICE" => price - accrued,
            "DURATION" => weighted / price,
            _ => weighted / price / (1.0 + value / f),
        })
    }
}
