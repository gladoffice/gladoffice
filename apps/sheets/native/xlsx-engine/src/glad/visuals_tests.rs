// SPDX-License-Identifier: Apache-2.0
//! What this engine reads from drawings, charts and styles beyond upstream's reader; a child of
//! `visuals/tests.rs` for its private functions.
use super::*;
use crate::glad::memory_files::File;

#[test]
fn differential_fonts_keep_baselines_and_accounting_underline_variants() {
    for underline in ["double", "singleAccounting", "doubleAccounting"] {
        let xml = format!(
            r#"<dxf><font><vertAlign val="subscript"/><u val="{underline}"/></font></dxf>"#
        );
        let doc = Document::parse(&xml).unwrap();
        let style = parse_dxf(doc.root_element(), &ColorContext::default());
        let wire = serde_json::to_value(&style).unwrap();
        assert_eq!(wire["vertAlign"], "subscript");
        assert_eq!(wire["underlineStyle"], underline);
        assert!(style.underline);
    }
}

#[test]
fn imports_scatter_trendline_label_flags_from_excel_fixture() {
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../fixtures/sheets/20-charts-line-pie-scatter.xlsx"
    ));
    let mut archive =
        ZipArchive::new(File::from(std::sync::Arc::<[u8]>::from(bytes.as_slice()))).unwrap();
    let xml = read_xml(&mut archive, "xl/charts/chart4.xml").unwrap();
    for (equation, squared) in [
        (Some("1"), Some("1")),
        (Some("0"), Some("1")),
        (Some("1"), Some("0")),
        (None, None),
    ] {
        let mut input = xml.clone();
        for (flag, value) in [("dispEq", equation), ("dispRSqr", squared)] {
            input = input.replace(
                &format!(r#"<c:{flag} val="1"/>"#),
                &value
                    .map(|v| format!(r#"<c:{flag} val="{v}"/>"#))
                    .unwrap_or_default(),
            );
        }
        let chart = chart_metadata(
            &Document::parse(&input).unwrap(),
            &ColorContext::default(),
            &mut |_| None,
        );
        let series = serde_json::to_value(&chart.series[0]).unwrap();
        assert_eq!(series["trendline"], "linear");
        for (field, value) in [
            ("trendlineShowEquation", equation),
            ("trendlineShowRSquared", squared),
        ] {
            assert_eq!(
                series[field],
                value
                    .map(|v| serde_json::json!(v == "1"))
                    .unwrap_or(serde_json::Value::Null)
            );
        }
    }
}

#[test]
fn a_stock_chart_tells_its_kind_and_what_joins_its_series() {
    let parse = |plot: &str, marks: &str| {
        let xml = format!(
            r#"<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:{plot}><c:ser><c:idx val="0"/><c:val><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>3</c:v></c:pt></c:numLit></c:val></c:ser>{marks}</c:{plot}></c:plotArea></c:chart></c:chartSpace>"#
        );
        serde_json::to_value(chart_metadata(
            &Document::parse(&xml).unwrap(),
            &ColorContext::default(),
            &mut |_| None,
        ))
        .unwrap()
    };
    let stock = parse("stockChart", "<c:hiLowLines/><c:upDownBars/>");
    assert_eq!(stock["chartTypes"], serde_json::json!(["stockChart"]));
    assert_eq!(
        stock["rangeMarks"],
        serde_json::json!({ "highLow": true, "upDown": true })
    );
    assert!(stock["series"][0].get("plot").is_none());
    let line = parse("lineChart", "<c:hiLowLines/>");
    assert_eq!(
        line["rangeMarks"],
        serde_json::json!({ "highLow": true, "upDown": false })
    );
    assert!(parse("lineChart", "").get("rangeMarks").is_none());
}

#[test]
fn chart_data_table_flags_are_read() {
    let bytes = include_bytes!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../../fixtures/sheets/21-charts-combo-chartsheet.xlsx"
    ));
    let mut archive =
        ZipArchive::new(File::from(std::sync::Arc::<[u8]>::from(bytes.as_slice()))).unwrap();
    let xml = read_xml(&mut archive, "xl/charts/chart3.xml").unwrap();
    let parse = |input: &str| {
        serde_json::to_value(chart_metadata(
            &Document::parse(input).unwrap(),
            &ColorContext::default(),
            &mut |_| None,
        ))
        .unwrap()
    };
    let chart = parse(&xml);
    assert_eq!(
        chart["dataTable"],
        serde_json::json!({ "horzBorder": true, "vertBorder": true, "outline": true, "keys": true })
    );
    let partial = parse(
        &xml.replace(
            r#"<c:showVertBorder val="1"/>"#,
            r#"<c:showVertBorder val="0"/>"#,
        )
        .replace(r#"<c:showKeys val="1"/>"#, ""),
    );
    assert_eq!(partial["dataTable"]["vertBorder"], false);
    assert_eq!(partial["dataTable"]["keys"], false);
    let none = parse(&xml.replace(
        r#"<c:dTable><c:showHorzBorder val="1"/><c:showVertBorder val="1"/><c:showOutline val="1"/><c:showKeys val="1"/></c:dTable>"#,
        "",
    ));
    assert!(none.get("dataTable").is_none());
}
