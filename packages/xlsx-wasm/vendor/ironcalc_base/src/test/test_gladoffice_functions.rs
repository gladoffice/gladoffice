// SPDX-License-Identifier: Apache-2.0
// The functions GladOffice adds to IronCalc (docs/spec/editors/spreadsheet.md, Formula
// functions the headless engine adds). "#NAME?" from these is "not computed here": the save,
// the recalculation overlay and the CLI keep the value the file stores.
#![allow(clippy::unwrap_used)]

use std::time::{Duration, Instant};

use crate::test::util::new_empty_model;

const NOT_COMPUTED: &str = "#NAME?";

#[test]
fn let_binds_names_typed_and_from_files() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(x,2,x*3)");
    model._set(
        "A2",
        "=_xlfn.LET(_xlpm.rate,0.5,_xlpm.base,B1,_xlpm.base*_xlpm.rate)",
    );
    model._set("B1", "10");
    model._set("A3", "=LET(rng,B1:B3,SUM(rng))");
    model._set("B2", "5");
    model._set("A4", "=LET(x,1,LET(x,2,x)+x)");
    model._set("A5", "=x");
    model._set("A6", "=LET(x,2)");
    model._set("A7", "=LET(x,1,y,x+1,LET(x,y*10,x+y))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"6");
    assert_eq!(model._get_text("A2"), *"5");
    assert_eq!(model._get_text("A3"), *"15");
    assert_eq!(model._get_text("A4"), *"3");
    assert_eq!(model._get_text("A5"), *"#NAME?");
    assert_eq!(model._get_text("A6"), *"#ERROR!");
    assert_eq!(model._get_text("A7"), *"22");
}

#[test]
fn let_names_do_not_leak_into_other_cells() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(x,5,x+B1)");
    model._set("B1", "=x");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"#NAME?");
}

#[test]
fn let_keeps_references() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(x,E2,ROW(x))");
    model._set("A2", "=_xlfn.LET(_xlpm.x,E2,ROW(_xlpm.x))");
    model._set("A3", "=LET(rng,E1:E3,ROWS(rng)*10+SUM(rng))");
    model._set("E1", "1");
    model._set("E2", "2");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"2");
    assert_eq!(model._get_text("A2"), *"2");
    assert_eq!(model._get_text("A3"), *"33");
}

#[test]
fn let_refuses_a_name_declared_twice() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(x,2,X,3,x)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), NOT_COMPUTED);
}

/// A LET name with letters past ASCII computes, or is left to Excel (#ERROR! is kept like
/// #NAME?); never another value.
#[test]
fn unicode_let_names_compute_or_are_left_to_excel() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(größe,2,größe*3)");
    model._set("A2", "=LET(数量,4,数量+1)");
    model.evaluate();
    for (cell, value) in [("A1", "6"), ("A2", "5")] {
        let text = model._get_text(cell);
        assert!(
            text == value || text == "#ERROR!" || text == NOT_COMPUTED,
            "{cell}: {text}"
        );
    }
}

#[test]
fn let_does_not_hide_a_function_array_from_sumproduct() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(ids,ROW(B1:B3),SUMPRODUCT(ids))");
    model._set("A2", "=LET(rnd,RAND(),rnd-rnd)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), NOT_COMPUTED);
    assert_eq!(model._get_text("A2"), NOT_COMPUTED);
}

#[test]
fn not_computed_survives_iferror_and_reaches_readers() {
    let mut model = new_empty_model();
    model._set("A1", "=IFERROR(SUMPRODUCT(ROW(B1:B3)),0)");
    model._set("A2", "=IFERROR(A1,0)+1");
    model._set("A3", "=IFERROR(A4,0)+1");
    model._set("A4", "=ISERROR(SUMPRODUCT(ROW(B1:B3)))");
    model._set("A5", "=IFERROR(1/0,7)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), NOT_COMPUTED);
    assert_eq!(model._get_text("A2"), NOT_COMPUTED);
    assert_eq!(model._get_text("A3"), NOT_COMPUTED);
    assert_eq!(model._get_text("A4"), NOT_COMPUTED);
    assert_eq!(model._get_text("A5"), *"7");
}

#[test]
fn hyperlink_shows_the_friendly_name_or_the_link() {
    let mut model = new_empty_model();
    model._set("A1", "=HYPERLINK(\"https://example.com\",\"Example\")");
    model._set("A2", "=HYPERLINK(\"https://example.com\")");
    model._set("A3", "=HYPERLINK(\"https://example.com\",B1)");
    model._set("A4", "=HYPERLINK(NA(),\"Report\")");
    model._set("B1", "42");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"Example");
    assert_eq!(model._get_text("A2"), *"https://example.com");
    assert_eq!(model._get_text("A3"), *"42");
    assert_eq!(model._get_text("A4"), *"#N/A");
}

#[test]
fn forecast_linear_fits_the_least_squares_line() {
    let mut model = new_empty_model();
    for (row, (x, y)) in [(1, 3), (2, 5), (3, 7), (4, 9)].iter().enumerate() {
        model._set(&format!("A{}", row + 1), &x.to_string());
        model._set(&format!("B{}", row + 1), &y.to_string());
    }
    model._set("C1", "=FORECAST.LINEAR(5,B1:B4,A1:A4)");
    model._set("C2", "=_xlfn.FORECAST.LINEAR(10,B1:B4,A1:A4)");
    model._set("C3", "=FORECAST(0,B1:B4,A1:A4)");
    model._set("C4", "=FORECAST(1,B1:B4,D1:D4)");
    model._set("C5", "=FORECAST(5,B:B,A:A)");
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"11");
    assert_eq!(model._get_text("C2"), *"21");
    assert_eq!(model._get_text("C3"), *"1");
    assert_eq!(model._get_text("C4"), *"#DIV/0!");
    assert_eq!(model._get_text("C5"), *"11");
}

