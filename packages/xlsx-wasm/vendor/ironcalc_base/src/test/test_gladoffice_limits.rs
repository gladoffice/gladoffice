// SPDX-License-Identifier: Apache-2.0
// Limits and edge cases of the functions GladOffice adds to IronCalc
// (docs/spec/editors/spreadsheet.md, Formula functions the headless engine adds): where the
// engine is not sure it matches Excel, or the work would be too large, the cell is "not
// computed" (#NAME?), which keeps the value the file stores.
#![allow(clippy::unwrap_used)]

use std::time::{Duration, Instant};

use crate::test::util::new_empty_model;

const NOT_COMPUTED: &str = "#NAME?";

#[test]
fn a_broadcast_too_big_is_refused_before_it_is_built() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("C1", "=SUMPRODUCT(--(A1:A100000=B1:AX1))");
    model._set("C2", "=SUMPRODUCT(A1:A400*B1:XFD1)");
    model._set("C3", "=SUMPRODUCT(A1:A3*B1:C1)");
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(2),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("C1"), NOT_COMPUTED);
    assert_eq!(model._get_text("C2"), NOT_COMPUTED);
    // Excel stretches a column against a row; the engine does not, so it does not guess
    assert_eq!(model._get_text("C3"), NOT_COMPUTED);
}

#[test]
fn let_counts_its_written_out_size_while_it_writes_it_out() {
    let mut model = new_empty_model();
    // each name doubles the one before; the calculation itself is tiny
    // (`n_1`, not `n1`, which is a cell)
    let mut formula = "=LET(n_0,1".to_string();
    for i in 1..=18 {
        formula += &format!(",n_{i},n_{}+n_{}", i - 1, i - 1);
    }
    formula += ",1)";
    model._set("A1", &formula);
    // nested LETs whose values are read twice at every level
    let mut nested = "A9".to_string();
    for i in 0..20 {
        nested = format!("LET(v_{i},{nested},v_{i}+v_{i})");
    }
    model._set("A2", &format!("={nested}"));
    // (`c` and `r` are no names: R1C1 reserves them)
    model._set("A3", "=LET(p,LET(q,LET(s,A9,s+s),q+q),p+p)");
    model._set("A9", "1");
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(2),
        "{:?}",
        start.elapsed()
    );
    // a value that is computed is written out as one name, read once: neither doubling
    // names nor nested LETs grow what is written out
    assert_eq!(model._get_text("A1"), *"1");
    assert_eq!(model._get_text("A2"), *"1048576");
    assert_eq!(model._get_text("A3"), *"8");
}

#[test]
fn a_nested_let_does_not_capture_a_name_from_outside() {
    let mut model = new_empty_model();
    model
        .new_defined_name("VAT_Rate", None, "Sheet1!$B$1")
        .unwrap();
    model._set("B1", "0.2");
    model._set("A1", "=LET(x,VAT_Rate,LET(VAT_Rate,2,x))");
    model._set("A2", "=LET(x,VAT_Rate,LET(VAT_Rate,2,x+VAT_Rate))");
    model._set("A3", "=LET(x,1,LET(y,x+1,LET(x,10,x+y)))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"0.2");
    assert_eq!(model._get_text("A2"), *"2.2");
    assert_eq!(model._get_text("A3"), *"12");
}

#[test]
fn xnpv_without_dates_is_an_error_not_a_crash() {
    let mut model = new_empty_model();
    model._set("A1", "=XNPV(0.1,{-100,110})");
    model._set("A2", "=XNPV(0.1,{-100,110},{45658,46023})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#ERROR!");
    assert_ne!(model._get_text("A2"), *"#ERROR!");
}

#[test]
fn not_computed_reaches_readers_on_a_sheet_with_an_accented_name() {
    let mut model = new_empty_model();
    model.add_sheet("Café").unwrap();
    let sheet = 1;
    model
        .set_user_input(sheet, 1, 1, "=REGEXTEST(\"abc\",\"(?=a)a\")".to_string())
        .unwrap();
    model
        .set_user_input(sheet, 1, 2, "=IFERROR(A1,0)".to_string())
        .unwrap();
    model.evaluate();
    assert_eq!(model._get_text_at(sheet, 1, 1), NOT_COMPUTED);
    assert_eq!(model._get_text_at(sheet, 1, 2), NOT_COMPUTED);
    assert!(model.parse_reference("Café!B2").is_some());
}

#[test]
fn forecast_compares_list_sizes_before_cutting_whole_columns() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("A2", "2");
    model._set("B1", "1");
    model._set("B2", "2");
    // only rows 1 and 2 are used: cut to the used rows, A:A would look like two cells
    model._set("C1", "=FORECAST(3,A:A,B1:B2)");
    model._set("D1", "=FORECAST(3,A:A,B:B)");
    model._set("E1", "=FORECAST(3,A1:A2,B1:B2)");
    model._set("F1", "=FORECAST(3,B1:B2,A:A)");
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"#N/A");
    assert_eq!(model._get_text("D1"), *"3");
    assert_eq!(model._get_text("E1"), *"3");
    assert_eq!(model._get_text("F1"), *"#N/A");
}

