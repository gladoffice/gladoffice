// SPDX-License-Identifier: Apache-2.0
// TEXT() in native recalculation as the editor computes it (docs/spec/editors/spreadsheet.md,
// TEXT; `textFunction` in packages/sheets-core/src/display-text.ts, numfmt with the editor's
// corrections). The WASM worker installs that JS formatter; the native engine has no JS, so it
// installs this one: IronCalc's number formatter for number codes, with the editor's answers
// where the two part, and dates, times and text sections rendered here. The case table
// sheets_text_cases.json, written from the JS formatter, holds both to the same answers;
// the codes that still part are listed in native-compute.md (Sheets, Known differences).
use ironcalc_base::formatter::format::format_number;
use ironcalc_base::locale::get_locale;

/// TEXT of a number (`Ok`) or a text (`Err`) under `code`; None is #VALUE!.
pub fn text(value: Result<f64, &str>, code: &str, date1904: bool) -> Option<String> {
    if code.is_empty() {
        return Some(String::new());
    }
    let sections = split_sections(code);
    let number = match value {
        Ok(number) => number,
        Err(text) => return Some(text_section(&sections, text)),
    };
    // a code of only a text section shows a number as General
    let general_code = code.eq_ignore_ascii_case("general");
    if general_code
        || sections.len() == 1 && sections[0].contains('@') && !has_digit_placeholder(&sections[0])
    {
        return Some(general(number));
    }
    // a date code with a text section after it, as Excel's Format Cells writes them
    // (`m/d/yyyy;@`): its numbers take the date
    let dated = sections.len() == 1
        || sections.len() == 2 && sections[1].contains('@') && !has_digit_placeholder(&sections[1]);
    if dated && is_date_code(&sections[0]) {
        // an elapsed time shows a negative with its sign
        if number < 0.0 && is_elapsed_code(&sections[0]) {
            return date_text(-number, &sections[0], date1904).map(|text| format!("-{text}"));
        }
        return date_text(number, &sections[0], date1904).or_else(|| Some(general(number)));
    }
    let code = quote_symbols(code);
    // IronCalc drops the sign of some negatives under a one-section code; numfmt writes it
    // first, before any literal, when the shown number is not zero
    let (magnitude, sign) = if sections.len() == 1 && number < 0.0 {
        (-number, true)
    } else {
        (number, false)
    };
    let mut out = match pattern_text(magnitude, &sections) {
        Some(text) => text,
        None => {
            let locale = get_locale("en").ok()?;
            let formatted = format_number(magnitude, &code, locale);
            if formatted.error.is_some() {
                return None;
            }
            formatted.text
        }
    };
    if code.contains("E+") || code.contains("e+") {
        out = positive_zero_exponent(&out);
    }
    if sign && out.chars().any(|c| c.is_ascii_digit() && c != '0') {
        out.insert(0, '-');
    }
    Some(out)
}

/// Installs `text` as the engine's TEXT formatter on this thread, for one session's date
/// system.
pub fn install(date1904: bool) {
    ironcalc_base::Model::set_text_format(Some(Box::new(move |value, code| {
        text(value, code, date1904)
    })));
}

/// The code's `;` sections; quotes, `\` escapes and `[…]` keep their `;`.
fn split_sections(code: &str) -> Vec<String> {
    let mut sections = vec![String::new()];
    let mut chars = code.chars();
    while let Some(c) = chars.next() {
        let current = sections.last_mut().unwrap();
        match c {
            ';' => sections.push(String::new()),
            '"' => {
                current.push(c);
                for q in chars.by_ref() {
                    current.push(q);
                    if q == '"' {
                        break;
                    }
                }
            }
            '\\' | '[' => {
                current.push(c);
                let end = if c == '[' { Some(']') } else { None };
                for q in chars.by_ref() {
                    current.push(q);
                    if end.is_none() || Some(q) == end {
                        break;
                    }
                }
            }
            _ => current.push(c),
        }
    }
    sections
}

