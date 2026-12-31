// SPDX-License-Identifier: MIT OR Apache-2.0
// Modified by GladOffice.
#![allow(clippy::unwrap_used)]

use crate::test::util::new_empty_model;

#[test]
fn test_simple_circ() {
    let mut model = new_empty_model();
    model._set("A1", "=A1+1");
    model.evaluate();
    assert_eq!(model._get_text("A1"), "0");
    // a workbook that Excel iterates keeps what the file has
    model.workbook.settings.iterate = true;
    model.evaluate();
    assert_eq!(model._get_text("A1"), "#CIRC!");
}

#[test]
fn every_cell_of_a_cycle_is_0_and_its_readers_count_from_0() {
    let mut model = new_empty_model();
    // C1 closes the second way round only after B1 is done
    for (cell, formula) in [
        ("A1", "=B1+C1+1"),
        ("B1", "=A1+1"),
        ("C1", "=B1+1"),
        ("D1", "=C1+1"),
        ("E1", "=COUNT(E1:E9)"),
        // a circle that its switch leaves out
        ("A3", "=IF(TRUE,4,C3)"),
        ("B3", "=A3+1"),
        ("C3", "=B3+1"),
    ] {
        model._set(cell, formula);
    }
    model.evaluate();
    let shown = ["A1", "B1", "C1", "D1", "E1", "A3", "B3", "C3"].map(|cell| model._get_text(cell));
    assert_eq!(shown, ["0", "0", "0", "1", "0", "4", "5", "6"]);
}

#[test]
fn test_simple_circ_propagate() {
    let mut model = new_empty_model();
    model._set("A1", "=B6");
    model._set("A2", "=A1+1");
    model._set("A3", "=A2+1");
    model._set("A4", "=A3+5");
    model._set("B6", "=A4*7");
    model.evaluate();
    assert_eq!(model._get_text("A1"), "0");
    assert_eq!(model._get_text("A2"), "0");
    assert_eq!(model._get_text("A3"), "0");
    assert_eq!(model._get_text("A4"), "0");
    assert_eq!(model._get_text("B6"), "0");
}
