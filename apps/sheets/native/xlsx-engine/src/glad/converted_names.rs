// SPDX-License-Identifier: Apache-2.0
//! The defined names of an old workbook (xls, xlsb, ods) in its .xlsx copy.
use std::collections::{HashMap, HashSet};

use super::convert_formula::{FormulaSource, excel_formula, is_xlsx_cell};
use crate::xlsx_package::escape_xml;

#[derive(Default)]
pub(crate) struct ConvertedNames {
    /// the `<definedName>` elements
    pub(crate) xml: String,
    /// lower case: names the copy cannot hold, so a formula with one would be #NAME?
    lost: HashSet<String>,
}

impl ConvertedNames {
    /// `xls`: what each name stands for, for an .xls (`xls_names.rs`)
    pub(crate) fn of(
        source: FormulaSource,
        names: &[(String, String)],
        xls: &[Option<String>],
    ) -> Self {
        let mut uses: HashMap<String, usize> = HashMap::new();
        for (name, _) in names {
            *uses.entry(name.to_lowercase()).or_default() += 1;
        }
        let mut converted = Self::default();
        let mut kept = Vec::new();
        for (index, (name, target)) in names.iter().enumerate() {
            // Excel's own (print areas, filters, _xlfn. functions): one control character in an xls
            if name.starts_with("_xl") || name == "_FilterDatabase" || !is_name(name) {
                continue;
            }
            let key = name.to_lowercase();
            let text = match source {
                FormulaSource::Xls => xls.get(index).cloned().flatten(),
                // a range stands without the brackets it has in a formula
                FormulaSource::Ods if !target.starts_with("of:") => {
                    excel_formula(source, &format!("of:=[{target}]"))
                }
                _ => excel_formula(source, target),
            };
            // the reader does not say which sheet each of two names belongs to
            match text.filter(|text| !text.is_empty() && uses[&key] == 1 && !is_xlsx_cell(name)) {
                Some(text) => kept.push((name, text)),
                None => {
                    converted.lost.insert(key);
                }
            }
        }
        // a name that uses a lost one is lost too, and so is what uses that
        loop {
            let (lost, rest): (Vec<_>, Vec<_>) = kept
                .into_iter()
                .partition(|(_, text)| converted.is_lost_in(text));
            kept = rest;
            if lost.is_empty() {
                break;
            }
            let lost = lost.into_iter().map(|(name, _)| name.to_lowercase());
            converted.lost.extend(lost);
        }
        for (name, text) in kept {
            converted.xml.push_str(&format!(
                r#"<definedName name="{}">{}</definedName>"#,
                escape_xml(name),
                escape_xml(&text)
            ));
        }
        converted
    }

    pub(crate) fn is_lost_in(&self, formula: &str) -> bool {
        !self.lost.is_empty()
            && formula.split('"').step_by(2).any(|code| {
                // what stands in quotes, or before a `!`, is a sheet
                code.split('\'').step_by(2).any(|code| {
                    code.split_inclusive(|c| !is_name_char(c)).any(|word| {
                        let name = word.trim_end_matches(|c| !is_name_char(c));
                        !word.ends_with('!') && self.lost.contains(&name.to_lowercase())
                    })
                })
            })
    }
}

fn is_name(name: &str) -> bool {
    name.chars().all(is_name_char)
        && name.starts_with(|c: char| c.is_alphabetic() || matches!(c, '_' | '\\'))
}

fn is_name_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '.' | '\\' | '?')
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::glad::convert_formula::xls_name_formula;

    fn names(source: FormulaSource, names: &[(&str, &str)]) -> ConvertedNames {
        let owned: Vec<(String, String)> = names
            .iter()
            .map(|(name, target)| (name.to_string(), target.to_string()))
            .collect();
        let xls: Vec<Option<String>> = names
            .iter()
            .map(|(_, text)| xls_name_formula(text))
            .collect();
        ConvertedNames::of(source, &owned, &xls)
    }

    #[test]
    fn the_names_of_an_old_workbook_come_along() {
        let xls = names(
            FormulaSource::Xls,
            &[
                ("Rate", "'Tom''s sheet'!$B$1"),
                ("All", "Data!$A$1:$B$9"),
                ("Both", "Data!$A$1:$A$3,Data!$C$1:$C$3"),
                ("Tax", "0.25"),
                ("Unit", "\" kg (net)\""),
                ("Net", "SUM(All)*(1-Tax)"),
                // columns end at XFD, and a Thai sheet name has marks that are no letters
                ("Year2020", "2020"),
                ("XFE1", "1"),
                ("Thai", "SUM(ที่!$A$1)"),
            ],
        );
        assert_eq!(
            xls.xml,
            "<definedName name=\"Rate\">'Tom''s sheet'!$B$1</definedName>\
             <definedName name=\"All\">Data!$A$1:$B$9</definedName>\
             <definedName name=\"Both\">Data!$A$1:$A$3,Data!$C$1:$C$3</definedName>\
             <definedName name=\"Tax\">0.25</definedName>\
             <definedName name=\"Unit\">&quot; kg (net)&quot;</definedName>\
             <definedName name=\"Net\">SUM(All)*(1-Tax)</definedName>\
             <definedName name=\"Year2020\">2020</definedName>\
             <definedName name=\"XFE1\">1</definedName>\
             <definedName name=\"Thai\">SUM(ที่!$A$1)</definedName>"
        );
        assert!(!xls.is_lost_in("A1*Tax&Unit"));
        let ods = names(
            FormulaSource::Ods,
            &[("Rate", "$Data.$B$1"), ("Twice", "of:=[$Data.$B$1]*2")],
        );
        assert!(
            ods.xml.contains(r#"name="Rate">$Data!$B$1<"#)
                || ods.xml.contains(r#"name="Rate">Data!$B$1<"#),
            "{}",
            ods.xml
        );
        assert!(ods.xml.contains("$B$1*2<"), "{}", ods.xml);
        assert!(!ods.is_lost_in("Rate*Twice"));
    }

    #[test]
    fn a_formula_with_a_name_that_cannot_come_keeps_its_value() {
        let xls = names(
            FormulaSource::Xls,
            &[
                ("Tax", "{PtgArray}"),
                ("Far", "Data!$BXA$1"),
                ("Twice", "One!$A$1"),
                ("twice", "Two!$A$1"),
                ("_xlfn.CONCAT", "#NAME?"),
                ("\u{6}", "Data!$A$1:$B$9"),
                ("Beside", "Data!IV1"),
                ("Gone", "#REF!$A$1"),
                ("Shown", "EVALUATE(Data!$A$1)"),
                ("Colour", "GET.CELL(63,Data!$A$1)"),
                ("Later", "Last*2"),
                ("Last", "Gone+1"),
                ("Tax2020", "0.25"),
            ],
        );
        assert_eq!(xls.xml, "");
        for formula in [
            "A1*tax",
            "SUM(Far)",
            "Twice+1",
            "Beside",
            "Gone",
            "Shown",
            "Colour",
            "Later",
            "A1*TAX2020",
        ] {
            assert!(xls.is_lost_in(formula), "{formula}");
        }
        for formula in [
            "A1*Taxes",
            "_xlfn.CONCAT(A1)",
            "LEN(\"tax\")",
            "Tax!B1",
            "'My tax'!B1",
            "SUM(A1:B2)",
        ] {
            assert!(!xls.is_lost_in(formula), "{formula}");
        }
    }
}