/// A section in order: `Literal` text, what stands in `[…]`, or a bare format character.
enum Piece {
    Literal(String),
    Bracket(String),
    Char(char),
}
fn pieces(section: &str) -> Vec<Piece> {
    let mut out = Vec::new();
    let mut chars = section.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '"' => out.push(Piece::Literal(
                chars.by_ref().take_while(|q| *q != '"').collect(),
            )),
            '\\' => out.extend(chars.next().map(|q| Piece::Literal(q.to_string()))),
            '_' => {
                chars.next();
                out.push(Piece::Literal(" ".into()));
            }
            '*' => {
                chars.next();
            }
            '[' => out.push(Piece::Bracket(
                chars.by_ref().take_while(|q| *q != ']').collect(),
            )),
            _ => out.push(Piece::Char(c)),
        }
    }
    out
}

fn has_digit_placeholder(section: &str) -> bool {
    pieces(section)
        .iter()
        .any(|p| matches!(p, Piece::Char('0' | '#' | '?')))
}

/// A text under the code: its text section (the fourth, or the one with `@`), else itself.
fn text_section(sections: &[String], text: &str) -> String {
    let section = if sections.len() >= 4 {
        Some(&sections[3])
    } else {
        sections
            .iter()
            .find(|s| pieces(s).iter().any(|p| matches!(p, Piece::Char('@'))))
    };
    let Some(section) = section else {
        return text.to_string();
    };
    let mut out = String::new();
    for piece in pieces(section) {
        match piece {
            Piece::Bracket(_) => {}
            Piece::Literal(literal) => out.push_str(&literal),
            Piece::Char('@') => out.push_str(text),
            Piece::Char(c) => out.push(c),
        }
    }
    out
}

/// A number as General shows it, as numfmt writes it (general.js) and Excel shows it: up to
/// 11 characters, 10 significant digits, else the exponent form with 6.
fn general(number: f64) -> String {
    let sign = if number < 0.0 { "-" } else { "" };
    let v = number.abs();
    // numfmt's integer test is JS's `value | 0`
    if v == v.trunc() && v <= f64::from(i32::MAX) {
        return format!("{sign}{v}");
    }
    let mut exp = v.log10().floor() as i32;
    let mut n = v * 10f64.powi(-exp);
    if n == 10.0 {
        n = 1.0;
        exp += 1;
    }
    let (total, frac) = digits(v);
    let exponent_form = || {
        let m = if n == 1.0 { 1.0 } else { js_round(n, 5) };
        let sign = if exp < 0 { '-' } else { '+' };
        format!("{m}E{sign}{:02}", exp.abs())
    };
    let fixed = |decimals: usize| format!("{:.*}", decimals, js_round(v, 9));
    let shown = if (-4..=-1).contains(&exp) {
        // toPrecision(10 + exp): nine decimals here
        trim_zeros(format!("{v:.9}"))
    } else if exp == 10 {
        let text = format!("{v:.10}");
        text[..12].trim_end_matches('.').to_string()
    } else if exp.abs() <= 9 {
        if total <= 11 {
            fixed(frac)
        } else if exp == 9 {
            format!("{}", v.floor())
        } else if exp >= 0 {
            format!("{}", js_round(v, 9 - exp))
        } else {
            exponent_form()
        }
    } else if total >= 12 {
        exponent_form()
    } else {
        fixed(frac)
    };
    format!("{sign}{shown}")
}

fn trim_zeros(text: String) -> String {
    if text.contains('.') {
        text.trim_end_matches('0').trim_end_matches('.').to_string()
    } else {
        text
    }
}

/// numfmt's `round`: JS `Math.round` on the scaled value, symmetric about zero.
fn js_round(number: f64, places: i32) -> f64 {
    if places == 0 {
        return (number + 0.5).floor();
    }
    let p = 10f64.powi(places);
    (number * p + 0.5).floor() / p
}

/// numfmt's `numdec` for a positive number: the characters it needs and its decimals, of
/// at most 15 significant digits.
fn digits(v: f64) -> (usize, usize) {
    if v == 0.0 {
        return (1, 0);
    }
    let int_size = (v.log10() + 1.0).floor() as i32;
    let mut period = 0;
    let mut frac = 0;
    if v.floor() != v {
        period = 1;
        let scaled = format!("{}", js_round(v * 10f64.powi(-int_size), 15));
        let mut f = scaled.len() as i32;
        let mut leading = true;
        for c in scaled.chars() {
            if c == '.' {
                f -= 1;
                break;
            } else if c == '0' && leading {
                f -= 1;
            } else {
                leading = false;
            }
        }
        frac = f - int_size;
        if frac < 0 {
            frac = 0;
            period = 0;
        }
    }
    let total = int_size.max(1) + period + frac;
    (total as usize, frac as usize)
}