#[test]
fn an_unimplemented_array_operation_in_sumproduct_is_not_computed() {
    let mut model = new_empty_model();
    model._set("A2", "1");
    model._set("A3", "2");
    model._set("B1", "=IFERROR(SUMPRODUCT(--((A2:A3&\"\")=\"2\")),99)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), NOT_COMPUTED);
}

#[test]
fn regextest_reads_v_as_any_vertical_space_and_refuses_dollar_before_a_final_line_feed() {
    let mut model = new_empty_model();
    model._set("A1", "a\nb");
    model._set("A2", "ab\n");
    model._set("B1", "=REGEXTEST(A1,\"a\\vb\")");
    model._set("B2", "=REGEXTEST(A1,\"^a[\\v]b$\")");
    model._set("B3", "=REGEXTEST(\"a b\",\"a\\vb\")");
    // PCRE2's `$` also matches before a final line feed; the engines do not, so they refuse
    model._set("B4", "=REGEXTEST(A2,\"b$\")");
    model._set("B5", "=REGEXTEST(A2,\"[$]\")");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"TRUE");
    assert_eq!(model._get_text("B2"), *"TRUE");
    assert_eq!(model._get_text("B3"), *"FALSE");
    assert_eq!(model._get_text("B4"), NOT_COMPUTED);
    assert_eq!(model._get_text("B5"), *"FALSE");
}

#[test]
fn mirr_at_minus_100_percent_is_div0_as_in_the_editor() {
    let mut model = new_empty_model();
    model._set("A1", "=MIRR({-100,110},0,-1)");
    model._set("A2", "=MIRR({-100,110},-1,0)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#DIV/0!");
    assert_eq!(model._get_text("A2"), *"#DIV/0!");
}

#[test]
fn hyperlink_keeps_the_type_of_its_friendly_name() {
    let mut model = new_empty_model();
    model._set("A1", "=ISNUMBER(HYPERLINK(\"https://example.com\",42))");
    model._set("A2", "=HYPERLINK(\"https://example.com\",42)+1");
    model._set("A3", "=ISLOGICAL(HYPERLINK(\"https://example.com\",TRUE))");
    model._set("A4", "=ISTEXT(HYPERLINK(\"https://example.com\",\"x\"))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"43");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), *"TRUE");
}

#[test]
fn a_comparison_under_a_minus_sign_is_written_back_in_brackets() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("A2", "0");
    model._set("A3", "2");
    model._set("B1", "=SUMPRODUCT(--(A1:A3>0))");
    model._set("B2", "=-(A1>0)");
    model._set("B3", "=-(\"a\"&\"b\")");
    model._set("B4", "=(A1+1)%");
    model.evaluate();
    let written = model._get_formula("B1");
    assert!(written.contains("(A1:A3>0)"), "{written}");
    assert_eq!(model._get_formula("B2"), *"=-(A1>0)");
    assert_eq!(model._get_formula("B3"), *"=-(\"a\"&\"b\")");
    assert_eq!(model._get_formula("B4"), *"=(A1+1)%");
    model._set("C1", &written);
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"2");
}

#[test]
fn a_blank_cell_equals_false() {
    let mut model = new_empty_model();
    model._set("A1", "=A9=FALSE");
    model._set("A2", "=A9=TRUE");
    model._set("A3", "=FALSE=A9");
    model._set("A4", "=A9<>FALSE");
    model._set("A5", "=SUMPRODUCT(--(A9:A10=FALSE))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"FALSE");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), *"FALSE");
    assert_eq!(model._get_text("A5"), *"2");
}

#[test]
fn arithmetic_over_a_range_too_big_is_not_computed_before_it_is_built() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("A2", "2");
    model._set("A3", "3");
    model._set("L1", "=SUM(A1:J200000*1)");
    model._set("L3", "=SUM(A1:XFD1048576*1)");
    // up to one whole column the engine keeps upstream IronCalc's answer
    model._set("L2", "=SUM(A1:A3*2)");
    model._set("L4", "=SUM(A:A*2)");
    let start = Instant::now();
    model.evaluate();
    // (a debug build beside other tests; building A1:XFD1048576 would take hours or fail)
    assert!(
        start.elapsed() < Duration::from_secs(10),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("L1"), NOT_COMPUTED);
    assert_eq!(model._get_text("L3"), NOT_COMPUTED);
    assert_eq!(model._get_text("L2"), *"12");
    assert_eq!(model._get_text("L4"), *"12");
}

#[test]
fn let_counts_every_element_of_an_array_constant_it_copies() {
    let mut model = new_empty_model();
    let array = format!("{{{}}}", vec!["1"; 5000].join(","));
    model._set("A1", &format!("=LET(a_0,{array},SUM(a_0))"));
    // each name copies the whole array once more
    let mut chain = format!("=LET(a_0,{array}");
    for i in 1..10 {
        chain += &format!(",a_{i},a_{}", i - 1);
    }
    chain += ",SUM(a_9))";
    model._set("A2", &chain);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"5000");
    assert_eq!(model._get_text("A2"), NOT_COMPUTED);
}

#[test]
fn sumproduct_counts_the_text_it_holds_before_it_holds_too_much() {
    let mut model = new_empty_model();
    let long = "x".repeat(32_767);
    for row in 1..=2000 {
        model._set(&format!("A{row}"), &long);
    }
    model._set("B1", "=SUMPRODUCT(A1:A2000)");
    model._set("B2", "=SUMPRODUCT(A1:A3)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), NOT_COMPUTED);
    assert_eq!(model._get_text("B2"), *"0");
}

#[test]
fn ranges_of_one_size_multiply_outside_sumproduct_up_to_a_whole_column() {
    let mut model = new_empty_model();
    model._set("A1", "2");
    model._set("B1", "3");
    model._set("C1", "=SUM(A1:A200001*B1:B200001)");
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"6");
}

