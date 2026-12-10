// SPDX-License-Identifier: Apache-2.0
// The spreadsheet engine run natively (docs/spec/native-compute.md, Sheets): the engine
// worker's protocol (packages/xlsx-wasm/src/protocol.ts and host.ts) answered by the same
// Rust engine the WASM build wraps (packages/xlsx-wasm/rust/src/lib.rs), so both paths give
// the same results. The page's side is `@gladoffice/platform/native-sheets`.
use serde::Deserialize;
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{Arc, LazyLock, Mutex};
use tauri::ipc::{Request, Response};
use xlsx_sidecar::{
    browser,
    csv_import::CsvRegion,
    recalc::{RecalcCache, RecalcEdit, RecalcRead},
    CellRange, CellRecord, CellValue, RichRun, WorkbookSessions,
};

/// Offered in every desktop build: the engine runs in a child process
/// (`sheets_process`), so a panic, which aborts in release, ends only that engine.
pub fn caps() -> Value {
    Value::Bool(true)
}

/// One page's engine, as one worker holds it: its sessions, the recalculation models and
/// the archives the page holds here by handle.
#[derive(Default)]
struct Engine {
    sessions: WorkbookSessions,
    recalc: RecalcCache,
    archives: HashMap<u64, Arc<[u8]>>,
    /// the sessions in the 1904 date system, for TEXT (as the Sheets worker keeps them)
    date1904: std::collections::HashSet<String>,
}

/// The engines by the page's id for its client (a random UUID: several windows share
/// the process). Each has its own lock, so two clients run at once.
static ENGINES: LazyLock<Mutex<HashMap<String, Arc<Mutex<Engine>>>>> =
    LazyLock::new(Default::default);

#[derive(Deserialize)]
struct Call {
    engine: String,
    command: String,
    #[serde(default)]
    args: Vec<Value>,
    keep: Option<u64>,
}

/// The request's frame (`native::decode_frame`): the call as JSON, then the byte arrays it
/// names as `{"$bytes": [offset, length]}`. The call rides in the body, not the metadata
/// header: a recalculation's complete edit set can run to megabytes.
#[tauri::command]
pub async fn native_sheets_call(
    webview: tauri::Webview,
    request: Request<'_>,
) -> Result<Response, String> {
    let body = crate::body_bytes(request.body())
        .ok_or("The request has no body.")?
        .into_owned();
    let page = webview.label().to_string();
    tauri::async_runtime::spawn_blocking(move || super::sheets_process::call(&page, &body))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
}

/// Answers a frame with a frame: `{ ok: true, result, texts?, rich? }` or
/// `{ ok: false, message, fatal }`, then the result's byte arrays.
pub fn call(frame: &[u8]) -> Result<Vec<u8>, String> {
    let (meta, payload) = super::decode_frame(frame)?;
    let call: Call = serde_json::from_value(meta).map_err(|e| e.to_string())?;
    let engine = {
        let mut engines = ENGINES.lock().unwrap_or_else(|e| e.into_inner());
        if call.command == "dispose" {
            engines.remove(&call.engine);
            return super::encode_frame(&json!({ "ok": true, "result": null }), &[]);
        }
        Arc::clone(engines.entry(call.engine.clone()).or_default())
    };
    let mut out = Out::default();
    let answer = catch_unwind(AssertUnwindSafe(|| {
        let mut engine = engine.lock().unwrap_or_else(|e| e.into_inner());
        let result = dispatch(
            &mut engine,
            &call.command,
            &Args {
                values: &call.args,
                payload,
            },
            &mut out,
        )?;
        if let (Some(keep), [range]) = (call.keep, out.blobs.as_slice()) {
            engine
                .archives
                .insert(keep, Arc::from(&out.payload[range.clone()]));
        }
        Ok::<_, String>(result)
    }));
    let meta = match answer {
        Ok(Ok(result)) => {
            let mut meta = json!({ "ok": true, "result": result });
            if !out.texts.is_empty() {
                meta["texts"] = Value::Array(out.texts.drain(..).map(|(_, v)| v).collect());
            }
            if !out.rich.is_empty() {
                meta["rich"] = Value::Array(out.rich.drain(..).map(|(_, v)| v).collect());
            }
            meta
        }
        Ok(Err(message)) => json!({ "ok": false, "message": message, "fatal": false }),
        Err(panic) => {
            // a panic may leave the engine half-changed: it goes, as a trapped worker does
            ENGINES
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .remove(&call.engine);
            let message = panic
                .downcast_ref::<String>()
                .map(String::as_str)
                .or_else(|| panic.downcast_ref::<&str>().copied())
                .unwrap_or("The spreadsheet engine failed");
            return super::encode_frame(
                &json!({ "ok": false, "message": message, "fatal": true }),
                &[],
            );
        }
    };
    super::encode_frame(&meta, &out.payload)
}

