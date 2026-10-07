// SPDX-License-Identifier: Apache-2.0
//! wasm-bindgen boundary. This module is instantiated only in a dedicated Worker.
use serde::Deserialize;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;
use xlsx_sidecar::{
    CellRange, WorkbookSessions, browser,
    recalc::{BrowserRecalcCache, RecalcEdit, RecalcRead},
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
    originals: HashMap<String, (String, Vec<u8>)>,
    recalc: BrowserRecalcCache,
}
#[wasm_bindgen]
impl XlsxEngine {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self {
            sessions: WorkbookSessions::new(),
            originals: HashMap::new(),
            recalc: BrowserRecalcCache::default(),
        }
    }
    pub fn open(
        &mut self,
        bytes: &[u8],
        name: &str,
        locale: &str,
        short_date_format: Option<String>,
    ) -> Result<JsValue, JsValue> {
        let metadata = self
            .sessions
            .open_bytes(bytes.to_vec(), name, locale, short_date_format.as_deref())
            .map_err(error)?;
        self.originals.insert(
            metadata.session_id.clone(),
            (name.to_owned(), bytes.to_vec()),
        );
        to_js(&metadata)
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
        let (name, bytes) = self
            .originals
            .get(session_id)
            .ok_or_else(|| error("Unknown workbook session"))?;
        to_js(
            &self
                .recalc
                .recalc(session_id, bytes, name, &edits, &reads)
                .map_err(error)?,
        )
    }
    pub fn close(&mut self, session_id: &str) -> Result<(), JsValue> {
        self.recalc.purge(session_id);
        self.originals.remove(session_id);
        self.sessions.close(session_id).map_err(error)
    }
    pub fn convert_workbook(&self, bytes: &[u8]) -> Result<Vec<u8>, JsValue> {
        xlsx_sidecar::convert::convert_to_xlsx_bytes(bytes).map_err(error)
    }
    pub fn archive_manifest(&self, bytes: &[u8]) -> Result<JsValue, JsValue> {
        to_js(&browser::manifest(bytes).map_err(error)?)
    }
    pub fn read_entries(&self, bytes: &[u8], names: JsValue) -> Result<JsValue, JsValue> {
        let names: Vec<String> = from_js(names)?;
        let entries = browser::read_entries(bytes, &names).map_err(error)?;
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
    pub fn scan_entries(
        &self,
        bytes: &[u8],
        names: JsValue,
        needle: &str,
    ) -> Result<JsValue, JsValue> {
        let names: Vec<String> = from_js(names)?;
        to_js(&browser::scan_entries(bytes, &names, needle).map_err(error)?)
    }
    pub fn save_archive(&self, bytes: &[u8], changes: JsValue) -> Result<Vec<u8>, JsValue> {
        #[derive(Deserialize)]
        struct Changes {
            #[serde(default)]
            replacements: Vec<browser::BytesEntry>,
            #[serde(default)]
            removals: Vec<String>,
            #[serde(default)]
            additions: Vec<browser::BytesEntry>,
        }
        let changes: Changes = from_js(changes)?;
        browser::save_archive(
            bytes,
            &changes.replacements,
            &changes.removals,
            &changes.additions,
        )
        .map_err(error)
    }
}
impl Default for XlsxEngine {
    fn default() -> Self {
        Self::new()
    }
}