#[test]
fn forecast_checks_sizes_errors_sheets_and_variance() {
    let mut model = new_empty_model();
    model.add_sheet("Inputs").unwrap();
    for row in 1..=3 {
        model._set(&format!("C{row}"), &(row * 2).to_string());
        model._set(&format!("Inputs!A{row}"), &row.to_string());
    }
    model._set("A1", "=FORECAST(3,{4,8},{1,2,3})");
    model._set("A2", "=FORECAST(3,NA(),{1,2})");
    model._set("A3", "=FORECAST(4,Sheet1!C1:C3,Inputs!A1:A3)");
    model._set("A4", "=FORECAST(1,{2,4,6},{0.1,0.1,0.1})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#N/A");
    assert_eq!(model._get_text("A2"), *"#N/A");
    assert_eq!(model._get_text("A3"), *"8");
    assert_eq!(model._get_text("A4"), *"#DIV/0!");
}

#[test]
fn regextest_matches_with_optional_case() {
    let mut model = new_empty_model();
    model._set("A1", "=REGEXTEST(\"abc\",\"b\")");
    model._set("A2", "=REGEXTEST(\"abc\",\"^B\")");
    model._set("A3", "=REGEXTEST(\"Bcd\",\"^b\",1)");
    model._set("A4", "=REGEXTEST(\"abc\",\"(\")");
    model._set("A5", "=_xlfn.REGEXTEST(\"a1\",\"[0-9]\")");
    model._set("A6", "=REGEXTEST(B1:B2,\"a\")");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"FALSE");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), NOT_COMPUTED);
    assert_eq!(model._get_text("A5"), *"TRUE");
    assert_eq!(model._get_text("A6"), NOT_COMPUTED);
}

/// The table the editor's test runs too (apps/sheets/tests/formula-excel-functions.test.ts).
#[test]
fn regextest_case_table_matches_the_editor() {
    let table: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../../apps/sheets/tests/regextest-cases.json"
    ))
    .unwrap();
    let cases = table.as_array().unwrap();
    let quote = |text: &str| format!("\"{}\"", text.replace('"', "\"\""));
    let mut model = new_empty_model();
    for (index, case) in cases.iter().enumerate() {
        let text = match case.get("textFormula") {
            Some(formula) => formula.as_str().unwrap().to_string(),
            None => quote(case["text"].as_str().unwrap()),
        };
        let mut formula = format!(
            "=REGEXTEST({text},{}",
            quote(case["pattern"].as_str().unwrap())
        );
        match case.get("case") {
            Some(serde_json::Value::String(s)) => formula += &format!(",{}", quote(s)),
            Some(value) => formula += &format!(",{value}"),
            None => {}
        }
        formula.push(')');
        model._set(&format!("A{}", index + 1), &formula);
    }
    model.evaluate();
    let mut wrong = Vec::new();
    for (index, case) in cases.iter().enumerate() {
        let expected = match &case["expect"] {
            serde_json::Value::Bool(true) => "TRUE".to_string(),
            serde_json::Value::Bool(false) => "FALSE".to_string(),
            serde_json::Value::String(s) if s == "refused" => NOT_COMPUTED.to_string(),
            serde_json::Value::String(s) => s.clone(),
            other => panic!("unknown expectation {other}"),
        };
        let got = model._get_text(&format!("A{}", index + 1));
        if got != expected {
            wrong.push(format!("{case} gave {got}"));
        }
    }
    assert!(wrong.is_empty(), "{}", wrong.join("\n"));
}

#[test]
fn sumproduct_multiplies_and_sums_arrays() {
    let mut model = new_empty_model();
    model._set("A1", "x");
    model._set("A2", "y");
    model._set("A3", "x");
    model._set("B1", "1");
    model._set("B2", "2");
    model._set("B3", "3");
    model._set("C1", "4");
    model._set("C2", "5");
    model._set("C3", "6");
    model._set("D1", "=SUMPRODUCT(B1:B3,C1:C3)");
    model._set("D2", "=SUMPRODUCT((A1:A3=\"x\")*B1:B3)");
    model._set("D3", "=SUMPRODUCT(--(B1:B3>1))");
    model._set("D4", "=SUMPRODUCT(B1:B3,C1:C2)");
    model._set("D5", "=SUMPRODUCT(A1:A3)");
    model._set("D6", "=SUMPRODUCT({1,2,3},{4,5,6})");
    model._set("D7", "=SUMPRODUCT(ROW(B1:B3))");
    model.evaluate();
    assert_eq!(model._get_text("D1"), *"32");
    assert_eq!(model._get_text("D2"), *"4");
    assert_eq!(model._get_text("D3"), *"2");
    assert_eq!(model._get_text("D4"), *"#VALUE!");
    assert_eq!(model._get_text("D5"), *"0");
    assert_eq!(model._get_text("D6"), *"32");
    // a function's array result is left to Excel (no cached value headless)
    assert_eq!(model._get_text("D7"), NOT_COMPUTED);
}

