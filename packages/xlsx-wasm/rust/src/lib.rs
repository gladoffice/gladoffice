// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! wasm-bindgen boundary. This module is instantiated only in a dedicated Worker.
use serde::Deserialize;
use std::sync::Arc;
use wasm_bindgen::prelude::*;
use xlsx_sidecar::{
    CellRange, WorkbookSessions, browser,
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
    /// truncatedColumns }`, where `bytes` is the workbook package behind the session.
    pub fn open_csv(
        &mut self,
        csv: &[u8],
        skeleton: &[u8],
        name: &str,
        locale: &str,
        delimiter: Option<String>,
        short_date_format: Option<String>,
    ) -> Result<JsValue, JsValue> {
        let opened = self
            .sessions
            .open_csv(
                csv,
                Arc::<[u8]>::from(skeleton),
                name,
                delimiter.and_then(|text| text.chars().next()),
                locale,
                short_date_format.as_deref(),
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
        Ok(result.into())
    }
    pub fn read_range(
        &mut self,
        session_id: &str,
        sheet_id: &str,
        range: JsValue,
    ) -> Result<JsValue, JsValue> {
        let range: CellRange = from_js(range)?;
        to_js(
            &self
                .sessions
                .read_range(session_id, sheet_id, &range)
                .map_err(error)?,
        )
    }
    pub fn read_formula_cells(
        &mut self,
        session_id: &str,
        sheet_id: &str,
    ) -> Result<JsValue, JsValue> {
        to_js(
            &self
                .sessions
                .read_formula_cells(session_id, sheet_id)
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
                .recalc(session_id, bytes, name, &edits, &reads)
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