/// Non-ASCII symbols outside quotes (`£`, `¥`, `€`) quoted, as IronCalc's parser refuses them
/// bare where numfmt takes them as literals.
fn quote_symbols(code: &str) -> String {
    let mut out = String::new();
    let mut quoted = false;
    let mut chars = code.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => {
                quoted = !quoted;
                out.push(c);
            }
            '\\' if !quoted => {
                out.push(c);
                out.extend(chars.next());
            }
            // joined to a literal just closed: `""` would read as an escaped quote
            c if !quoted && !c.is_ascii() && out.ends_with('"') => {
                out.pop();
                out.push(c);
                out.push('"');
            }
            c if !quoted && !c.is_ascii() => {
                out.push('"');
                out.push(c);
                out.push('"');
            }
            c => out.push(c),
        }
    }
    out
}

// Grouping counts digit positions from the right, even across intervening literals.
fn fill_integer(pattern: &str, out: &mut [String], digits: &str) {
    let slots = ['0', '#', '?'];
    let first = pattern.find(slots);
    let mut digits = digits.bytes().rev();
    let mut places = 0;
    for (i, c) in pattern.rmatch_indices(slots) {
        out[i].clear();
        let extra = if Some(i) == first { digits.len() } else { 0 };
        let pad = if c == "?" { b' ' } else { c.as_bytes()[0] };
        for _ in 0..extra.max(1) {
            let d = digits.next().unwrap_or(pad) as char;
            if d != '#' {
                if pattern.contains(',') && places > 0 && places % 3 == 0 {
                    out[i].insert(0, if d == ' ' { ' ' } else { ',' });
                }
                out[i].insert(0, d);
            }
            places += 1;
        }
    }
}