#[test]
fn sumproduct_cuts_whole_columns_and_counts_their_blank_rows() {
    let mut model = new_empty_model();
    model.add_sheet("Other").unwrap();
    model._set("A1", "x");
    model._set("A2", "0");
    model._set("A3", "5");
    model._set("B1", "2");
    model._set("B3", "7");
    model._set("Other!A1", "3");
    model._set("C1", "=SUMPRODUCT((A:A=\"x\")*B:B)");
    model._set("C2", "=SUMPRODUCT(--(A:A=0))");
    model._set("C3", "=SUMPRODUCT(--(A:A<>0))");
    model._set("C4", "=SUMPRODUCT(--(Other!A:A=3),--(A:A=\"x\"))");
    model._set("C5", "=SUMPRODUCT(--(A:A=0),B1:B3)");
    let start = Instant::now();
    model.evaluate();
    assert!(start.elapsed() < Duration::from_secs(5));
    assert_eq!(model._get_text("C1"), *"2");
    // A2 and the 1,048,573 blank cells
    assert_eq!(model._get_text("C2"), *"1048574");
    assert_eq!(model._get_text("C3"), *"2");
    assert_eq!(model._get_text("C4"), *"1");
    assert_eq!(model._get_text("C5"), NOT_COMPUTED);
}

#[test]
fn whole_rows_and_huge_arrays_are_not_computed_fast() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("C5", "=SUMPRODUCT(--(A:XFD=1))");
    model._set("C6", "=SUM(-A:XFD)");
    model._set("C7", "=SUMPRODUCT(--(A1:A300000=1))");
    model._set("C8", "=SUMPRODUCT(--(1:1=1))");
    let start = Instant::now();
    model.evaluate();
    assert!(start.elapsed() < Duration::from_secs(5));
    for cell in ["C5", "C6", "C7", "C8"] {
        assert_eq!(model._get_text(cell), NOT_COMPUTED, "{cell}");
    }
}

#[test]
fn legacy_comparisons_intersect_their_ranges() {
    let mut model = new_empty_model();
    model._set("A1", "x");
    model._set("A2", "y");
    model._set("A3", "x");
    model._set("B1", "1");
    model._set("B2", "2");
    model._set("B3", "3");
    model._set("C1", "=IF($A:$A=\"x\",1,0)");
    model._set("C2", "=IF($A:$A=\"x\",1,0)");
    model._set("C3", "=IF($A$1:$A$3=\"x\",1,0)");
    model._set("D2", "=-B1:B3");
    model._set("D3", "=MAX(-B1:B3)");
    model._set("D4", "=SUM(B1:B3>1)");
    model._set("D5", "=IF(B1:B3>1,1,0)");
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"1");
    assert_eq!(model._get_text("C2"), *"0");
    assert_eq!(model._get_text("C3"), *"1");
    assert_eq!(model._get_text("D2"), *"-2");
    assert_eq!(model._get_text("D3"), NOT_COMPUTED);
    assert_eq!(model._get_text("D4"), NOT_COMPUTED);
    // row 5 is outside B1:B3: no intersection
    assert_eq!(model._get_text("D5"), *"#VALUE!");
}

#[test]
fn sumproduct_reads_one_cell_ranges_and_cells_like_ranges() {
    let mut model = new_empty_model();
    model._set("E1", "1");
    model._set("E2", "TRUE");
    model._set("E3", "abc");
    model._set("F1", "2");
    model._set("A1", "=SUMPRODUCT(--(E1:E1=1))");
    model._set("A2", "=SUMPRODUCT(-E1:E1)");
    model._set("A3", "=SUMPRODUCT(E2,F1)");
    model._set("A4", "=SUMPRODUCT(E2:E2,F1:F1)");
    model._set("A5", "=SUMPRODUCT(E3,F1)");
    model._set("A6", "=SUMPRODUCT(--(L1:L2=FALSE))");
    model._set("A7", "=SUMPRODUCT(--(L1:L2=TRUE))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1");
    assert_eq!(model._get_text("A2"), *"-1");
    assert_eq!(model._get_text("A3"), *"0");
    assert_eq!(model._get_text("A4"), *"0");
    assert_eq!(model._get_text("A5"), *"0");
    assert_eq!(model._get_text("A6"), *"2");
    assert_eq!(model._get_text("A7"), *"0");
}

#[test]
fn xirr_and_irr_take_array_constants() {
    let mut model = new_empty_model();
    model._set("A1", "=ROUND(XIRR({-100,110},{45658,46023}),6)");
    model._set("A2", "=ROUND(IRR({-100,110}),6)");
    model._set("A3", "=MIRR({-100,-20},0.1,0.1)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"0.1");
    assert_eq!(model._get_text("A2"), *"0.1");
    assert_eq!(model._get_text("A3"), *"#DIV/0!");
}

#[test]
fn scalar_comparisons_and_negation_are_unchanged() {
    let mut model = new_empty_model();
    model._set("B1", "3");
    model._set("A1", "=B1>2");
    model._set("A2", "=-B1");
    model._set("A3", "=50%");
    model._set("A4", "=--TRUE");
    model._set("A5", "=---B1");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"-3");
    assert_eq!(model._get_text("A3"), *"0.5");
    assert_eq!(model._get_text("A4"), *"1");
    assert_eq!(model._get_text("A5"), *"-3");
}

