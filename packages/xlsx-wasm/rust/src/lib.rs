// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! wasm-bindgen boundary. This module is instantiated only in a dedicated Worker.
use serde::Deserialize;
use std::collections::HashMap;
use std::sync::Arc;
use wasm_bindgen::prelude::*;
use xlsx_sidecar::{
    CellRange, CellRecord, CellValue, RichRun, WorkbookSessions, browser,
    recalc::{RecalcCache, RecalcEdit, RecalcRead},
};

fn error(value: impl std::fmt::Display) -> JsValue {
    js_sys::Error::new(&value.to_string()).into()
}
fn to_js(value: &impl serde::Serialize) -> Result<JsValue, JsValue> {
    value
        .serialize(
            &serde_wasm_bindgen::Serializer::new()
                .serialize_missing_as_null(true)
                .serialize_maps_as_objects(true),
        )
        .map_err(error)
}
/// Range cells for JS. Cells naming one shared string hold one `Arc` of its text and runs
/// (xlsx-engine `read_shared_strings`); they get one JS string and one runs array, so a
/// crafted file of many cells naming one long string crosses the boundary with it once.
/// Each cache entry keeps its `Arc`, so a freed address is never reused as a key.
fn cells_to_js(cells: Vec<CellRecord>) -> Result<JsValue, JsValue> {
    let mut texts: HashMap<*const u8, (Arc<str>, JsValue)> = HashMap::new();
    let mut runs: HashMap<*const RichRun, (Arc<[RichRun]>, JsValue)> = HashMap::new();
    let (value_key, rich_key) = (JsValue::from_str("value"), JsValue::from_str("rich"));
    let out = js_sys::Array::new_with_length(cells.len() as u32);
    for (index, mut cell) in cells.into_iter().enumerate() {
        let text = match cell.value.take() {
            Some(CellValue::String(text)) => Some(text),
            other => {
                cell.value = other;
                None
            }
        };
        let rich = cell.rich.take();
        let js = to_js(&cell)?;
        if let Some(text) = text {
            let (_, value) = texts
                .entry(text.as_ptr())
                .or_insert_with(|| (Arc::clone(&text), JsValue::from_str(&text)));
            js_sys::Reflect::set(&js, &value_key, value)?;
        }
        if let Some(rich) = rich {
            let key = rich.as_ptr();
            if !runs.contains_key(&key) {
                runs.insert(key, (Arc::clone(&rich), to_js(&rich)?));
            }
            js_sys::Reflect::set(&js, &rich_key, &runs[&key].1)?;
        }
        out.set(index as u32, js);
    }
    Ok(out.into())
}
fn from_js<T: serde::de::DeserializeOwned>(value: JsValue) -> Result<T, JsValue> {
    serde_wasm_bindgen::from_value(value).map_err(error)
}