fn pattern_text(value: f64, sections: &[String]) -> Option<String> {
    let [section] = sections else { return None };
    if section.chars().all(|c| matches!(c, '0' | '#' | '?' | '.')) {
        return None;
    }
    // One ASCII position per token keeps quoted and escaped text out of the pattern.
    let mut pattern = String::new();
    let mut out = Vec::new();
    let slots = ['#', '0', '?'];
    for piece in pieces(section) {
        let (c, text) = match piece {
            Piece::Char(',') if pattern.ends_with(slots) => (',', String::new()),
            Piece::Char(c) if c.is_ascii() => (c, c.to_string()),
            Piece::Char(c) => (' ', c.to_string()),
            Piece::Literal(text) => (' ', text),
            // a colour, a currency or a condition: IronCalc's
            Piece::Bracket(_) => return None,
        };
        pattern.push(c);
        out.push(text);
    }
    let first = pattern.find(slots)?;
    if let Some(slash) = pattern.find('/') {
        let end = pattern[..slash].rfind(slots)? + 1;
        let start = pattern[..end].trim_end_matches(slots).len();
        let num = &pattern[start..end];
        let whole = &pattern[..start];
        let mixed = first < start;
        let digit = |c: char| c.is_ascii_digit() || matches!(c, '#' | '?');
        let den = slash + 1 + pattern[slash + 1..].find(digit)?;
        let width = pattern[den..].chars().take_while(|&c| digit(c)).count();
        let bottom = &pattern[den..den + width];
        let fixed = bottom.parse::<u32>().ok().filter(|d| *d > 0);
        let part = if mixed { value.fract() } else { value };
        let (mut n, d) = match fixed {
            Some(d) => ((part * f64::from(d)).round(), f64::from(d)),
            None => dec2frac(part, width as i32),
        };
        let mut integer = value.trunc();
        if mixed && n == d {
            integer += 1.0;
            n = 0.0;
        }
        let hidden = mixed && n == 0.0 && !num.contains('0');
        let show =
            integer > 0.0 || hidden || whole.contains('0') || n == 0.0 && whole.contains('?');
        if let Some(last) = whole.rfind(slots) {
            let digits = integer.to_string();
            fill_integer(whole, &mut out, if show { &digits } else { "" });
            let pad = pattern[..end].contains('?');
            if hidden || !show {
                let blank = pad || hidden && (bottom.contains('?') || fixed.is_some());
                let until = if hidden { den + width } else { start };
                for text in &mut out[last + 1..until] {
                    *text = " ".repeat(if blank { text.chars().count() } else { 0 });
                }
            }
        }
        if !hidden {
            fill_integer(num, &mut out[start..end], &n.to_string());
            out[den..den + width].fill(String::new());
            out[den] = if bottom.bytes().all(|c| c == b'0') {
                format!("{:0>width$}", d.to_string())
            } else {
                let width = if bottom.contains('?') { width } else { 0 };
                format!("{d:<width$}")
            };
        }
        return Some(out.concat());
    }
    let mut number = value;
    let exponent = pattern.find(['e', 'E']);
    let mantissa = &pattern[..exponent.unwrap_or(pattern.len())];
    let (whole, decimals) = mantissa.split_once('.').unwrap_or((mantissa, ""));
    let precision = decimals.matches(slots).count();
    if let Some(e) = exponent {
        let exp = &pattern[e + 1..];
        let sign = exp.starts_with(['+', '-']);
        if e < first || !exp.contains(slots) {
            return None;
        }
        let width = whole.matches(slots).count().max(1) as i32;
        let order = if value == 0.0 {
            0
        } else {
            value.log10().floor() as i32
        };
        let mut power = order.div_euclid(width) * width;
        number /= 10f64.powi(power);
        if js_round(number, precision as i32) >= 10f64.powi(width) {
            power += width;
            number = 1.0;
        }
        if sign {
            out[e + 1].clear();
        }
        if power < 0 || exp.starts_with('+') {
            out[e].push(if power < 0 { '-' } else { '+' });
        }
        fill_integer(exp, &mut out[e + 1..], &power.abs().to_string());
    } else {
        let last = pattern.rfind(slots)?;
        let middle = &pattern[first..last];
        if middle.trim_matches(['0', '#', '?', ',', '.']).is_empty() {
            return None;
        }
    }
    let rounded = js_round(number, precision as i32);
    let mut digits = rounded.trunc().to_string();
    if value == 0.0 && !whole.contains('0') && exponent.is_some() {
        digits = "0".repeat(whole.matches(slots).count());
    }
    fill_integer(whole, &mut out, &digits);
    let tail = format!("{:.precision$}", rounded.fract());
    let mut decimal = tail.trim_end_matches('0').chars().skip(2);
    for (i, c) in decimals.match_indices(slots) {
        let pad = match c {
            "?" => " ",
            "0" => "0",
            _ => "",
        };
        out[whole.len() + 1 + i] = decimal
            .next()
            .map(|d| d.to_string())
            .unwrap_or_else(|| pad.into());
    }
    Some(out.concat())
}

/// numfmt's `dec2frac`: continued fractions until the denominator would reach
/// 10^`digits` or the value is met.
fn dec2frac(number: f64, digits: i32) -> (f64, f64) {
    if number % 1.0 == 0.0 {
        return (number, 1.0);
    }
    let max_d = 10f64.powi(digits);
    let (mut z, mut last_d, mut n, mut d) = (number, 0.0, 0.0, 1.0);
    let mut last_n;
    loop {
        z = 1.0 / (z - z.floor());
        let previous = d;
        d = d * z.floor() + last_d;
        last_d = previous;
        last_n = std::mem::replace(&mut n, (number * d + 0.5).floor());
        if d >= max_d {
            return (last_n, last_d);
        }
        if (number - n / d).abs() < 1e-13 || z == z.floor() {
            return (n, d);
        }
    }
}

/// IronCalc writes a zero exponent as `E-00` under `E+`; numfmt as `E+00`.
fn positive_zero_exponent(text: &str) -> String {
    for marker in ["E-", "e-"] {
        if let Some(at) = text.find(marker) {
            let digits = &text[at + 2..];
            let zeros = digits
                .chars()
                .take_while(|c| c.is_ascii_digit())
                .collect::<String>();
            if !zeros.is_empty() && zeros.chars().all(|c| c == '0') {
                return format!("{}{}+{}", &text[..at], &marker[..1], digits);
            }
        }
    }
    text.to_string()
}