#[test]
fn text_formats_with_the_host_formatter() {
    use crate::Model;
    let mut model = new_empty_model();
    model._set("B1", "1.5");
    model._set("B2", "abc");
    model._set("A1", "=TEXT(B1,\"[h]:mm\")");
    model._set("A2", "=TEXT(B2,\"@!\")");
    model._set("A3", "=TEXT(TRUE,\"x\")");
    model._set("A4", "=TEXT(B1,\"bad\")");
    model._set("A5", "=TEXT(B1,1/0)");
    model._set("A6", "=TEXT(\" 1234\",\"x\")");
    Model::set_text_format(Some(Box::new(|value, code| match (value, code) {
        (_, "bad") => None,
        (Ok(number), _) => Some(format!("{number}|{code}")),
        (Err(text), _) => Some(format!("{text}|{code}")),
    })));
    model.evaluate();
    Model::set_text_format(None);
    assert_eq!(model._get_text("A1"), *"1.5|[h]:mm");
    assert_eq!(model._get_text("A2"), *"abc|@!");
    assert_eq!(model._get_text("A3"), *"TRUE|x");
    assert_eq!(model._get_text("A6"), *"1234|x");
    assert_eq!(model._get_text("A4"), *"#VALUE!");
    assert_eq!(model._get_text("A5"), *"#DIV/0!");
    model.evaluate();
    assert_eq!(model._get_text("A2"), *"abc");
    assert_eq!(model._get_text("A3"), *"TRUE");
}

#[test]
fn a_criterion_tells_an_empty_cell_from_an_empty_text() {
    let mut model = new_empty_model();
    model._set("A1", "q");
    model._set("A2", "7");
    model._set("A3", "=\"\"");
    model._set("A4", "TRUE");
    model._set("B1", "=COUNTIF(A1:A5,\"=\")");
    model._set("B2", "=COUNTIF(A1:A5,\"\")");
    model._set("B3", "=COUNTIF(A1:A5,\"<>q\")");
    model._set("B4", "=COUNTIF(A1:A5,\"<>\")");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"1");
    assert_eq!(model._get_text("B2"), *"2");
    assert_eq!(model._get_text("B3"), *"4");
    assert_eq!(model._get_text("B4"), *"4");
}

#[test]
fn a_lookup_of_an_empty_cell_finds_a_zero_only() {
    let mut model = new_empty_model();
    model._set("A1", "=\"\"");
    model._set("B1", "text");
    model._set("B2", "blank");
    model._set("C1", "=VLOOKUP(Z1,A1:B3,2,FALSE)");
    model._set("C2", "=VLOOKUP(0,A1:B3,2,FALSE)");
    model._set("C3", "=HLOOKUP(Z1,A2:B3,1,FALSE)");
    model._set("A5", "0");
    model._set("B5", "zero");
    model._set("C4", "=VLOOKUP(Z1,A1:B5,2,FALSE)");
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"#N/A");
    assert_eq!(model._get_text("C2"), *"#N/A");
    assert_eq!(model._get_text("C3"), *"#N/A");
    assert_eq!(model._get_text("C4"), *"zero");
}

#[test]
fn sum_counts_a_text_or_logical_value_written_in_it() {
    let mut model = new_empty_model();
    model._set("A1", "'3");
    model._set("A2", "TRUE");
    model._set("B1", "=SUM(\"3\",5)");
    model._set("B2", "=SUM(TRUE,A1>5,5)");
    model._set("B3", "=SUM(\"\",5)");
    model._set("B4", "=SUM(A1,A2,5)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"8");
    assert_eq!(model._get_text("B2"), *"7");
    assert_eq!(model._get_text("B3"), *"#VALUE!");
    assert_eq!(model._get_text("B4"), *"5");
}

#[test]
fn a_text_a_function_gives_counts_in_sum_product_min_and_max() {
    let mut model = new_empty_model();
    model._set("A1", "'3");
    model._set("A2", "TRUE");
    for (cell, formula, expected) in [
        ("B1", "=SUM(LEFT(\"3x\",1),5)", "8"),
        ("B2", "=SUM(ISTEXT(A1),5)", "6"),
        ("B3", "=SUM(LEFT(\"x\",1),5)", "#VALUE!"),
        ("B4", "=MAX(\"7\",5)", "7"),
        ("B5", "=MAX(TRUE,-5)", "1"),
        ("B6", "=MIN(LEFT(\"3x\",1),5)", "3"),
        ("B7", "=PRODUCT(\"3\",LEFT(\"4x\",1),TRUE)", "12"),
        ("B8", "=MAX(\"\",5)", "#VALUE!"),
        // a cell's, straight or through a function that gives a reference
        ("C1", "=MAX(A1,A2,-5)", "-5"),
        ("C2", "=PRODUCT(A1,5)", "5"),
        ("C3", "=SUM(IF(TRUE,A1),INDEX(A1:A2,1),5)", "5"),
        ("C4", "=MIN(A1:A2,5)", "5"),
    ] {
        model._set(cell, formula);
        model.evaluate();
        assert_eq!(model._get_text(cell), *expected, "{formula}");
    }
}

#[test]
fn index_zero_and_match_over_an_array_find_the_first_month() {
    let mut model = new_empty_model();
    model.add_sheet("Forecast").unwrap();
    for (row, (month, profit)) in [("Jan", "-5"), ("Feb", "0"), ("Mar", "7"), ("Apr", "9")]
        .iter()
        .enumerate()
    {
        model._set(&format!("Forecast!A{}", row + 2), month);
        model._set(&format!("Forecast!F{}", row + 2), profit);
    }
    model._set(
        "A1",
        "=IFERROR(INDEX(Forecast!A2:A5,MATCH(TRUE,INDEX(Forecast!F2:F5>0,0),0)),\"not reached\")",
    );
    model._set(
        "A2",
        "=IFERROR(INDEX(Forecast!A2:A5,MATCH(TRUE,INDEX(Forecast!F2:F5>100,0),0)),\"not reached\")",
    );
    model._set("A3", "=INDEX(Forecast!F2:F5>0,4)");
    model._set("A4", "=SUM(INDEX(Forecast!F2:F5,0))");
    model._set("A5", "=INDEX(Forecast!F2:F5>0,5)");
    model._set("A6", "=MATCH(1,INDEX(Forecast!F2:F5>0,0),1)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"Mar");
    assert_eq!(model._get_text("A2"), *"not reached");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), *"11");
    assert_eq!(model._get_text("A5"), *"#REF!");
    assert_eq!(model._get_text("A6"), *NOT_COMPUTED);
}

