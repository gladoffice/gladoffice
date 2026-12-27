// SPDX-License-Identifier: Apache-2.0
#![allow(clippy::unwrap_used)]
use super::{test_gladoffice_functions::{evaluate_import, excel_number}, util::new_empty_model};

#[test]
fn everyday_excel() {
    let table: serde_json::Value = serde_json::from_str(include_str!(
        "../../../../../sheets-core/tests/everyday-excel.json"
    )).unwrap();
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