/// A date or time code: date and time letters, no digit placeholder but a seconds fraction's
/// zeros (`ss.000`).
fn is_date_code(section: &str) -> bool {
    let all = pieces(section);
    let mut after_point = false;
    let placeholder = all.iter().any(|p| match p {
        Piece::Char('.') => {
            after_point = true;
            false
        }
        Piece::Char('0') if after_point => false,
        Piece::Char('0' | '#' | '?') => true,
        _ => {
            after_point = false;
            false
        }
    });
    !placeholder
        && all.iter().any(|p| match p {
            Piece::Char(c) => matches!(c.to_ascii_lowercase(), 'y' | 'm' | 'd' | 'h' | 's' | 'e'),
            Piece::Bracket(inner) => is_elapsed(inner),
            Piece::Literal(_) => false,
        })
}

fn is_elapsed_code(section: &str) -> bool {
    pieces(section)
        .iter()
        .any(|p| matches!(p, Piece::Bracket(inner) if is_elapsed(inner)))
}

fn is_elapsed(inner: &str) -> bool {
    let inner = inner.to_ascii_lowercase();
    !inner.is_empty()
        && ["h", "m", "s"]
            .iter()
            .any(|u| inner.chars().all(|c| c.to_string() == *u))
}

/// Largest serial numfmt shows as a date (9999-12-31); past it, the number.
const LAST_SERIAL: f64 = 2_958_466.0;

#[derive(Clone, Copy, PartialEq)]
enum Token {
    Year(usize),
    Month(usize),
    Minute(usize),
    Day(usize),
    Hour(usize),
    Second(usize),
    Fraction(usize),
    Elapsed(char, usize),
    AmPm(bool, bool),
}