pub(super) fn excel_number(m: &crate::model::Model, address: &str, expected: f64) {
    let value = m
        .get_cell_value_by_ref(&format!("Sheet1!{address}"))
        .unwrap();
    let crate::cell::CellValue::Number(n) = value else {
        panic!("{address}: {value:?}")
    };
    assert!(
        (n - expected).abs() <= expected.abs() * 1.5e-14,
        "{address}: {n} vs {expected}"
    );
}

#[test]
fn excel_workday() {
    let mut m = new_empty_model();
    for (i, n) in [42422, 42423, 42437, 42499].iter().enumerate() {
        m._set(&format!("D{}", i + 2), &n.to_string());
    }
    m._set("B2", "=WORKDAY(42429,6,D2:D5)");
    evaluate_import(&mut m);
    excel_number(&m, "B2", 42438.);
}

#[test]
fn excel_weekend() {
    let mut m = new_empty_model();
    for (i, n) in [41714, 41733, 41718, 41640].iter().enumerate() {
        m._set(&format!("G{}", i + 44), &n.to_string());
    }
    m._set("B77", "=WORKDAY.INTL(41709,24,,G44:G47)");
    evaluate_import(&mut m);
    excel_number(&m, "B77", 41745.);
}

#[test]
fn excel_networkdays() {
    let mut m = new_empty_model();
    m._set("D4", "42437");
    m._set("B2", "=NETWORKDAYS(42430,42438,D2:D5)");
    m._set("B3", "=NETWORKDAYS.INTL(42430,42438,,D2:D5)");
    evaluate_import(&mut m);
    excel_number(&m, "B2", 6.);
    excel_number(&m, "B3", 6.);
}

#[test]
fn excel_lookup() {
    let mut m = new_empty_model();
    m._set("A4", "text");
    m._set("B3", "=LOOKUP(A3,A:A,B:B)");
    m._set("C3", "=LOOKUP(1,A:B)");
    evaluate_import(&mut m);
    assert_eq!(m._get_text("B3"), "#N/A");
    assert_eq!(m._get_text("C3"), "#N/A");
    m._set("A2", "0");
    m._set("B2", "99");
    evaluate_import(&mut m);
    excel_number(&m, "B3", 99.);
    excel_number(&m, "C3", 99.);
}

#[test]
fn excel_lookup_halves_unsorted_keys() {
    let mut m = new_empty_model();
    for (i, n) in ["1", "9", "3", "", "#DIV/0!", "12"].iter().enumerate() {
        m._set(&format!("A{}", i + 1), n);
        m._set(&format!("B{}", i + 1), &(i + 1).to_string());
    }
    m._set("C1", "=LOOKUP(5,A1:A3,B1:B3)");
    m._set("C2", "=LOOKUP(99,A1:A20,B1:B20)");
    m._set("C3", "=LOOKUP(2,1/(A1:A3>2),B1:B3)");
    evaluate_import(&mut m);
    excel_number(&m, "C1", 1.);
    excel_number(&m, "C2", 6.);
    assert_eq!(m._get_text("C3"), NOT_COMPUTED);
}

#[test]
fn excel_relative_names() {
    let mut m = new_empty_model();
    for (name, r) in [
        ("HOURS_PER_DAY", "$B1"),
        ("COLUMN_DATA_VALUES", "A$4:A$8"),
        ("WRAPPED", "XFD1048576"),
    ] {
        m.new_defined_name(name, None, &format!("Sheet1!{r}"))
            .unwrap();
    }
    m._set("B1", "7.5");
    m._set("B5", "8");
    m._set("C5", "=HOURS_PER_DAY*B1");
    m._set("C10", "=SUM(COLUMN_DATA_VALUES)");
    m._set("D6", "=WRAPPED");
    evaluate_import(&mut m);
    for a in ["C5", "C10", "D6"] {
        excel_number(&m, a, 60.);
    }
}

#[test]
fn excel_three_sheets() {
    let mut m = new_empty_model();
    m.new_sheet();
    m.new_sheet();
    for i in 1..=3 {
        m._set(&format!("Sheet{i}!A1"), "25");
    }
    m._set("B8", "=IFERROR(B6,0)");
    m._set("B9", "=SUM(Sheet1!A1:Sheet1!A2)");
    m._set("B6", "=COUNT(Sheet1:Sheet3!A$1)");
    m._set("B7", "=IFERROR(SUM('Sheet1:Sheet3'!A1:A2),0)");
    evaluate_import(&mut m);
    assert_eq!(m._get_text("B6"), NOT_COMPUTED);
    assert_eq!(m._get_text("B7"), NOT_COMPUTED);
    assert_eq!(m._get_text("B8"), NOT_COMPUTED);
    excel_number(&m, "B9", 25.);
}

