// SPDX-License-Identifier: Apache-2.0
// The functions GladOffice adds to IronCalc (docs/spec/editors/spreadsheet.md, Formula
// functions the headless engine adds).
#![allow(clippy::unwrap_used)]

use crate::test::util::new_empty_model;

#[test]
fn let_binds_names_typed_and_from_files() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(x,2,x*3)");
    model._set("A2", "=_xlfn.LET(_xlpm.rate,0.5,_xlpm.base,B1,_xlpm.base*_xlpm.rate)");
    model._set("B1", "10");
    model._set("A3", "=LET(rng,B1:B3,SUM(rng))");
    model._set("B2", "5");
    model._set("A4", "=LET(x,1,LET(x,2,x)+x)");
    model._set("A5", "=x");
    model._set("A6", "=LET(x,2)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"6");
    assert_eq!(model._get_text("A2"), *"5");
    assert_eq!(model._get_text("A3"), *"15");
    assert_eq!(model._get_text("A4"), *"3");
    assert_eq!(model._get_text("A5"), *"#NAME?");
    assert_eq!(model._get_text("A6"), *"#ERROR!");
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
fn hyperlink_shows_the_friendly_name_or_the_link() {
    let mut model = new_empty_model();
    model._set("A1", "=HYPERLINK(\"https://example.com\",\"Example\")");
    model._set("A2", "=HYPERLINK(\"https://example.com\")");
    model._set("A3", "=HYPERLINK(\"https://example.com\",B1)");
    model._set("B1", "42");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"Example");
    assert_eq!(model._get_text("A2"), *"https://example.com");
    assert_eq!(model._get_text("A3"), *"42");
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
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"11");
    assert_eq!(model._get_text("C2"), *"21");
    assert_eq!(model._get_text("C3"), *"1");
    assert_eq!(model._get_text("C4"), *"#DIV/0!");
}

#[test]
fn regextest_matches_with_optional_case() {
    let mut model = new_empty_model();
    model._set("A1", "=REGEXTEST(\"abc\",\"b\")");
    model._set("A2", "=REGEXTEST(\"abc\",\"^B\")");
    model._set("A3", "=REGEXTEST(\"Bcd\",\"^b\",1)");
    model._set("A4", "=REGEXTEST(\"abc\",\"(\")");
    model._set("A5", "=_xlfn.REGEXTEST(\"a1\",\"[0-9]\")");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"FALSE");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), *"#VALUE!");
    assert_eq!(model._get_text("A5"), *"TRUE");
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
    assert_eq!(model._get_text("D7"), *"#NAME?");
}

#[test]
fn xirr_and_irr_take_array_constants() {
    let mut model = new_empty_model();
    model._set("A1", "=ROUND(XIRR({-100,110},{45658,46023}),6)");
    model._set("A2", "=ROUND(IRR({-100,110}),6)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"0.1");
    assert_eq!(model._get_text("A2"), *"0.1");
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