/// A date or time code rendered as numfmt does, for serials from 0 to 9999-12-31; None for
/// a negative serial (left to the number).
fn date_text(value: f64, section: &str, date1904: bool) -> Option<String> {
    if !(0.0..LAST_SERIAL).contains(&value) {
        return None;
    }
    // the tokens, with literals between them
    let mut tokens: Vec<Result<Token, String>> = Vec::new();
    let all = pieces(section);
    let mut index = 0;
    let mut elapsed = Vec::new();
    let lower = |p: &Piece| match p {
        Piece::Char(c) => Some(c.to_ascii_lowercase()),
        _ => None,
    };
    while index < all.len() {
        let piece = &all[index];
        let run = |c: char| {
            all[index..]
                .iter()
                .take_while(|p| lower(p) == Some(c))
                .count()
        };
        match piece {
            Piece::Bracket(inner) if is_elapsed(inner) => {
                let unit = inner.as_bytes()[0].to_ascii_lowercase() as char;
                elapsed.push(unit);
                tokens.push(Ok(Token::Elapsed(unit, inner.len())));
            }
            Piece::Bracket(_) => {}
            Piece::Literal(literal) => tokens.push(Err(literal.clone())),
            Piece::Char(c) => {
                let c = *c;
                let upper_rest: String = all[index..]
                    .iter()
                    .take(5)
                    .filter_map(|p| match p {
                        Piece::Char(c) => Some(c.to_ascii_uppercase()),
                        _ => None,
                    })
                    .collect();
                if upper_rest.starts_with("AM/PM") {
                    tokens.push(Ok(Token::AmPm(true, false)));
                    index += 5;
                    continue;
                }
                if upper_rest.starts_with("A/P") {
                    tokens.push(Ok(Token::AmPm(false, c.is_ascii_lowercase())));
                    index += 3;
                    continue;
                }
                let lc = c.to_ascii_lowercase();
                let n = run(lc);
                let token = match lc {
                    'y' => Token::Year(n),
                    'e' => Token::Year(4),
                    'm' => Token::Month(n),
                    'd' => Token::Day(n),
                    'h' | 's' if elapsed.contains(&lc) => Token::Elapsed(lc, n),
                    'h' => Token::Hour(n),
                    's' => Token::Second(n),
                    '.' if tokens
                        .iter()
                        .rev()
                        .find_map(|t| t.as_ref().ok())
                        .is_some_and(|t| {
                            matches!(t, Token::Second(_) | Token::Elapsed('s', _))
                        })
                        && all.get(index + 1).and_then(lower) == Some('0') =>
                    {
                        let zeros = all[index + 1..]
                            .iter()
                            .take_while(|p| lower(p) == Some('0'))
                            .count();
                        tokens.push(Ok(Token::Fraction(zeros)));
                        index += 1 + zeros;
                        continue;
                    }
                    _ => {
                        tokens.push(Err(c.to_string()));
                        index += 1;
                        continue;
                    }
                };
                tokens.push(Ok(token));
                index += n;
                continue;
            }
        }
        index += 1;
    }
    // m after an hour or before a second is minutes
    let kinds: Vec<usize> = (0..tokens.len()).filter(|i| tokens[*i].is_ok()).collect();
    for (k, &i) in kinds.iter().enumerate() {
        if let Ok(Token::Month(n)) = tokens[i] {
            let previous = k.checked_sub(1).map(|p| tokens[kinds[p]].clone());
            let next = kinds.get(k + 1).map(|&p| tokens[p].clone());
            let after_hour = matches!(previous, Some(Ok(Token::Hour(_) | Token::Elapsed('h', _))));
            let before_second = matches!(next, Some(Ok(Token::Second(_) | Token::Elapsed('s', _))));
            if n <= 2 && (after_hour || before_second) {
                tokens[i] = Ok(Token::Minute(n));
            }
        }
    }
    let decimals = tokens
        .iter()
        .find_map(|t| match t {
            Ok(Token::Fraction(n)) => Some(*n),
            _ => None,
        })
        .unwrap_or(0);
    let scale = 10f64.powi(decimals as i32);
    // the time rounded to the shown precision, carried into the day; a code without a time
    // names the day the serial is in
    let has_time = tokens.iter().any(|t| {
        !matches!(
            t,
            Err(_) | Ok(Token::Year(_) | Token::Month(_) | Token::Day(_))
        )
    });
    let total_seconds = if has_time {
        (value * 86_400.0 * scale).round() / scale
    } else {
        value.floor() * 86_400.0
    };
    let days = (total_seconds / 86_400.0).floor();
    let in_day = total_seconds - days * 86_400.0;
    let whole = in_day.floor();
    let fraction = in_day - whole;
    let (hour, minute, second) = (
        whole as i64 / 3600,
        (whole as i64 / 60) % 60,
        whole as i64 % 60,
    );
    let (year, month, day) = civil(days as i64, date1904);
    let weekday = (days as i64 + if date1904 { 5 } else { 6 }) % 7;
    let twelve = tokens.iter().any(|t| matches!(t, Ok(Token::AmPm(..))));
    let mut out = String::new();
    for token in &tokens {
        match token {
            Err(literal) => out.push_str(literal),
            Ok(Token::Year(n)) => {
                if *n <= 2 {
                    out.push_str(&format!("{:02}", year % 100))
                } else {
                    out.push_str(&format!("{year:04}"))
                }
            }
            Ok(Token::Month(n)) => out.push_str(&match n {
                1 => month.to_string(),
                2 => format!("{month:02}"),
                3 => MONTHS[month as usize - 1][..3].to_string(),
                5 => MONTHS[month as usize - 1][..1].to_string(),
                _ => MONTHS[month as usize - 1].to_string(),
            }),
            Ok(Token::Day(n)) => out.push_str(&match n {
                1 => day.to_string(),
                2 => format!("{day:02}"),
                3 => DAYS[weekday as usize][..3].to_string(),
                _ => DAYS[weekday as usize].to_string(),
            }),
            Ok(Token::Hour(n)) => {
                let shown = if twelve { (hour + 11) % 12 + 1 } else { hour };
                out.push_str(&if *n >= 2 {
                    format!("{shown:02}")
                } else {
                    shown.to_string()
                });
            }
            Ok(Token::Minute(n)) => out.push_str(&if *n >= 2 {
                format!("{minute:02}")
            } else {
                minute.to_string()
            }),
            Ok(Token::Second(n)) => out.push_str(&if *n >= 2 {
                format!("{second:02}")
            } else {
                second.to_string()
            }),
            Ok(Token::Fraction(n)) => {
                let digits = format!("{:.*}", n, fraction);
                out.push_str(&digits[1..]);
            }
            Ok(Token::Elapsed(unit, n)) => {
                let total = (total_seconds - fraction).round() as i64;
                let shown = match unit {
                    'h' => total / 3600,
                    'm' => total / 60,
                    _ => total,
                };
                out.push_str(&format!("{shown:0n$}", n = *n));
            }
            Ok(Token::AmPm(full, lower)) => {
                let shown = match (hour < 12, full) {
                    (true, true) => "AM",
                    (false, true) => "PM",
                    (true, false) => "A",
                    (false, false) => "P",
                };
                // `a/p` keeps the code's case, `am/pm` does not (numfmt)
                out.push_str(&if *lower && !full {
                    shown.to_ascii_lowercase()
                } else {
                    shown.into()
                });
            }
        }
    }
    Some(out)
}

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];
const DAYS: [&str; 7] = [
    "Sunday",
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday",
];