#[test]
fn excel_normal() {
    let mut m = new_empty_model();
    m._set("B50", "=NORM.S.DIST(4/3,1)");
    evaluate_import(&mut m);
    excel_number(&m, "B50", 0.90878878027413212);
}

#[test]
fn excel_chisq() {
    let mut m = new_empty_model();
    for (col, nums) in [
        ("F", [2., 1.5, 2., 2. / 15., 4. / 3., 2., 2., 4., 2.]),
        ("G", [44., 4. / 3., 5., 1., 2., 6., 6.6, 8., 1.]),
    ] {
        for (i, n) in nums.iter().enumerate() {
            m._set(&format!("{col}{}", i + 2), &n.to_string());
        }
    }
    m._set("B15", "=CHISQ.TEST(F2:F10,G2:G10)");
    evaluate_import(&mut m);
    excel_number(&m, "B15", 1.8744045912597986e-8);
}

#[test]
fn excel_legacy() {
    let mut m = new_empty_model();
    for i in 1..=10 {
        m._set(&format!("B{}", i + 29), &i.to_string());
    }
    m._set("E34", "=STDEV(B30:B39)");
    m._set("E35", "=VAR(B30:B39)");
    m._set("B30", "11");
    evaluate_import(&mut m);
    let ctx = crate::expressions::types::CellReferenceRC {
        sheet: "Sheet1".into(),
        row: 34,
        column: 5,
    };
    assert_eq!(
        crate::expressions::parser::stringify::to_excel_string(&m.parsed_formulas[0][0], &ctx),
        "STDEV(B30:B39)"
    );
    excel_number(&m, "E34", 3.0276503540974917);
    excel_number(&m, "E35", 9.166666666666666);
}

pub(super) fn evaluate_import(m: &mut crate::model::Model) {
    use crate::expressions::parser::{
        static_analysis::add_implicit_intersection, stringify::to_rc_format,
    };
    for (node, rc) in m.parsed_formulas[0]
        .iter_mut()
        .zip(&mut m.workbook.worksheets[0].shared_formulas)
    {
        add_implicit_intersection(node, true);
        *rc = to_rc_format(node);
    }
    m.parse_formulas();
    m.evaluate();
}

#[test]
fn excel_spellings() {
    let mut m = new_empty_model();
    for (i, n) in [1, 2, 2, 4].iter().enumerate() {
        m._set(&format!("A{}", i + 1), &n.to_string());
    }
    m._set("D1", "=TDIST(-1,5,1)");
    let cases = [
        ("STDEVP(A1:A4)", "STDEV.P(A1:A4)"),
        ("VARP(A1:A4)", "VAR.P(A1:A4)"),
        ("PERCENTILE(A1:A4,0.75)", "2.5"),
        ("QUARTILE(A1:A4,1)", "1.75"),
        ("RANK(2,A1:A4)", "2"),
        ("MODE(A1:A4)", "2"),
        ("PERCENTRANK(A1:A4,2)", "0.333"),
        ("NORMDIST(1,0,1,1)", "NORM.DIST(1,0,1,1)"),
        ("NORMINV(0.8,0,1)", "NORM.INV(0.8,0,1)"),
        ("NORMSDIST(1)", "NORM.S.DIST(1,1)"),
        ("NORMSINV(0.8)", "NORM.S.INV(0.8)"),
        ("CHIDIST(3,2)", "CHISQ.DIST.RT(3,2)"),
        ("CHIINV(0.2,2)", "CHISQ.INV.RT(0.2,2)"),
        ("CHITEST(A1:A3,A2:A4)", "CHISQ.TEST(A1:A3,A2:A4)"),
        ("FDIST(2,3,4)", "F.DIST.RT(2,3,4)"),
        ("FINV(0.2,3,4)", "F.INV.RT(0.2,3,4)"),
        ("FTEST(A1:A3,A2:A4)", "F.TEST(A1:A3,A2:A4)"),
        ("TDIST(1,5,1)", "T.DIST.RT(1,5)"),
        ("TDIST(1,5,2)", "T.DIST.2T(1,5)"),
        ("TINV(0.2,5)", "T.INV.2T(0.2,5)"),
        ("TTEST(A1:A3,A2:A4,2,2)", "T.TEST(A1:A3,A2:A4,2,2)"),
        ("BETADIST(2,2,3,1,4)", "BETA.DIST(2,2,3,TRUE,1,4)"),
        ("BETAINV(0.2,2,3)", "BETA.INV(0.2,2,3)"),
        ("BINOMDIST(2,4,0.5,1)", "BINOM.DIST(2,4,0.5,1)"),
        ("CRITBINOM(4,0.5,0.6)", "BINOM.INV(4,0.5,0.6)"),
        ("EXPONDIST(1,2,1)", "EXPON.DIST(1,2,1)"),
        ("GAMMADIST(1,2,3,1)", "GAMMA.DIST(1,2,3,1)"),
        ("GAMMAINV(0.2,2,3)", "GAMMA.INV(0.2,2,3)"),
        ("HYPGEOMDIST(2,4,5,10)", "HYPGEOM.DIST(2,4,5,10,FALSE)"),
        ("LOGNORMDIST(2,0,1)", "LOGNORM.DIST(2,0,1,TRUE)"),
        ("LOGINV(0.2,0,1)", "LOGNORM.INV(0.2,0,1)"),
        ("NEGBINOMDIST(2,4,0.5)", "NEGBINOM.DIST(2,4,0.5,FALSE)"),
        ("POISSON(1,2,1)", "POISSON.DIST(1,2,1)"),
        ("WEIBULL(1,2,3,1)", "WEIBULL.DIST(1,2,3,1)"),
        ("ZTEST(A1:A4,2)", "Z.TEST(A1:A4,2)"),
        ("COVAR(A1:A3,A2:A4)", "COVARIANCE.P(A1:A3,A2:A4)"),
        ("CONFIDENCE(0.1,2,5)", "CONFIDENCE.NORM(0.1,2,5)"),
        ("FLOOR(5,2)", "4"),
        ("CEILING(5,2)", "6"),
    ];
    for (i, (old, new)) in cases.iter().enumerate() {
        m._set(&format!("B{}", i + 1), &format!("={old}"));
        m._set(&format!("C{}", i + 1), &format!("={new}"));
    }
    evaluate_import(&mut m);
    assert_eq!(m._get_text("D1"), "#NUM!");
    for (i, (old, _)) in cases.iter().enumerate() {
        let actual = m.get_cell_value_by_index(0, i as i32 + 1, 2).unwrap();
        assert!(
            matches!(actual, crate::cell::CellValue::Number(_)),
            "{old}: {actual:?}"
        );
        assert_eq!(
            actual,
            m.get_cell_value_by_index(0, i as i32 + 1, 3).unwrap(),
            "{old}"
        );
    }
}

