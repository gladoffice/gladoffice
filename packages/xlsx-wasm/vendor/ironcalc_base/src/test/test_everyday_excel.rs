// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
#![allow(clippy::unwrap_used)]
use super::{test_gladoffice_functions::{evaluate_import, excel_number}, util::new_empty_model};

#[test]
fn everyday_excel() {
    check_cases(include_str!("../../../../../sheets-core/tests/everyday-excel.json"));
}

#[test]
fn bonds_excel() {
    check_cases(include_str!("../../../../../sheets-core/tests/bonds-excel.json"));
}

#[test]
fn east_asian_text() {
    check_cases(include_str!("../../../../../sheets-core/tests/east-asian-text.json"));
}

#[test]
fn east_asian_text_held() {
    let mut m = new_empty_model();
    for (i, formula) in [
        // half a letter, a start behind full-width letters, katakana
        "LEFTB(\"中文\",3)", "RIGHTB(\"中文\",1)", "MIDB(\"中文ab\",3,2)", "ASC(\"カ\")", "LENB(B1:B3)",
        // other marks in a Japanese Excel, dates only some regions read
        "JIS(\"\\\")", "DATEVALUE(\"2024年5月1日\")", "VALUE(\"２０２４年５月\")", "DATEVALUE(\"2024년 5월 1일\")",
    ].iter().enumerate() {
        m._set(&format!("A{}", i + 1), &format!("=IFERROR({formula},0)"));
    }
    evaluate_import(&mut m);
    for row in 1..=9 {
        assert_eq!(m._get_text(&format!("A{row}")), "#NAME?", "{row}");
    }
}

fn check_cases(json: &str) {
    let table: serde_json::Value = serde_json::from_str(json).unwrap();
    let mut m = new_empty_model();
    for (address, value) in table["cells"].as_object().unwrap() {
        m._set(address, value.as_str().unwrap_or(&value.to_string()));
    }
    let cases = table["cases"].as_object().unwrap();
    for (i, formula) in cases.keys().enumerate() {
        m._set(&format!("Z{}", i + 1), formula);
    }
    evaluate_import(&mut m);
    for (i, (formula, value)) in cases.iter().enumerate() {
        let address = format!("Z{}", i + 1);
        if let Some(n) = value.as_f64() {
            excel_number(&m, &address, n);
        } else {
            assert_eq!(m._get_text(&address), value.as_str().unwrap(), "{formula}");
        }
    }
}

#[test]
fn everyday_excel_held() {
    let mut m = new_empty_model();
    m._set("B1", "=IFERROR(XMATCH(1,A1:A3,0,2),0)");
    m._set("B2", "=IFERROR(PROPER(A1:A3),0)");
    m._set("B3", "=IFERROR(MULTINOMIAL(1.5,2),0)");
    m._set("B4", "=IFERROR(XMATCH(1,A1:A3),0)");
    m._set("B5", "=IFERROR(B2,0)");
    evaluate_import(&mut m);
    for row in 1..=5 {
        assert_eq!(m._get_text(&format!("B{row}")), "#NAME?");
    }
}


#[test]
fn everyday_excel_file_names() {
    let mut m = new_empty_model();
    m._set("A1", "3");
    m._set("A2", "5");
    m._set("B1", "=_xlfn.XMATCH(5,A1:A2)");
    m._set("B2", "=_xlfn.PERCENTILE.EXC(A1:A2,0.5)");
    m._set("B3", "=_xlfn.PERMUTATIONA(0,2)");
    evaluate_import(&mut m);
    excel_number(&m, "B1", 2.0);
    excel_number(&m, "B2", 4.0);
    assert_eq!(m._get_text("B3"), "#NUM!");
}

#[test]
fn bonds_leap_maturity() {
    let mut m = new_empty_model();
    m._set("C1", "=DATE(2023,8,31)");
    m._set("C2", "=DATE(2024,2,29)");
    m._set("A1", "=COUPDAYS(C1,C2,2,1)");
    m._set("A2", "=COUPDAYBS(C1,C2,2,1)");
    m._set("A3", "=COUPNCD(C1,C2,2,1)-C2");
    m._set("A4", "=COUPPCD(C1+1,C2,2,1)-C1");
    m._set("A5", "=PRICE(C1,C2,0.06,0.06,100,2,1)");
    m._set("A6", "=YIELD(C1,C2,0.06,100,100,2,1)");
    evaluate_import(&mut m);
    for (i, n) in [182.0, 0.0, 0.0, 0.0, 100.0, 0.06].into_iter().enumerate() {
        excel_number(&m, &format!("A{}", i + 1), n);
    }
}

#[test]
fn bonds_limits() {
    let mut m = new_empty_model();
    m._set("A1", "=YIELD(40000,44000,0.05,1E-100,100,2)");
    m._set("A2", "=DISC(-1,44000,95,100)");
    m._set("A3", "=ACCRINT(39508,39691,39872,0.1,,2,0,FALSE)");
    m._set("A4", "=IFERROR(PRICE(B1:B2,44000,0.1,0.1,100,2),0)");
    evaluate_import(&mut m);
    assert_eq!(m._get_text("A1"), "#NUM!");
    assert_eq!(m._get_text("A2"), "#VALUE!");
    excel_number(&m, "A3", 50.0);
    assert_eq!(m._get_text("A4"), "#NAME?");
}

#[test]
fn bonds_vdb_long_life() {
    let mut m = new_empty_model();
    m._set("A1", "=VDB(2000000,0,2000000,1999999,2000000,1)");
    m._set("A2", "=VDB(200,20,10,8.5,10,0.5)");
    evaluate_import(&mut m);
    excel_number(&m, "A1", 1.0);
    excel_number(&m, "A2", 27.0);
}

#[test]
fn nested_arrays() {
    check_cases(include_str!("../../../../../sheets-core/tests/nested-arrays.json"));
}

#[test]
fn nested_arrays_held() {
    let mut m = new_empty_model();
    m._set("A1", "=SEQUENCE(2)");
    m._set("A2", "=IFERROR(ABS(SEQUENCE(2)),9)");
    m._set("A3", "=IFERROR(A1,0)");
    m._set("A4", "=IFERROR(MEDIAN(_xlfn._xlws.FILTER(B1:B3,B1:B3>0)),9)");
    m._set("A5", "=INDEX(SEQUENCE(3),0)");
    m._set("A6", "=IFERROR(SUM(SEQUENCE(1000000,1000000)),9)");
    m._set("A7", "=IFERROR(COUNTA(_xlfn.UNIQUE(C1:C3)),9)");
    m._set("A8", "=IFERROR(AVERAGE(_xlfn.DROP(C1:C3,1)),9)");
    m._set("D3", "=SUM(INDEX(B:C,0,2))");
    m._set("D4", "=AVERAGE(INDEX(B1:C3,0,2))");
    m._set("B1", "East");
    m._set("C1", "4");
    m._set("D1", "=SUM(_xlfn._xlws.FILTER(C1:C3,B1:B3=\"East\"))");
    m._set("D2", "=COUNTA(_xlfn.UNIQUE(_xlfn.SEQUENCE(3)))");
    evaluate_import(&mut m);
    excel_number(&m, "D1", 4.0);
    excel_number(&m, "D2", 3.0);
    excel_number(&m, "D3", 4.0);
    excel_number(&m, "D4", 4.0);
    for row in 1..=8 {
        assert_eq!(m._get_text(&format!("A{row}")), "#NAME?");
    }
}