/// The answer's byte arrays, and the long texts and rich runs its cells share.
#[derive(Default)]
struct Out {
    payload: Vec<u8>,
    blobs: Vec<std::ops::Range<usize>>,
    texts: Vec<(Arc<str>, Value)>,
    rich: Vec<(Arc<[RichRun]>, Value)>,
}
impl Out {
    fn bytes(&mut self, bytes: &[u8]) -> Value {
        let start = self.payload.len();
        self.payload.extend_from_slice(bytes);
        self.blobs.push(start..self.payload.len());
        json!({ "$bytes": [start, bytes.len()] })
    }
}

struct Args<'a> {
    values: &'a [Value],
    payload: &'a [u8],
}
impl Args<'_> {
    fn value(&self, index: usize) -> &Value {
        self.values.get(index).unwrap_or(&Value::Null)
    }
    fn str(&self, index: usize) -> Result<&str, String> {
        self.value(index)
            .as_str()
            .ok_or_else(|| format!("Argument {index} is not text"))
    }
    fn opt_str(&self, index: usize) -> Option<&str> {
        self.value(index).as_str()
    }
    fn flag(&self, index: usize) -> bool {
        self.value(index).as_bool().unwrap_or(false)
    }
    fn json<T: serde::de::DeserializeOwned>(&self, index: usize) -> Result<T, String> {
        T::deserialize(self.value(index)).map_err(|e| e.to_string())
    }
    fn blob<'v>(&'v self, value: &Value) -> Result<&'v [u8], String> {
        let at = value
            .get("$bytes")
            .and_then(Value::as_array)
            .ok_or("Expected bytes")?;
        let (start, len) = match at.as_slice() {
            [start, len] => (start.as_u64(), len.as_u64()),
            _ => (None, None),
        };
        let (start, len) = start.zip(len).ok_or("Expected bytes")?;
        let end = start.checked_add(len).ok_or("Bytes out of range")?;
        self.payload
            .get(start as usize..end as usize)
            .ok_or_else(|| "Bytes out of range".into())
    }
    /// An archive: bytes, or one the engine holds by handle (sent with its first naming).
    fn archive(&self, engine: &mut Engine, index: usize) -> Result<Arc<[u8]>, String> {
        let value = self.value(index);
        let Some(handle) = value.get("held").and_then(Value::as_u64) else {
            return Ok(Arc::from(self.blob(value)?));
        };
        if let Some(bytes) = value.get("bytes") {
            engine.archives.insert(handle, Arc::from(self.blob(bytes)?));
        }
        engine
            .archives
            .get(&handle)
            .cloned()
            .ok_or_else(|| format!("Spreadsheet archive {handle} is no longer held"))
    }
}

/// A sheet's tables by name. The engine lists them in its relationship map's hash order:
/// random per process natively (fixed in WASM, where the hash has no random seed, but no
/// more meaningful there). Table names are unique in a workbook.
fn tables_in_order(mut metadata: Value) -> Value {
    for sheet in metadata["sheets"].as_array_mut().into_iter().flatten() {
        if let Some(tables) = sheet["tables"].as_array_mut() {
            tables.sort_by(|a, b| a["name"].as_str().cmp(&b["name"].as_str()));
        }
    }
    metadata
}

fn to_json(value: &impl serde::Serialize) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

/// Texts at least this long are sent once per answer (host.ts `BOXED_TEXT`): a crafted file
/// of many cells naming one long shared string must not grow the answer by each mention.
const SHARED_TEXT: usize = 256;