/// Year, month and day of a serial day: 1900's has day 0 (January 0) and Lotus's 29 February
/// 1900 (day 60); 1904's starts on 1 January 1904.
fn civil(days: i64, date1904: bool) -> (i64, i64, i64) {
    if !date1904 {
        if days == 0 {
            return (1900, 1, 0);
        }
        if days == 60 {
            return (1900, 2, 29);
        }
    }
    // days since 1970-01-01
    let unix = if date1904 {
        days - 24_107
    } else if days < 60 {
        days - 25_568
    } else {
        days - 25_569
    };
    let z = unix + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// The same answers as textFunction's (display-text.test.ts, quoted units).
    #[test]
    fn quoted_units_are_text_never_an_elapsed_time() {
        for (value, code, shown) in [
            (0.5, "hh\"h\"mm", "12h00"),
            (0.5, "hh\\hmm", "12h00"),
            (0.5, "h\" h \"m\" m \"s\" s\"", "12 h 0 m 0 s"),
            (1.5, "[h]\"h\"mm", "36h00"),
            (0.5, "\"[h]\"hh", "[h]12"),
            (7.0, "0\"h\"", "7h"),
        ] {
            let native = text(Ok(value), code, false);
            assert_eq!(native.as_deref(), Some(shown), "{code}");
        }
    }

    #[test]
    fn text_agrees_with_the_editor_on_its_case_table() {
        let cases: Vec<Value> =
            serde_json::from_str(include_str!("sheets_text_cases.json")).unwrap();
        let mut differ = Vec::new();

        let mut out_of_range = 0;
        let mut past_15_digits = 0;
        for case in &cases {
            let code = case["code"].as_str().unwrap();
            let value = match &case["value"] {
                Value::String(text) => Err(text.as_str()),
                number => Ok(number.as_f64().unwrap()),
            };
            let date1904 = case["date1904"] == true;
            let native = text(value, code, date1904).unwrap_or_else(|| "#VALUE!".into());
            if native == case["expected"].as_str().unwrap() {
                continue;
            }
            // a date or time code on a negative serial or one past 9999-12-31: numfmt's
            // own answers there are not Excel's either
            if is_date_code(code) && value.is_ok_and(|v| !(0.0..LAST_SERIAL).contains(&v)) {
                out_of_range += 1;
                continue;
            }
            // digits past a double's 15 significant ones under a digit code: numfmt shows
            // float noise (…011,999,980.00), Excel zeros, IronCalc the double's digits
            if value.is_ok_and(|v| v.abs() >= 1e15) && !code.eq_ignore_ascii_case("general") {
                past_15_digits += 1;
                continue;
            }
            differ.push(format!(
                "{code:?} {} 1904={date1904}: native {native:?} editor {}",
                case["value"], case["expected"]
            ));
        }
        for line in &differ {
            eprintln!("{line}");
        }
        eprintln!(
            "{} of {} agree; {out_of_range} out-of-range dates, {past_15_digits} numbers past \
             15 digits and {} corpus cases part",
            cases.len() - differ.len() - out_of_range - past_15_digits,
            cases.len(),
            differ.len()
        );
        assert!(differ.is_empty());
    }
}
