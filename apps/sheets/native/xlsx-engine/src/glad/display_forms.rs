// SPDX-License-Identifier: Apache-2.0
//! How Excel shows what a file spells with markers: spill references, implicit
//! intersection and LET or LAMBDA parameters.

/// `_xlfn.ANCHORARRAY(F2)` → `F2#`, `_xlfn.SINGLE(x)` → `@x`
/// (`@(x)` when `x` is more than one operand) and `_xlpm.name` → `name`,
/// outside string literals, quoted sheet names and bracketed references
/// (docs/spec/editors.md, Formula storage forms). The save side writes the
/// file forms back (`packages/ooxml-repair`).
pub(crate) fn excel_display_forms(formula: &str) -> String {
    if !formula.contains("_xl") {
        return formula.to_owned();
    }
    let bytes = formula.as_bytes();
    let mut out = String::with_capacity(formula.len());
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte == b'"' || byte == b'\'' {
            let end = quoted_end(bytes, index);
            out.push_str(&formula[index..end]);
            index = end;
            continue;
        }
        if byte == b'[' {
            let end = bracket_end(bytes, index);
            out.push_str(&formula[index..end]);
            index = end;
            continue;
        }
        if is_formula_name_byte(byte) {
            let end = name_end(bytes, index);
            let token = &formula[index..end];
            if let Some((marker, name)) = token.split_at_checked(6)
                && marker.eq_ignore_ascii_case("_xlpm.")
                && !name.is_empty()
            {
                out.push_str(name);
                index = end;
                continue;
            }
            let anchor = token.eq_ignore_ascii_case("_xlfn.ANCHORARRAY");
            let single = token.eq_ignore_ascii_case("_xlfn.SINGLE");
            if (anchor || single) && bytes.get(end) == Some(&b'(') {
                let close = group_end(bytes, end);
                if close > end + 1 && bytes[close - 1] == b')' {
                    let inner = excel_display_forms(formula[end + 1..close - 1].trim());
                    if anchor {
                        out.push_str(&inner);
                        out.push('#');
                    } else if operand_end(inner.as_bytes(), 0) == inner.len() {
                        out.push('@');
                        out.push_str(&inner);
                    } else {
                        out.push_str("@(");
                        out.push_str(&inner);
                        out.push(')');
                    }
                    index = close;
                    continue;
                }
            }
            out.push_str(token);
            index = end;
            continue;
        }
        out.push(byte as char);
        index += 1;
    }
    out
}

/// Name bytes of a formula token; any non-ASCII byte belongs to a name.
fn is_formula_name_byte(byte: u8) -> bool {
    byte >= 0x80
        || byte.is_ascii_alphanumeric()
        || matches!(byte, b'_' | b'.' | b'\\' | b'$' | b'?')
}

fn name_end(bytes: &[u8], mut index: usize) -> usize {
    while index < bytes.len() && is_formula_name_byte(bytes[index]) {
        index += 1;
    }
    index
}

fn quoted_end(bytes: &[u8], start: usize) -> usize {
    let quote = bytes[start];
    let mut index = start + 1;
    while index < bytes.len() {
        if bytes[index] == quote {
            if bytes.get(index + 1) == Some(&quote) {
                index += 2;
                continue;
            }
            return index + 1;
        }
        index += 1;
    }
    bytes.len()
}

fn bracket_end(bytes: &[u8], start: usize) -> usize {
    let mut depth = 0usize;
    for (index, byte) in bytes.iter().enumerate().skip(start) {
        if *byte == b'[' {
            depth += 1;
        } else if *byte == b']' {
            depth -= 1;
            if depth == 0 {
                return index + 1;
            }
        }
    }
    bytes.len()
}

/// End of the parenthesised group that opens at `start`.
fn group_end(bytes: &[u8], start: usize) -> usize {
    let mut depth = 0usize;
    let mut index = start;
    while index < bytes.len() {
        match bytes[index] {
            b'"' | b'\'' => {
                index = quoted_end(bytes, index);
                continue;
            }
            b'[' => {
                index = bracket_end(bytes, index);
                continue;
            }
            b'(' | b'{' => depth += 1,
            b')' | b'}' => {
                depth -= 1;
                if depth == 0 {
                    return index + 1;
                }
            }
            _ => {}
        }
        index += 1;
    }
    bytes.len()
}

/// End of a sheet prefix (`Sheet1!`, `'My sheet'!`) at `start`; `start` when none.
fn prefix_end(bytes: &[u8], start: usize) -> usize {
    let end = if bytes.get(start) == Some(&b'\'') {
        quoted_end(bytes, start)
    } else {
        name_end(bytes, start)
    };
    if end > start && bytes.get(end) == Some(&b'!') {
        end + 1
    } else {
        start
    }
}

/// End of the single operand `@` can stand before: a reference, range, name,
/// call or group (the same rule as the save side's).
fn operand_end(bytes: &[u8], start: usize) -> usize {
    if bytes.get(start) == Some(&b'(') {
        return group_end(bytes, start);
    }
    let mut index = prefix_end(bytes, start);
    let end = name_end(bytes, index);
    if end == index {
        return start;
    }
    index = end;
    match bytes.get(index) {
        Some(b'(') => return group_end(bytes, index),
        Some(b'[') => index = bracket_end(bytes, index),
        _ => {}
    }
    if bytes.get(index) == Some(&b':') {
        let from = prefix_end(bytes, index + 1);
        let to = name_end(bytes, from);
        if to > from {
            index = to;
        }
    }
    if bytes.get(index) == Some(&b'#') {
        index += 1;
    }
    index
}