#[test]
fn a_legacy_intersection_reads_another_sheet() {
    let mut model = new_empty_model();
    model.add_sheet("Inputs").unwrap();
    model._set("Inputs!A2", "7");
    model._set("D2", "=-Inputs!A1:A3");
    model.evaluate();
    assert_eq!(model._get_text("D2"), *"-7");
}

#[test]
fn a_product_under_a_minus_sign_is_written_back_in_brackets() {
    let mut model = new_empty_model();
    model._set("A1", "=(-(2*3))^2");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"36");
    let written = model._get_formula("A1");
    // Excel reads `-2*3^2` as -18: the sign binds tighter than `^`, which binds tighter than `*`
    assert_eq!(written, "=-(2*3)^2");
    model._set("A2", &written);
    model.evaluate();
    assert_eq!(model._get_text("A2"), *"36", "{written}");
}

#[test]
fn a_tiny_positive_number_compares_above_zero() {
    let mut model = new_empty_model();
    model._set("A1", "=SUMPRODUCT(--({1E-17,0}>0))");
    model._set("A2", "=1E-17>0");
    model._set("A3", "=0.1+0.2=0.3");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1");
    assert_eq!(model._get_text("A2"), *"TRUE");
    assert_eq!(model._get_text("A3"), *"TRUE");
}

#[test]
fn xnpv_at_a_zero_rate_sums_the_flows_as_the_editor_does() {
    let mut model = new_empty_model();
    model._set("A1", "=XNPV(0,{-100,110},{45658,46023})");
    model._set("A2", "=XNPV(-0.1,{-100,110},{45658,46023})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"10");
    assert_eq!(model._get_text("A2"), *"#NUM!");
}

#[test]
fn forecast_of_a_constant_line_near_the_largest_number() {
    let mut model = new_empty_model();
    model._set("A1", "=FORECAST(3,{1E308,1E308},{1,2})");
    // the x values' squares overflow; the line is still constant
    model._set("A2", "=FORECAST(0,{1E308,1E308},{-1E200,1E200})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1E+308");
    assert_eq!(model._get_text("A2"), *"1E+308");
}

#[test]
fn sumproduct_arithmetic_counts_the_text_it_holds_too() {
    let mut model = new_empty_model();
    let long = "x".repeat(32_767);
    for row in 1..=2000 {
        model._set(&format!("A{row}"), &long);
    }
    model._set("B1", "=SUMPRODUCT(A1:A2000*1)");
    model._set("B2", "=SUM(A1:A2000*1)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), NOT_COMPUTED);
    assert_eq!(model._get_text("B2"), NOT_COMPUTED);
}

#[test]
fn a_name_for_a_range_written_bottom_up_reads_top_down() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    model._set("A2", "2");
    model._set("A3", "3");
    model
        .new_defined_name("Upwards", None, "Sheet1!$A$3:$A$1")
        .unwrap();
    model._set("B1", "=SUMPRODUCT(Upwards)");
    model._set("B2", "=SUMPRODUCT(--(Upwards>1))");
    model._set("B3", "=SUM(Upwards)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"6");
    assert_eq!(model._get_text("B2"), *"2");
    assert_eq!(model._get_text("B3"), *"6");
}

#[test]
fn a_let_value_is_evaluated_once_however_often_it_is_read() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    // each name reads the one before twice: written out, 2^12 sums of a whole column
    let mut formula = "=LET(t_0,SUM(A:A)".to_string();
    for i in 1..=12 {
        formula += &format!(",t_{i},t_{}+t_{}", i - 1, i - 1);
    }
    formula += ",t_12)";
    model._set("B1", &formula);
    // a range bound to a name stays a range where it is read
    model._set("B2", "=LET(rg,A1:A3,SUMPRODUCT(--(rg>0)))");
    model._set("B3", "=LET(rg,OFFSET(A1,0,0,3,1),ROWS(rg)+SUM(rg))");
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("B1"), *"4096");
    assert_eq!(model._get_text("B2"), *"1");
    assert_eq!(model._get_text("B3"), *"4");
}

#[test]
fn regextest_takes_patterns_of_up_to_1000_characters_as_the_editor_does() {
    let mut model = new_empty_model();
    model._set("A1", &"a".repeat(1000));
    model._set("A2", &"a".repeat(1001));
    model._set("B1", "=REGEXTEST(A1,A1)");
    model._set("B2", "=REGEXTEST(A2,A2)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"TRUE");
    // refused: outside the subset, not computed here (#VALUE! in the editor)
    assert_eq!(model._get_text("B2"), NOT_COMPUTED);
}

#[test]
fn a_legacy_intersection_reads_a_row_on_another_sheet() {
    let mut model = new_empty_model();
    model.add_sheet("Inputs").unwrap();
    model._set("Inputs!B1", "7");
    model._set("B1", "=-Inputs!A1:C1");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"-7");
}

#[test]
fn an_overflow_compares_as_an_error_not_as_equal() {
    let mut model = new_empty_model();
    model._set("A1", "=(1E200*1E200)=0");
    model._set("A2", "=1E308=1E308");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#NUM!");
    assert_eq!(model._get_text("A2"), *"TRUE");
}