#[wasm_bindgen]
pub struct XlsxEngine {
    sessions: WorkbookSessions,
    recalc: RecalcCache,
}
#[wasm_bindgen]
impl XlsxEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            sessions: WorkbookSessions::new(),
            recalc: RecalcCache::default(),
        }
    }
    pub fn open(
        &mut self,
        bytes: &[u8],
        name: &str,
        locale: &str,
        short_date_format: Option<String>,
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        // The session's one copy of the bytes also feeds recalculation.
        let metadata = self
            .sessions
            .open_package(
                Arc::<[u8]>::from(bytes),
                name,
                locale,
                short_date_format.as_deref(),
                generated.unwrap_or(false),
            )
            .map_err(error)?;
        to_js(&metadata)
    }
    /// A CSV (as UTF-8 text) opened as a one-sheet workbook built on `skeleton`, the
    /// blank package the page makes: `{ metadata, bytes, truncatedRows,
    /// truncatedColumns, delimiter, alternative? }`, where `bytes` is the workbook package
    /// behind the session.
    /// `region_marks` (the region's decimal and group separator) reads fields as that region
    /// writes them, with `short_date_format` as its date order.
    pub fn open_csv(
        &mut self,
        csv: &[u8],
        skeleton: &[u8],
        name: &str,
        locale: &str,
        delimiter: Option<String>,
        short_date_format: Option<String>,
        region_marks: Option<String>,
    ) -> Result<JsValue, JsValue> {
        let region = region_marks.and_then(|marks| {
            xlsx_sidecar::csv_import::CsvRegion::new(&marks, short_date_format.as_deref())
        });
        let opened = self
            .sessions
            .open_csv(
                csv,
                Arc::<[u8]>::from(skeleton),
                name,
                delimiter.and_then(|text| text.chars().next()),
                locale,
                short_date_format.as_deref(),
                region.as_ref(),
            )
            .map_err(error)?;
        let result = js_sys::Object::new();
        js_sys::Reflect::set(&result, &"metadata".into(), &to_js(&opened.metadata)?)?;
        js_sys::Reflect::set(
            &result,
            &"bytes".into(),
            &js_sys::Uint8Array::from(&*opened.bytes),
        )?;
        js_sys::Reflect::set(
            &result,
            &"truncatedRows".into(),
            &(opened.truncated_rows as f64).into(),
        )?;
        js_sys::Reflect::set(
            &result,
            &"truncatedColumns".into(),
            &opened.truncated_columns.into(),
        )?;
        // the delimiter rule's answer (spreadsheet.md, CSV delimiter): the split, and an
        // ambiguous file's other reading
        js_sys::Reflect::set(
            &result,
            &"delimiter".into(),
            &opened.delimiter.delimiter.to_string().into(),
        )?;
        if let Some(alternative) = opened.delimiter.alternative {
            js_sys::Reflect::set(
                &result,
                &"alternative".into(),
                &alternative.to_string().into(),
            )?;
        }
        if opened.delimiter.comma_decimals {
            js_sys::Reflect::set(&result, &"commaDecimals".into(), &true.into())?;
        }
        Ok(result.into())
    }
    pub fn read_range(
        &mut self,
        session_id: &str,
        sheet_id: &str,
        range: JsValue,
    ) -> Result<JsValue, JsValue> {
        let range: CellRange = from_js(range)?;
        let mut result = self
            .sessions
            .read_range(session_id, sheet_id, &range)
            .map_err(error)?;
        let cells = std::mem::take(&mut result.cells);
        let out = to_js(&result)?;
        js_sys::Reflect::set(&out, &"cells".into(), &cells_to_js(cells)?)?;
        Ok(out)
    }
    pub fn read_formula_cells(
        &mut self,
        session_id: &str,
        sheet_id: &str,
    ) -> Result<JsValue, JsValue> {
        to_js(
            &self
                .sessions
                .read_all_formula_cells(session_id, sheet_id)
                .map_err(error)?,
        )
    }
    pub fn read_media(&self, session_id: &str, visual_id: &str) -> Result<JsValue, JsValue> {
        to_js(
            &self
                .sessions
                .read_media(session_id, visual_id)
                .map_err(error)?,
        )
    }
    pub fn recalc_cells(
        &mut self,
        session_id: &str,
        edits: JsValue,
        reads: JsValue,
    ) -> Result<JsValue, JsValue> {
        let edits: Vec<RecalcEdit> = from_js(edits)?;
        let reads: Vec<RecalcRead> = from_js(reads)?;
        let (bytes, name) = self.sessions.source(session_id).map_err(error)?;
        to_js(
            &self
                .recalc
                .recalc(session_id, &bytes, &name, &edits, &reads)
                .map_err(error)?,
        )
    }
    pub fn close(&mut self, session_id: &str) -> Result<(), JsValue> {
        self.recalc.purge(session_id);
        self.sessions.close(session_id).map_err(error)
    }
    pub fn convert_workbook(&self, bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        xlsx_sidecar::convert::convert_to_xlsx_bytes(bytes).map_err(error)
    }
    pub fn archive_manifest(
        &self,
        bytes: &[u8],
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        to_js(&browser::manifest(bytes, generated.unwrap_or(false)).map_err(error)?)
    }
    pub fn read_entries(
        &self,
        bytes: &[u8],
        names: JsValue,
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        let names: Vec<String> = from_js(names)?;
        let entries =
            browser::read_entries(bytes, &names, generated.unwrap_or(false)).map_err(error)?;
        let result = js_sys::Array::new();
        for entry in entries {
            let item = js_sys::Object::new();
            js_sys::Reflect::set(&item, &"name".into(), &entry.name.into())?;
            js_sys::Reflect::set(
                &item,
                &"bytes".into(),
                &js_sys::Uint8Array::from(entry.bytes.as_slice()),
            )?;
            result.push(&item);
        }
        Ok(result.into())
    }
    pub fn read_sheet_rows(
        &self,
        bytes: &[u8],
        name: &str,
        rows: JsValue,
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        let rows: Vec<u32> = from_js(rows)?;
        to_js(
            &browser::read_sheet_rows(bytes, name, &rows, generated.unwrap_or(false))
                .map_err(error)?,
        )
    }
    pub fn scan_entries(
        &self,
        bytes: &[u8],
        names: JsValue,
        needle: &str,
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        let names: Vec<String> = from_js(names)?;
        to_js(
            &browser::scan_entries(bytes, &names, needle, generated.unwrap_or(false))
                .map_err(error)?,
        )
    }
    pub fn array_ranges(
        &self,
        bytes: &[u8],
        name: &str,
        generated: Option<bool>,
    ) -> Result<JsValue, JsValue> {
        to_js(&browser::array_ranges(bytes, name, generated.unwrap_or(false)).map_err(error)?)
    }
    pub fn save_archive(
        &self,
        bytes: &[u8],
        changes: JsValue,
        generated: Option<bool>,
    ) -> Result<Vec<u8>, JsValue> {
        #[derive(Deserialize)]
        struct Changes {
            #[serde(default)]
            replacements: Vec<browser::BytesEntry>,
            #[serde(default)]
            removals: Vec<String>,
            #[serde(default)]
            additions: Vec<browser::BytesEntry>,
            #[serde(default)]
            patches: Vec<browser::PartPatch>,
        }
        let changes: Changes = from_js(changes)?;
        browser::save_archive_patched(
            bytes,
            &changes.replacements,
            &changes.removals,
            &changes.additions,
            &changes.patches,
            generated.unwrap_or(false),
        )
        .map_err(error)
    }
}
impl Default for XlsxEngine {
    fn default() -> Self {
        Self::new()
    }
}

/// TEXT formats with `format(value, code)` (a number or a text; a text back, anything else
/// #VALUE!) from now on; none: IronCalc's own formatter.
#[wasm_bindgen]
pub fn set_text_format(format: Option<js_sys::Function>) {
    ironcalc_base::Model::set_text_format(format.map(|format| {
        Box::new(move |value: Result<f64, &str>, code: &str| {
            let value = match value {
                Ok(number) => JsValue::from_f64(number),
                Err(text) => JsValue::from_str(text),
            };
            format
                .call2(&JsValue::NULL, &value, &JsValue::from_str(code))
                .ok()?
                .as_string()
        }) as Box<dyn Fn(Result<f64, &str>, &str) -> Option<String>>
    }));
}