/// Range cells; those naming one shared string share one `Arc` (lib.rs `cells_to_js`).
fn cells_json(cells: Vec<CellRecord>, out: &mut Out) -> Result<Value, String> {
    let mut texts: HashMap<*const u8, usize> = HashMap::new();
    let mut runs: HashMap<*const RichRun, usize> = HashMap::new();
    let mut list = Vec::with_capacity(cells.len());
    for mut cell in cells {
        let long = match cell.value.take() {
            Some(CellValue::String(text)) if text.len() >= SHARED_TEXT => Some(text),
            other => {
                cell.value = other;
                None
            }
        };
        let rich = cell.rich.take();
        let mut json = to_json(&cell)?;
        if let Some(text) = long {
            let index = *texts.entry(text.as_ptr()).or_insert_with(|| {
                out.texts
                    .push((Arc::clone(&text), Value::String(text.to_string())));
                out.texts.len() - 1
            });
            json["value"] = json!({ "$text": index });
        }
        if let Some(rich) = rich {
            let index = match runs.get(&rich.as_ptr()) {
                Some(index) => *index,
                None => {
                    out.rich.push((Arc::clone(&rich), to_json(&rich)?));
                    runs.insert(rich.as_ptr(), out.rich.len() - 1);
                    out.rich.len() - 1
                }
            };
            json["rich"] = json!({ "$rich": index });
        }
        list.push(json);
    }
    Ok(Value::Array(list))
}

#[derive(Deserialize)]
struct BytesArg {
    name: String,
    bytes: Value,
}
#[derive(Deserialize)]
struct PatchArg {
    start: u64,
    end: u64,
    bytes: Value,
}
#[derive(Deserialize)]
struct PartPatchArg {
    name: String,
    patches: Vec<PatchArg>,
}
#[derive(Deserialize)]
struct ChangesArg {
    #[serde(default)]
    replacements: Vec<BytesArg>,
    #[serde(default)]
    removals: Vec<String>,
    #[serde(default)]
    additions: Vec<BytesArg>,
    #[serde(default)]
    patches: Vec<PartPatchArg>,
}

fn entries(args: &Args, list: Vec<BytesArg>) -> Result<Vec<browser::BytesEntry>, String> {
    list.into_iter()
        .map(|entry| {
            Ok(browser::BytesEntry {
                bytes: args.blob(&entry.bytes)?.to_vec(),
                name: entry.name,
            })
        })
        .collect()
}