fn check_excel_results(cases: &[(&str, &str)]) {
    let mut m = new_empty_model();
    for (cell, n) in ["A1", "B1", "C1", "A2", "B2", "C2"].iter().zip(1..=6) {
        m._set(cell, &n.to_string());
    }
    for (i, (formula, _)) in cases.iter().enumerate() {
        m._set(&format!("Z{}", i + 1), formula);
    }
    evaluate_import(&mut m);
    let actual: Vec<_> = (1..=cases.len())
        .map(|i| m._get_text(&format!("Z{i}")))
        .collect();
    assert_eq!(actual, cases.iter().map(|c| c.1).collect::<Vec<_>>());
}

#[test]
fn single_criteria_extend_from_first_cell() {
    check_excel_results(&[
        ("=SUMIF(A1:C1,\">0\",A2:A2)", "15"),
        ("=AVERAGEIF(A1:C1,\">0\",A2:A2)", "5"),
        ("=SUMIF(A:A,\">0\",B2:B3)", "5"),
    ]);
}

#[test]
fn multiple_criteria_require_equal_shapes() {
    check_excel_results(&[
        ("=SUMIFS(A1:B1,A1:C1,\">0\")", "#VALUE!"),
        ("=AVERAGEIFS(A1:B1,A1:C1,\">0\")", "#VALUE!"),
        ("=MAXIFS(A1:B1,A1:C1,\">0\")", "#VALUE!"),
        ("=MINIFS(A1:B1,A1:C1,\">0\")", "#VALUE!"),
        ("=COUNTIFS(A1:B1,1,A1:A2,1)", "#VALUE!"),
        ("=SUMIFS(A:A,B:B,\">0\")", "5"),
        ("=COUNTIFS(A:A,\">0\",B:B,\">0\")", "2"),
    ]);
}

#[test]
fn round_decimal_halves_away_from_zero() {
    let table: std::collections::BTreeMap<String, &str> = serde_json::from_str(include_str!(
        "../../../../../sheets-core/tests/fixed-dollar.json"
    )).unwrap();
    check_excel_results(&table.iter().map(|(f, v)| (f.as_str(), *v)).collect::<Vec<_>>());
    let mut m = new_empty_model();
    m._set("A1", "=ROUND(1E300,20)");
    m._set("A2", "=ROUND(1.005E-300,302)");
    m._set("A3", "=ROUND(1E-300,310)");
    evaluate_import(&mut m);
    excel_number(&m, "A1", 1e300);
    excel_number(&m, "A2", 1.01e-300);
    excel_number(&m, "A3", 1e-300);
    check_excel_results(&[
        ("=ROUND(1.005,2)", "1.01"),
        ("=ROUND(-1.005,2)", "-1.01"),
        ("=ROUND(2.675,2)", "2.68"),
        ("=ROUND(1.45,1)", "1.5"),
        ("=ROUND(0.285,2)", "0.29"),
        ("=ROUND(1.00499999999999,2)", "1"),
        ("=ROUND(125,-1)", "130"),
        ("=ROUND(939.01382419233744,12)=939.013824192337", "TRUE"),
        ("=ROUNDUP(0.07,2)", "0.07"),
        ("=ROUNDDOWN(0.29,2)", "0.29"),
        ("=TRUNC(0.29,2)", "0.29"),
        ("=MROUND(10,4)", "12"),
        ("=TRUNC(2^53)=2^53", "TRUE"),
        ("=INT(-1.2)", "-2"),
        ("=CEILING(0.07,0.01)", "0.07"),
        ("=FLOOR(0.29,0.01)", "0.29"),
    ]);
}

#[test]
fn trim_collapses_ascii_spaces_only() {
    check_excel_results(&[("=TRIM(\"  Ann  Lee  \")", "Ann Lee ")]);
}