#[test]
fn sumproduct_over_doubling_let_names_reads_each_name_once() {
    let mut model = new_empty_model();
    model._set("A1", "1");
    let mut formula = "=LET(t_0,A1*1".to_string();
    for i in 1..=60 {
        formula += &format!(",t_{i},t_{}+t_{}", i - 1, i - 1);
    }
    formula += ",SUMPRODUCT(t_60))";
    model._set("B1", &formula);
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("B1"), *"1.15292E+18");
}

#[test]
fn no_text_grows_past_excels_32767_characters() {
    let mut model = new_empty_model();
    model._set("A1", r#"=LET(a_0,REPT("x",16384),a_1,a_0&a_0,LEN(a_1))"#);
    model._set("A2", r#"=LEN(REPT("x",16383)&REPT("x",16384))"#);
    model._set("A3", r#"=LEN(CONCAT(REPT("x",30000),REPT("x",30000)))"#);
    model._set("A4", r#"=REPT("xx",2E9)"#);
    let mut doubling = r#"=LET(s_0,REPT("x",32767)"#.to_string();
    for i in 1..=40 {
        doubling += &format!(",s_{i},s_{}&s_{}", i - 1, i - 1);
    }
    doubling += ",LEN(s_40))";
    model._set("A5", &doubling);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#VALUE!");
    assert_eq!(model._get_text("A2"), *"32767");
    assert_eq!(model._get_text("A3"), *"#VALUE!");
    assert_eq!(model._get_text("A4"), *"#VALUE!");
    assert_eq!(model._get_text("A5"), *"#VALUE!");
}

#[test]
fn forecast_far_along_a_line_fitted_from_tiny_steps() {
    let mut model = new_empty_model();
    model._set("A1", "=FORECAST(1E300,{0,1E-10},{0,1E-10})");
    // a known point of a steep line: the scaled slope alone would overflow
    model._set("A2", "=FORECAST(0,{0,1E300},{0,1E-10})");
    model._set("A3", "=FORECAST(4,{2,4,6},{1,2,3})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1E+300");
    assert_eq!(model._get_text("A2"), *"0");
    assert_eq!(model._get_text("A3"), *"8");
}

#[test]
fn every_text_builder_counts_utf16_units_before_it_builds() {
    let mut model = new_empty_model();
    model._set("A1", &"x".repeat(32_767));
    model._set("A2", &"y".repeat(32_767));
    model._set("A3", &"😀".repeat(9_000));
    // 32,767 × 32,767 characters if it were built
    model._set("B1", "=LEN(SUBSTITUTE(A1,\"x\",A2))");
    model._set("B2", "=LEN(REPT(\"界\",12000))");
    model._set("B3", "=LEN(A3&A3)");
    model._set("B4", "=LEN(CONCAT(A1,\"z\"))");
    model._set("B5", "=LEN(CONCATENATE(A1,\"z\"))");
    model._set("B6", "=LEN(TEXTJOIN(\",\",TRUE,A1,A2))");
    model._set("B7", "=LEN(SUBSTITUTE(\"abc\",\"b\",\"界界\"))");
    model._set("B8", "=LEN(CONCAT(A2:A3))");
    // the requested instance does not exist: the text is unchanged
    model._set("B9", "=LEN(SUBSTITUTE(A1,\"x\",\"zz\",32768))");
    model._set("B10", "=LEN(SUBSTITUTE(A1,\"x\",\"zz\",32767))");
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(5),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("B1"), *"#VALUE!");
    assert_eq!(model._get_text("B2"), *"12000");
    // 9,000 emoji are 18,000 UTF-16 units: twice that is past the limit
    assert_eq!(model._get_text("B3"), *"#VALUE!");
    assert_eq!(model._get_text("B4"), *"#VALUE!");
    assert_eq!(model._get_text("B5"), *"#VALUE!");
    assert_eq!(model._get_text("B6"), *"#VALUE!");
    assert_eq!(model._get_text("B7"), *"4");
    assert_eq!(model._get_text("B8"), *"#VALUE!");
    assert_eq!(model._get_text("B9"), *"32767");
    assert_eq!(model._get_text("B10"), *"#VALUE!");
}

#[test]
fn textjoin_cycles_through_a_list_of_delimiters() {
    let mut model = new_empty_model();
    model._set("A1", ",");
    model._set("B1", "/");
    model._set("C1", r#"=TEXTJOIN({",","/"},TRUE,"a","b","c")"#);
    model._set("C2", r#"=TEXTJOIN(A1:B1,TRUE,"a","b","c","d")"#);
    model._set("C3", r#"=TEXTJOIN("-",TRUE,"a","b")"#);
    model.evaluate();
    assert_eq!(model._get_text("C1"), *"a,b/c");
    assert_eq!(model._get_text("C2"), *"a,b/c,d");
    assert_eq!(model._get_text("C3"), *"a-b");
}

#[test]
fn isref_in_a_let_is_true_only_for_a_reference_this_call_resolved() {
    let mut model = new_empty_model();
    model._set("A1", r#"=LET(rg,INDIRECT("Missing!A1"),ISREF(rg))"#);
    model._set("A2", r#"=LET(rg,INDIRECT("B1"),ISREF(rg))"#);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"FALSE");
    assert_eq!(model._get_text("A2"), *"TRUE");
}

#[test]
fn substitute_counts_instances_without_overlap() {
    let mut model = new_empty_model();
    model._set("A1", r#"=SUBSTITUTE("aaa","aa","X",2)"#);
    model._set("A2", r#"=SUBSTITUTE("aaaa","aa","X",2)"#);
    model._set("A3", r#"=SUBSTITUTE("aaaa","aa","X")"#);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"aaa");
    assert_eq!(model._get_text("A2"), *"aaX");
    assert_eq!(model._get_text("A3"), *"XX");
}

#[test]
fn textjoin_skips_empty_texts_and_builds_in_place() {
    let mut model = new_empty_model();
    model._set("B1", r#"=TEXTJOIN({",","/"},TRUE,"a","","b")"#);
    model._set("B2", r#"=TEXTJOIN({",","/"},TRUE,"a","","b","c")"#);
    model._set("B3", r#"=TEXTJOIN("-",FALSE,"a","","b")"#);
    // blank cells joined with no delimiter: an empty text, never a list of empty texts
    model._set("B4", r#"=LEN(TEXTJOIN("",FALSE,C1:Z20000))"#);
    // 39,999 delimiters are past the limit
    model._set("B5", r#"=TEXTJOIN(",",FALSE,C1:C40000)"#);
    // a long delimiter that is never used costs nothing
    model._set("A1", ",");
    model._set("A2", &"x".repeat(32_767));
    model._set("B6", r#"=TEXTJOIN(A1:A2,TRUE,"one","two")"#);
    let start = Instant::now();
    model.evaluate();
    assert!(
        start.elapsed() < Duration::from_secs(20),
        "{:?}",
        start.elapsed()
    );
    assert_eq!(model._get_text("B1"), *"a,b");
    assert_eq!(model._get_text("B2"), *"a,b/c");
    assert_eq!(model._get_text("B3"), *"a--b");
    assert_eq!(model._get_text("B4"), *"0");
    assert_eq!(model._get_text("B5"), *"#VALUE!");
    assert_eq!(model._get_text("B6"), *"one,two");
}

#[test]
fn upper_counts_its_result_before_it_builds() {
    let mut model = new_empty_model();
    model._set("A1", "=UPPER(REPT(\"\u{df}\",20000))");
    model._set("A2", "=LEN(UPPER(REPT(\"\u{df}\",16000)))");
    model._set("A3", r#"=UPPER("abc")"#);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#VALUE!");
    assert_eq!(model._get_text("A2"), *"32000");
    assert_eq!(model._get_text("A3"), *"ABC");
}

#[test]
fn isref_evaluates_indirect_and_offset_and_indirect_takes_a1_true() {
    let mut model = new_empty_model();
    model._set("B1", "5");
    model._set("A1", r#"=ISREF(INDIRECT("Missing!A1"))"#);
    model._set("A2", r#"=LET(rg,INDIRECT("B1",TRUE),ISREF(rg))"#);
    model._set("A3", r#"=INDIRECT("B1",TRUE)"#);
    model._set("A4", r#"=ISREF(INDIRECT("B1"))"#);
    model._set("A5", "=ISREF(OFFSET(B1,1,1))");
    model._set("A6", r#"=LET(addr,"Missing!A1",ISREF(INDIRECT(addr)))"#);
    model._set("A7", "=ISREF(B1)");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"FALSE");
    assert_eq!(model._get_text("A2"), *"TRUE");
    assert_eq!(model._get_text("A3"), *"5");
    assert_eq!(model._get_text("A4"), *"TRUE");
    assert_eq!(model._get_text("A5"), *"TRUE");
    assert_eq!(model._get_text("A6"), *"FALSE");
    assert_eq!(model._get_text("A7"), *"TRUE");
}

#[test]
fn forecast_on_the_identity_line_keeps_tiny_values() {
    let mut model = new_empty_model();
    model._set("A1", "=FORECAST(1E-200,{-1E150,1E150},{-1E150,1E150})");
    model._set("A2", "=FORECAST(1E-200,{-1E200,1E200},{-1E200,1E200})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1E-200");
    assert_eq!(model._get_text("A2"), *"1E-200");
}

#[test]
fn forecast_keeps_a_tiny_result_from_huge_known_xs() {
    let mut model = new_empty_model();
    // the forecast at its own sample point: the slope (1E-400) underflows on its own
    model._set("A1", "=FORECAST(1E200,{-1E-200,1E-200},{-1E200,1E200})");
    model._set("A2", "=FORECAST(-1E200,{-1E-200,1E-200},{-1E200,1E200})");
    model._set("A3", "=FORECAST(0,{0,1E300},{0,1E-10})");
    model._set("A4", "=FORECAST(4,{1,2,3},{1,2,3})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1E-200");
    assert_eq!(model._get_text("A2"), *"-1E-200");
    assert_eq!(model._get_text("A3"), *"0");
    assert_eq!(model._get_text("A4"), *"4");
}

#[test]
fn forecast_fits_a_line_whose_distance_passes_the_largest_number() {
    let mut model = new_empty_model();
    // x - mean(known x's) is 1.95E308, past the largest double; the fitted line gives 21
    model._set("A1", "=FORECAST(1E308,{1,2},{-1E308,-9E307})");
    model._set("A2", "=FORECAST(-1E308,{1,2},{1E308,9E307})");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"21");
    assert_eq!(model._get_text("A2"), *"21");
}

#[test]
fn forecast_centers_known_values_past_the_largest_number() {
    let mut model = new_empty_model();
    // the first known x minus their mean is -2.56E308, past the largest double; the
    // fitted line through (-1.6E308, 1) and (1.6E308, 2) gives 1.5 at 0
    model._set(
        "A1",
        "=FORECAST(0,{1,2,2,2,2},{-1.6E308,1.6E308,1.6E308,1.6E308,1.6E308})",
    );
    // the same with the y's past the largest number when centred
    model._set(
        "A2",
        "=FORECAST(1,{-1.6E308,1.6E308,1.6E308,1.6E308,1.6E308},{0,2,2,2,2})",
    );
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"1.5");
    assert_eq!(model._get_text("A2"), *"0");
}

#[test]
fn indirect_resolves_a_sheet_qualified_name_from_another_sheet() {
    let mut model = new_empty_model();
    model.add_sheet("My Sheet").expect("sheet");
    model._set("Sheet1!B1", "5");
    model._set("My Sheet!B1", "7");
    // LocalRate is scoped to Sheet1, Other to My Sheet
    model
        .new_defined_name("LocalRate", Some(0), "Sheet1!$B$1")
        .expect("defined name");
    model
        .new_defined_name("Other", Some(1), "'My Sheet'!$B$1")
        .expect("defined name");
    model._set("My Sheet!A1", r#"=INDIRECT("Sheet1!LocalRate")"#);
    model._set("My Sheet!A2", r#"=ISREF(INDIRECT("Sheet1!LocalRate"))"#);
    model._set("Sheet1!A1", r#"=INDIRECT("'My Sheet'!Other")"#);
    model._set("Sheet1!A2", r#"=INDIRECT("LocalRate")"#);
    // a sheet-scoped name is not visible unqualified from another sheet
    model._set("My Sheet!A3", r#"=ISREF(INDIRECT("LocalRate"))"#);
    // a qualifier naming a sheet without that name
    model._set("Sheet1!A3", r#"=ISREF(INDIRECT("'My Sheet'!LocalRate"))"#);
    model._set("Sheet1!A4", r#"=ISREF(INDIRECT("Nowhere!LocalRate"))"#);
    model.evaluate();
    assert_eq!(model._get_text("My Sheet!A1"), *"5");
    assert_eq!(model._get_text("My Sheet!A2"), *"TRUE");
    assert_eq!(model._get_text("Sheet1!A1"), *"7");
    assert_eq!(model._get_text("Sheet1!A2"), *"5");
    assert_eq!(model._get_text("My Sheet!A3"), *"FALSE");
    assert_eq!(model._get_text("Sheet1!A3"), *"FALSE");
    assert_eq!(model._get_text("Sheet1!A4"), *"FALSE");
}

#[test]
fn substitute_with_two_arguments_is_an_argument_error_not_a_panic() {
    let mut model = new_empty_model();
    model._set("A1", r#"=SUBSTITUTE("abc","a")"#);
    model._set("A2", r#"=SUBSTITUTE("abc","a","x")"#);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#ERROR!");
    assert_eq!(model._get_text("A2"), *"xbc");
}

#[test]
fn indirect_resolves_a_defined_name_to_its_reference() {
    let mut model = new_empty_model();
    model._set("B1", "5");
    model
        .new_defined_name("Rate", None, "Sheet1!$B$1")
        .expect("defined name");
    model
        .new_defined_name("Rates", None, "Sheet1!$B$1:$B$2")
        .expect("defined name");
    model._set("A1", r#"=ISREF(INDIRECT("Rate",TRUE))"#);
    model._set("A2", r#"=INDIRECT("Rate")"#);
    model._set("A3", r#"=ISREF(INDIRECT("rates"))"#);
    model._set("A4", r#"=ISREF(INDIRECT("Missing"))"#);
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"5");
    assert_eq!(model._get_text("A3"), *"TRUE");
    assert_eq!(model._get_text("A4"), *"FALSE");
}

#[test]
fn base_refuses_a_minimum_length_past_excels_255_before_it_pads() {
    let mut model = new_empty_model();
    model._set("A1", "1E15");
    model._set("B1", "=BASE(1,2,A1)");
    model._set("B2", "=BASE(1,2,32768)");
    model._set("B3", "=BASE(1,2,256)");
    model._set("B4", "=LEN(BASE(1,2,255))");
    model._set("B5", "=BASE(5,2,4)");
    model.evaluate();
    assert_eq!(model._get_text("B1"), *"#NUM!");
    assert_eq!(model._get_text("B2"), *"#NUM!");
    assert_eq!(model._get_text("B3"), *"#NUM!");
    assert_eq!(model._get_text("B4"), *"255");
    assert_eq!(model._get_text("B5"), *"0101");
}

#[test]
fn an_overflow_inside_sumproduct_is_an_error() {
    let mut model = new_empty_model();
    model._set("A1", "=SUMPRODUCT({1E200},{1E200})=0");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"#NUM!");
}

#[test]
fn isref_of_a_computed_let_value_answers_as_its_expression() {
    let mut model = new_empty_model();
    model._set("A1", "=LET(rg,OFFSET(B1,0,0,2,1),ISREF(rg))");
    model._set("A2", "=LET(n,SUM(1,2),ISREF(n))");
    model.evaluate();
    assert_eq!(model._get_text("A1"), *"TRUE");
    assert_eq!(model._get_text("A2"), *"FALSE");
}

#[test]
fn excel_saved_pairs() {
    let mut m = new_empty_model();
    m._set("B1", "7");
    m._set("B2", "skip");
    m._set("A1", "=SUMX2MY2(B1:B2,{3,8})");
    m._set("A2", "=SUMX2PY2({1,2;3,4},{4,3,2,1})");
    m._set("A3", "=SUMXMY2(11,5)");
    m._set("A4", "=SUMXMY2(B2:B3,{4,5})");
    m._set("A5", "=SUMX2MY2(B1:B3,B1:B2)");
    m.evaluate();
    for (i, expected) in ["40", "60", "36", "#DIV/0!", "#N/A"].iter().enumerate() {
        assert_eq!(m._get_text(&format!("A{}", i + 1)), *expected);
    }
}

#[test]
fn excel_saved_lengths() {
    let mut m = new_empty_model();
    m._set("A1", r#"=LEFT("map","2")&RIGHT("box",TRUE)"#);
    m.evaluate();
    assert_eq!(m._get_text("A1"), "max");
}

#[test]
fn excel_saved_arguments() {
    let mut m = new_empty_model();
    m._set("A1", r#"=SUMSQ("5",TRUE,FALSE)"#);
    m._set("A2", "=VARP(FALSE,TRUE)");
    m._set("A3", "=AVEDEV(FALSE,TRUE,TRUE,FALSE)");
    m._set("A4", "=STDEV(TRUE,FALSE,2)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "26");
    assert_eq!(m._get_text("A2"), "0.25");
    assert_eq!(m._get_text("A3"), "0.5");
    assert_eq!(m._get_text("A4"), "1");
}

#[test]
fn excel_saved_empty_devsq() {
    let mut m = new_empty_model();
    m._set("A1", "=DEVSQ(C1:C2)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "#NUM!");
}

#[test]
fn excel_saved_mode_text() {
    let mut m = new_empty_model();
    m._set("A1", r#"=MODE(7,"7",9)"#);
    m.evaluate();
    assert_eq!(m._get_text("A1"), "#VALUE!");
}

#[test]
fn excel_short_years() {
    let mut m = new_empty_model();
    m._set("A1", "=YEAR(DATE(83,7,9))");
    m._set("A2", "=YEAR(DATE(1899,6,8))");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "1983");
    assert_eq!(m._get_text("A2"), "3799");
}

#[test]
fn excel_range_aggregate() {
    let mut m = new_empty_model();
    for (i, n) in ["2", "2", "5"].iter().enumerate() {
        m._set(&format!("B{}", i + 1), n);
    }
    for i in 1..=19 {
        let k = match i { 14 | 15 | 17 | 19 => ",2", 16 | 18 => ",0.5", _ => "" };
        m._set(&format!("A{i}"), &format!("=_xlfn.AGGREGATE({i},0,B1:B3{k})"));
    }
    m._set("C1", "=ROUND(A7,4)=ROUND(SQRT(3),4)");
    m._set("C2", "=ROUND(A8,4)=ROUND(SQRT(2),4)");
    m.evaluate();
    for (i, n) in ["3","3","3","5","2","20","TRUE","TRUE","9","3","2","2","2","2","2","2","2","2","2"].iter().enumerate() {
        let addr = match i { 6 => "C1".into(), 7 => "C2".into(), _ => format!("A{}", i + 1) };
        assert_eq!(m._get_text(&addr), *n, "{addr}");
    }
}

#[test]
fn excel_range_options() {
    let mut m = new_empty_model();
    m._set("B1", "3");
    m._set("B2", "7");
    m._set("B3", "=SUBTOTAL(9,B1:B2)");
    m._set("B4", "=AGGREGATE(9,0,B1:B2)");
    m._set("B5", "=1/0");
    let sheet = m.workbook.worksheet_mut(0).unwrap();
    sheet.set_row_height(2, 24.0).unwrap();
    sheet.rows[0].hidden = true;
    for i in 0..8 {
        m._set(&format!("A{}", i + 1), &format!("=AGGREGATE(9,{i},B1:B{})", if i & 2 == 0 { 4 } else { 5 }));
    }
    m._set("A9", "=AGGREGATE(3,2,B1:B5)");
    m._set("A10", "=AGGREGATE(9,0,B1:B5)");
    m._set("A11", "=AGGREGATE(9,0,B1:B2*2)");
    m.evaluate();
    for (i, n) in ["10","3","10","3","30","23","30","23","2","#DIV/0!",NOT_COMPUTED].iter().enumerate() {
        assert_eq!(m._get_text(&format!("A{}", i + 1)), *n);
    }
}

#[test]
fn excel_array_aggregate() {
    let mut m = new_empty_model();
    for (i, (key, value)) in [("a", "4"), ("b", "9"), ("a", "7"), ("a", "1"), ("b", "text")].iter().enumerate() {
        m._set(&format!("B{}", i + 1), key);
        m._set(&format!("C{}", i + 1), value);
    }
    // a hidden row counts in a calculated array, whatever the option says
    let sheet = m.workbook.worksheet_mut(0).unwrap();
    sheet.set_row_height(3, 24.0).unwrap();
    sheet.rows[0].hidden = true;
    let cases = [
        ("=AGGREGATE(14,6,C1:C4/(B1:B4=\"a\"),1)", "7"),
        ("=AGGREGATE(15,6,C1:C4/(B1:B4=\"a\"),2)", "4"),
        ("=AGGREGATE(14,7,C1:C4*1,2)", "7"),
        ("=AGGREGATE(16,6,C1:C4/(B1:B4=\"a\"),0.5)", "4"),
        ("=AGGREGATE(17,6,C1:C4/(B1:B4=\"a\"),4)", "7"),
        ("=AGGREGATE(14,6,C1:C5*1,1)", "9"),
        ("=AGGREGATE(14,6,{3,8,5},2)", "5"),
        // text counts in arithmetic as it does outside an array
        ("=AGGREGATE(14,6,{\" 9 \",4}*1,1)", "9"),
        ("=AGGREGATE(14,6,{\"50%\",\"x\"}+{0,0},1)", "0.5"),
        ("=AGGREGATE(14,6,SEQUENCE(4),1)", "4"),
        ("=AGGREGATE(14,6,C1:C4/(B1:B4=\"a\"),4)", "#NUM!"),
        ("=AGGREGATE(14,6,C1:C4/(B1:B4=\"z\"),1)", "#NUM!"),
        ("=AGGREGATE(14,0,C1:C4/(B1:B4=\"a\"),1)", "#DIV/0!"),
        ("=AGGREGATE(14,4,C1:C5*1,1)", "#VALUE!"),
        // a function over a range, a whole column and functions 1 to 13 are left to Excel
        ("=AGGREGATE(15,6,ROW(C1:C4)/(B1:B4=\"a\"),1)", NOT_COMPUTED),
        ("=AGGREGATE(14,6,C:C/(B:B=\"a\"),1)", NOT_COMPUTED),
        ("=IFERROR(AGGREGATE(9,6,C1:C4*1),0)", NOT_COMPUTED),
    ];
    for (i, (formula, _)) in cases.iter().enumerate() {
        m._set(&format!("E{}", i + 1), formula);
    }
    m.evaluate();
    for (i, (formula, answer)) in cases.iter().enumerate() {
        assert_eq!(m._get_text(&format!("E{}", i + 1)), *answer, "{formula}");
    }
}

#[test]
fn excel_qualified_error() {
    let mut m = new_empty_model();
    m._set("A1", "=Sheet1!#REF!");
    m._set("A2", "=IFERROR('Sheet1'!#REF!,17)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "#REF!");
    assert_eq!(m._get_text("A2"), "17");
}

#[test]
fn excel_scalar_lookup() {
    let mut m = new_empty_model();
    for (i, n) in ["4", "8", "8", "1", "3"].iter().enumerate() {
        m._set(&format!("B{}", i + 1), n);
        m._set(&format!("C{}", i + 1), &i.to_string());
    }
    m._set("A1", "=LOOKUP(8,B1:B5,C1:C5)");
    m._set("A2", "=LOOKUP(8,B1:B3,C1:C3)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "2");
    assert_eq!(m._get_text("A2"), "2");
}

#[test]
fn excel_scalar_rank() {
    let mut m = new_empty_model();
    m._set("B1", "9");
    m._set("A1", "=RANK.EQ(9,B1)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "1");
}

#[test]
fn excel_scalar_extrema() {
    let mut m = new_empty_model();
    m._set("B1", "TRUE");
    m._set("B2", "stone");
    m._set("A1", "=MINA(B1,8)");
    m._set("A2", "=MAXA(B2)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "1");
    assert_eq!(m._get_text("A2"), "0");
}

#[test]
fn excel_scalar_month() {
    let mut m = new_empty_model();
    m._set("A1", "=EDATE(0,0)=0");
    m._set("A2", "=EDATE(0,3)=91");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "TRUE");
    assert_eq!(m._get_text("A2"), "TRUE");
}

#[test]
fn excel_scalar_week() {
    let mut m = new_empty_model();
    m._set("A1", "=ISOWEEKNUM(8)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), "1");
}

#[test]
fn excel_scalar_currency() {
    let mut m = new_empty_model();
    m._set("B1", "12");
    m._set("B3", "=DOLLAR(A1:C1)");
    m._set("C3", "=DOLLAR(A1:B2)");
    m.evaluate();
    assert_eq!(m._get_text("B3"), "$12.00");
    assert_eq!(m._get_text("C3"), "#VALUE!");
}

#[test]
fn excel_aggregate_probe() {
    let mut m = new_empty_model();
    m._set("A1", "=AGGREGATE()");
    m._set("A2", "=IFERROR(AGGREGATE(9,0,B1:B2*1),0)");
    let empty = [(1, "#DIV/0!"), (2, "0"), (3, "0"), (4, "0"), (6, "0"), (7, "#DIV/0!"), (8, "#DIV/0!"), (9, "0"), (12, "#NUM!"), (13, "#N/A"), (14, "#NUM!")];
    for (id, _) in empty {
        m._set(&format!("C{id}"), &format!("=AGGREGATE({id},0,F1:F3{})", if id == 14 { ",1" } else { "" }));
    }
    m.evaluate();
    for (id, answer) in empty {
        assert_eq!(m._get_text(&format!("C{id}")), answer, "{id}");
    }
    assert_eq!(m._get_text("A1"), "#ERROR!");
    assert_eq!(m._get_text("A2"), NOT_COMPUTED);
}

#[test]
fn sumproduct_single_text_range() {
    let mut m = new_empty_model();
    m._set("B1", r#"="6""#);
    m._set("C1", "4");
    m._set("A1", "=SUMPRODUCT(B1:B1,C1:C1)");
    m._set("A2", "=SUMPRODUCT(B1:B2,C1:C2)");
    m.evaluate();
    assert_eq!(m._get_text("A1"), NOT_COMPUTED);
    assert_eq!(m._get_text("A2"), "0");
}