/// One protocol command, as `XlsxEngine`'s method of that name answers it.
fn dispatch(
    engine: &mut Engine,
    command: &str,
    args: &Args,
    out: &mut Out,
) -> Result<Value, String> {
    let fail = |e: xlsx_sidecar::SidecarError| e.to_string();
    Ok(match command {
        "prewarm" => Value::Null,
        // a call that keeps its engine busy (sheets_process tests)
        #[cfg(test)]
        "testBusy" => {
            std::thread::sleep(std::time::Duration::from_secs(30));
            Value::Null
        }
        "release" => {
            for handle in args.values.iter().filter_map(Value::as_u64) {
                engine.archives.remove(&handle);
            }
            Value::Null
        }
        "open" => {
            let bytes = args.archive(engine, 0)?;
            let opened = engine
                .sessions
                .open_package(
                    bytes,
                    args.str(1)?,
                    args.str(2)?,
                    args.opt_str(3),
                    args.flag(4),
                )
                .map_err(fail)?;
            let opened = tables_in_order(to_json(&opened)?);
            if opened["date1904"] == true {
                let session = opened["sessionId"].as_str().unwrap_or_default();
                engine.date1904.insert(session.to_string());
            }
            opened
        }
        "openCsv" => {
            let csv = args.archive(engine, 0)?;
            let skeleton = args.archive(engine, 1)?;
            let short_date = args.opt_str(5);
            let region = args
                .opt_str(6)
                .and_then(|marks| CsvRegion::new(marks, short_date));
            let opened = engine
                .sessions
                .open_csv(
                    &csv,
                    skeleton,
                    args.str(2)?,
                    args.opt_str(4).and_then(|text| text.chars().next()),
                    args.str(3)?,
                    short_date,
                    region.as_ref(),
                )
                .map_err(fail)?;
            let mut result = Map::new();
            result.insert(
                "metadata".into(),
                tables_in_order(to_json(&opened.metadata)?),
            );
            result.insert("bytes".into(), out.bytes(&opened.bytes));
            result.insert("truncatedRows".into(), json!(opened.truncated_rows as f64));
            result.insert("truncatedColumns".into(), json!(opened.truncated_columns));
            result.insert(
                "delimiter".into(),
                json!(opened.delimiter.delimiter.to_string()),
            );
            if let Some(alternative) = opened.delimiter.alternative {
                result.insert("alternative".into(), json!(alternative.to_string()));
            }
            if opened.delimiter.comma_decimals {
                result.insert("commaDecimals".into(), json!(true));
            }
            Value::Object(result)
        }
        "readRange" => {
            let range: CellRange = args.json(2)?;
            let mut result = engine
                .sessions
                .read_range(args.str(0)?, args.str(1)?, &range)
                .map_err(fail)?;
            let cells = std::mem::take(&mut result.cells);
            let mut json = to_json(&result)?;
            json["cells"] = cells_json(cells, out)?;
            json
        }
        "readFormulaCells" => to_json(
            &engine
                .sessions
                .read_formula_cells(args.str(0)?, args.str(1)?)
                .map_err(fail)?,
        )?,
        "readMedia" => to_json(
            &engine
                .sessions
                .read_media(args.str(0)?, args.str(1)?)
                .map_err(fail)?,
        )?,
        "recalcCells" => {
            let session = args.str(0)?;
            let edits: Vec<RecalcEdit> = args.json(1)?;
            let reads: Vec<RecalcRead> = args.json(2)?;
            // TEXT as the editor formats it (sheets_text.rs), as the Sheets worker installs
            super::sheets_text::install(engine.date1904.contains(session));
            let Engine {
                sessions, recalc, ..
            } = engine;
            let (bytes, name) = sessions.source(session).map_err(fail)?;
            to_json(
                &recalc
                    .recalc(session, bytes, name, &edits, &reads)
                    .map_err(fail)?,
            )?
        }
        "close" => {
            let session = args.str(0)?;
            engine.recalc.purge(session);
            engine.date1904.remove(session);
            engine.sessions.close(session).map_err(fail)?;
            Value::Null
        }
        "convertWorkbook" => {
            let bytes = args.archive(engine, 0)?;
            let converted = xlsx_sidecar::convert::convert_to_xlsx_bytes(&bytes).map_err(fail)?;
            out.bytes(&converted)
        }
        "archiveManifest" => {
            let bytes = args.archive(engine, 0)?;
            to_json(&browser::manifest(&bytes, args.flag(1)).map_err(fail)?)?
        }
        "readEntries" => {
            let bytes = args.archive(engine, 0)?;
            let names: Vec<String> = args.json(1)?;
            let read = browser::read_entries(&bytes, &names, args.flag(2)).map_err(fail)?;
            Value::Array(
                read.iter()
                    .map(|entry| json!({ "name": entry.name, "bytes": out.bytes(&entry.bytes) }))
                    .collect(),
            )
        }
        "readSheetRows" => {
            let bytes = args.archive(engine, 0)?;
            let rows: Vec<u32> = args.json(2)?;
            to_json(
                &browser::read_sheet_rows(&bytes, args.str(1)?, &rows, args.flag(3))
                    .map_err(fail)?,
            )?
        }
        "scanEntries" => {
            let bytes = args.archive(engine, 0)?;
            let names: Vec<String> = args.json(1)?;
            to_json(
                &browser::scan_entries(&bytes, &names, args.str(2)?, args.flag(3)).map_err(fail)?,
            )?
        }
        "arrayRanges" => {
            let bytes = args.archive(engine, 0)?;
            to_json(&browser::array_ranges(&bytes, args.str(1)?, args.flag(2)).map_err(fail)?)?
        }
        "saveArchive" => {
            let bytes = args.archive(engine, 0)?;
            let changes: ChangesArg = args.json(1)?;
            let patches = changes
                .patches
                .into_iter()
                .map(|part| {
                    let patches = part
                        .patches
                        .into_iter()
                        .map(|p| {
                            Ok(browser::BytePatch {
                                start: p.start,
                                end: p.end,
                                bytes: args.blob(&p.bytes)?.to_vec(),
                            })
                        })
                        .collect::<Result<_, String>>()?;
                    Ok(browser::PartPatch {
                        name: part.name,
                        patches,
                    })
                })
                .collect::<Result<Vec<_>, String>>()?;
            let saved = browser::save_archive_patched(
                &bytes,
                &entries(args, changes.replacements)?,
                &changes.removals,
                &entries(args, changes.additions)?,
                &patches,
                args.flag(2),
            )
            .map_err(fail)?;
            out.bytes(&saved)
        }
        _ => return Err("Unknown spreadsheet worker command".into()),
    })
}

#[cfg(test)]
#[path = "sheets_tests.rs"]
mod tests;