#[test]
fn sum_union_keeps_cached_value() {
    check_excel_results(&[
        ("=SUM((A1:A2,C1:C2))", NOT_COMPUTED),
        ("=IFERROR(AVERAGE((A1,B1)),0)", NOT_COMPUTED),
        ("=IFERROR(Z1,0)", NOT_COMPUTED),
    ]);
}

#[test]
fn windows_characters_and_unicode() {
    check_excel_results(&[
        ("=CHAR(13)&CHAR(10)", "\r\n"),
        ("=CHAR(128)", "€"),
        ("=CODE(\"€\")", "128"),
        ("=CHAR(0)", "#VALUE!"),
        ("=CHAR(256)", "#VALUE!"),
        ("=CHAR(255)", "ÿ"),
        ("=UNICHAR(128512)", "😀"),
        ("=UNICODE(\"😀\")", "128512"),
    ]);
}

#[test]
fn month_offsets_reject_text_before_date_bounds() {
    check_excel_results(&[
        ("=EDATE(D1,\"abc\")", "#VALUE!"),
        ("=EOMONTH(D1,\"abc\")", "#VALUE!"),
    ]);
}

#[test]
fn sum_propagates_deleted_endpoints() {
    check_excel_results(&[("=SUM(#REF!:#REF!)", "#REF!"), ("=SUM(#REF!)", "#REF!")]);
}

#[test]
fn logical_text_arguments() {
    check_excel_results(&[
        (r#"=AND(TRUE,"bad")"#, "#VALUE!"),
        (r#"=OR(TRUE,"bad")"#, "#VALUE!"),
        (r#"=XOR(FALSE,"bad")"#, "#VALUE!"),
        (r#"=AND(TRUE,"FALSE")"#, "FALSE"),
    ]);
    let mut m = new_empty_model();
    m._set("A1", "bad");
    m._set("A2", "=AND(TRUE,A1)");
    evaluate_import(&mut m);
    assert_eq!(m._get_text("A2"), "TRUE");
}

#[test]
fn numeric_text_arguments() {
    check_excel_results(&[
        (r#"=DEVSQ(1,"3")"#, "2"),
        (r#"=AVEDEV(1,"3")"#, "1"),
        (r#"=VAR.P(1,"3")"#, "1"),
        (r#"=VAR.S(1,"3")"#, "2"),
        (r#"=STDEV.P(1,"3")"#, "1"),
        (r#"=STDEV.S(1,2,"3")"#, "1"),
        (r#"=VARA(1,"3")"#, "2"),
        (r#"=VARPA(1,"3")"#, "1"),
        (r#"=STDEVA(1,2,"3")"#, "1"),
        (r#"=STDEVPA(1,"3")"#, "1"),
    ]);
}

#[test]
fn signed_offset_dimensions() {
    check_excel_results(&[
        ("=SUM(OFFSET(B2,0,0,-2))", "7"),
        ("=SUM(OFFSET(B2,0,0,-2,-2))", "12"),
        ("=SUM(OFFSET(B2,0,0,-1,-1))", "5"),
        ("=SUM(OFFSET(B2,0,0,0))", "#REF!"),
        ("=SUM(OFFSET(B2,0,0,1,0))", "#REF!"),
        ("=SUM(OFFSET(A1,0,0,-2))", "#REF!"),
    ]);
}

#[test]
fn array_criteria_are_held() {
    check_excel_results(&[
        (r#"=SUM(COUNTIFS(A1:C1,{"1","2"}))"#, NOT_COMPUTED),
        ("=SUM(SUMIFS(A1:C1,A1:C1,{2,3}))", NOT_COMPUTED),
        ("=SUM(AVERAGEIF(A1:C1,{2,3}))", NOT_COMPUTED),
    ]);
}

#[test]
fn operator_round_trip() {
    use crate::expressions::{
        parser::{stringify::to_excel_string, Node},
        types::CellReferenceRC,
    };
    let mut m = new_empty_model();
    let cell = CellReferenceRC {
        sheet: "Sheet1".into(),
        row: 1,
        column: 1,
    };
    for formula in [
        r#""its "&(1=1)&" blue""#,
        "(1=1)&2",
        "(1=2)+3",
        "1+(2&3)",
        "(1&2)*3",
        "1=(2=3)",
        "1+(2-3)",
        "1&(2&3)",
        "-2^2",
        "-(2^2)",
        "(-2)%",
        "--A1",
        "--(A1:A3>0)",
        "A1*-B1",
        "A1*10%",
        "(2^3)%",
        "2^3%",
        "2^(3^2)",
        "-A1:A2",
        "A1:INDEX(B1:B3,2)",
        "(A1+B1):C1",
        "A1:(B1+C1)",
    ] {
        let node = m.parser.parse(formula, &cell);
        assert!(!matches!(node, Node::ParseErrorKind { .. }), "{formula}");
        let text = to_excel_string(&node, &cell);
        assert_eq!(node, m.parser.parse(&text, &cell), "{formula} -> {text}");
    }
}

#[test]
fn moving_a_comparison() {
    use crate::expressions::types::Area;
    let mut m = new_empty_model();
    let area = Area {
        sheet: 0,
        row: 1,
        column: 1,
        width: 2,
        height: 1,
    };
    let moved = m
        .move_cell_value_to_area(
            r#"="its "&(B1=1)"#,
            &m._parse_reference("A1"),
            &m._parse_reference("A2"),
            &area,
        )
        .unwrap();
    assert_eq!(moved, r#"="its "&(B2=1)"#);
}
