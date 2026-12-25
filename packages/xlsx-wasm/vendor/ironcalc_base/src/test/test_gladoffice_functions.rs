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
