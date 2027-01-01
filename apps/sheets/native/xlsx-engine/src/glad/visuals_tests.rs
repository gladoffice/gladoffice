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
        assert_eq!(
            series["trendlines"],
            serde_json::json!([{
                "kind": "linear",
                "equation": equation == Some("1"),
                "rSquared": squared == Some("1"),
            }])
        );
    }
}

#[test]
fn a_stock_chart_tells_its_kind_and_what_joins_its_series() {
    let plot = |plot: &str, marks: &str| {
        format!(
            r#"<c:{plot}><c:ser><c:idx val="0"/><c:val><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>3</c:v></c:pt></c:numLit></c:val></c:ser>{marks}</c:{plot}>"#
        )
    };
    let parse = |plots: &str| {
        let xml = format!(
            r#"<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea>{plots}</c:plotArea></c:chart></c:chartSpace>"#
        );
        serde_json::to_value(chart_metadata(
            &Document::parse(&xml).unwrap(),
            &ColorContext::default(),
            &mut |_| None,
        ))
        .unwrap()
    };
    let stock = parse(&plot("stockChart", "<c:hiLowLines/><c:upDownBars/>"));
    assert_eq!(stock["chartTypes"], serde_json::json!(["stockChart"]));
    let series = &stock["series"][0];
    assert_eq!(series["rangeMarks"]["highLow"], true);
    assert_eq!(series["rangeMarks"]["upDown"], true);
    assert!(series.get("plot").is_none());
    // each plot's marks are its own series' only
    let high_low = plot("lineChart", "<c:hiLowLines/>");
    let lines = parse(&format!("{high_low}{}{high_low}", plot("lineChart", "")));
    let marks = |index: usize| &lines["series"][index]["rangeMarks"];
    assert_eq!(marks(0)["highLow"], true);
    assert_eq!(marks(0)["upDown"], false);
    assert!(marks(1).is_null());
    assert_ne!(marks(0)["plot"], marks(2)["plot"]);
    // which plot the second value axis measures, whatever the order of the axes
    let axis = |id: &str, side: &str| {
        format!(r#"<c:valAx><c:axId val="{id}"/><c:axPos val="{side}"/></c:valAx>"#)
    };
    let (first, second) = (
        plot("lineChart", r#"<c:axId val="1"/><c:axId val="2"/>"#),
        plot("lineChart", r#"<c:axId val="3"/><c:axId val="4"/>"#),
    );
    let (left, right) = (axis("2", "l"), axis("4", "r"));
    for axes in [format!("{left}{right}"), format!("{right}{left}")] {
        let chart = parse(&format!("{first}{second}{axes}"));
        assert!(chart["series"][0].get("onSecondaryAxis").is_none());
        assert_eq!(chart["series"][1]["onSecondaryAxis"], true);
    }
    let alone = parse(&format!("{second}{right}"));
    assert!(alone["series"][0].get("onSecondaryAxis").is_none());
}

#[test]
fn error_bars_and_trendlines_are_read() {
    let series = |statistics: &str| {
        let xml = format!(
            r#"<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><c:chart><c:plotArea><c:lineChart><c:ser><c:idx val="0"/>{statistics}<c:val><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>3</c:v></c:pt></c:numLit></c:val></c:ser></c:lineChart></c:plotArea></c:chart></c:chartSpace>"#
        );
        let chart = chart_metadata(
            &Document::parse(&xml).unwrap(),
            &ColorContext::default(),
            &mut |_| None,
        );
        serde_json::to_value(&chart.series[0]).unwrap()
    };
    let bars = series(
        r#"<c:errBars><c:errDir val="x"/><c:errBarType val="minus"/><c:errValType val="percentage"/><c:noEndCap val="1"/><c:val val="5"/><c:spPr><a:ln><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill></a:ln></c:spPr></c:errBars>
        <c:errBars><c:errBarType val="both"/><c:errValType val="cust"/><c:plus><c:numRef><c:f>Sheet1!$C$2:$C$4</c:f><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>1</c:v></c:pt><c:pt idx="2"><c:v>2</c:v></c:pt></c:numCache></c:numRef></c:plus><c:minus><c:numLit><c:ptCount val="1"/><c:pt idx="0"><c:v>4</c:v></c:pt></c:numLit></c:minus></c:errBars>"#,
    );
    assert_eq!(
        bars["errorBars"],
        serde_json::json!([
            { "axis": "x", "side": "minus", "kind": "percentage", "value": 5.0, "endCap": false, "color": "#FF0000" },
            { "axis": "y", "side": "both", "kind": "cust", "endCap": true,
              "plus": [1.0, 0.0, 2.0], "plusRef": "Sheet1!$C$2:$C$4", "minus": [4.0] },
        ])
    );
    // a switch without its value is on
    for (cap, shown) in [("<c:noEndCap/>", false), (r#"<c:noEndCap val="0"/>"#, true)] {
        let bars = series(&format!("<c:errBars>{cap}</c:errBars>"));
        assert_eq!(bars["errorBars"][0]["endCap"], shown, "{cap}");
    }
    let lines = series(
        r#"<c:trendline><c:name>Fit</c:name><c:spPr><a:ln w="12700"><a:solidFill><a:srgbClr val="FF0000"/></a:solidFill><a:prstDash val="lgDash"/></a:ln></c:spPr><c:trendlineType val="poly"/><c:order val="3"/><c:forward val="0.5"/><c:intercept val="1.5"/><c:dispEq/></c:trendline>
        <c:trendline><c:trendlineType val="movingAvg"/><c:order val="2"/><c:period val="4"/><c:dispEq val="0"/></c:trendline>"#,
    );
    assert_eq!(
        lines["trendlines"],
        serde_json::json!([
            { "kind": "poly", "name": "Fit", "order": 3, "forward": 0.5, "intercept": 1.5,
              "rSquared": false, "equation": true, "color": "#FF0000", "width": 1.0, "dash": "lgDash" },
            { "kind": "movingAvg", "period": 4, "rSquared": false, "equation": false },
        ])
    );
    let none = series("");
    assert!(none.get("errorBars").is_none() && none.get("trendlines").is_none());
}

#[test]
fn a_bubble_chart_tells_the_sizes_of_its_points() {
    let xml = r#"<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart><c:plotArea><c:bubbleChart><c:ser><c:idx val="0"/><c:yVal><c:numLit><c:ptCount val="2"/><c:pt idx="0"><c:v>3</c:v></c:pt><c:pt idx="1"><c:v>4</c:v></c:pt></c:numLit></c:yVal><c:bubbleSize><c:numRef><c:f>Sheet1!$C$1:$C$2</c:f><c:numCache><c:ptCount val="2"/><c:pt idx="1"><c:v>9</c:v></c:pt></c:numCache></c:numRef></c:bubbleSize></c:ser><c:bubbleScale val="30"/><c:sizeRepresents val="w"/></c:bubbleChart></c:plotArea></c:chart></c:chartSpace>"#;
    let chart = chart_metadata(
        &Document::parse(xml).unwrap(),
        &ColorContext::default(),
        &mut |_| None,
    );
    let chart = serde_json::to_value(chart).unwrap();
    assert_eq!(chart["chartTypes"], serde_json::json!(["bubbleChart"]));
    let series = &chart["series"][0];
    assert_eq!(series["values"], serde_json::json!([3.0, 4.0]));
    assert_eq!(
        series["bubbles"],
        serde_json::json!({ "sizes": [0.0, 9.0], "sizesRef": "Sheet1!$C$1:$C$2", "scale": 30.0, "byWidth": true })
    );
    assert!(series.get("plot").is_none());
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
