// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::native::{decode_frame, encode_frame};

const GOLDEN: &str = include_str!("sheets_golden.json");
/// The day the golden file was written, as a sheet's serial number: its TODAY() cell holds
/// that day, while the native engine answers the day the test runs.
const GOLDEN_DAY: f64 = 46366.0;

/// A TODAY() cell: the golden file's day against a day near now (time zones apart).
fn today_cell(native: &Value, wasm: &Value) -> bool {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs() as f64;
    let today = now / 86_400.0 + 25_569.0;
    wasm["number"].as_f64() == Some(GOLDEN_DAY)
        && native["number"]
            .as_f64()
            .is_some_and(|day| (day - today).abs() < 2.0)
}

fn repo(path: &str) -> Vec<u8> {
    let root = concat!(env!("CARGO_MANIFEST_DIR"), "/../../../../");
    std::fs::read(format!("{root}{path}")).unwrap_or_else(|e| panic!("{path}: {e}"))
}

/// The hash the golden script writes for a byte result (sheets-native-golden.mjs `fnv`).
fn fnv(bytes: &[u8]) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in bytes {
        hash = (hash ^ u64::from(*byte)).wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

struct Answer {
    meta: Value,
    payload: Vec<u8>,
}
fn request(engine: &str, command: &str, args: Value, keep: Option<u64>, payload: &[u8]) -> Answer {
    let mut meta = json!({ "engine": engine, "command": command, "args": args });
    if let Some(keep) = keep {
        meta["keep"] = json!(keep);
    }
    let frame = call(&encode_frame(&meta, payload).unwrap()).unwrap();
    let (meta, payload) = decode_frame(&frame).unwrap();
    Answer {
        meta,
        payload: payload.to_vec(),
    }
}

/// An answer as the golden file spells it: bytes as their hash, shared texts and runs in
/// place, the session as a marker, every number a float (JSON does not say which).
fn normalize(value: &Value, answer: &Answer, session: &str) -> Value {
    match value {
        Value::Object(map) => {
            if let Some([start, len]) = map
                .get("$bytes")
                .and_then(Value::as_array)
                .map(Vec::as_slice)
            {
                let (start, len) = (
                    start.as_u64().unwrap() as usize,
                    len.as_u64().unwrap() as usize,
                );
                return json!({ "$hash": fnv(&answer.payload[start..start + len]), "length": len as f64 });
            }
            if let Some(index) = map.get("$text").and_then(Value::as_u64) {
                return answer.meta["texts"][index as usize].clone();
            }
            if let Some(index) = map.get("$rich").and_then(Value::as_u64) {
                return normalize(&answer.meta["rich"][index as usize], answer, session);
            }
            Value::Object(
                map.iter()
                    .map(|(k, v)| (k.clone(), normalize(v, answer, session)))
                    .collect(),
            )
        }
        Value::Array(items) => Value::Array(
            items
                .iter()
                .map(|v| normalize(v, answer, session))
                .collect(),
        ),
        Value::String(text) if text == session => json!("$session"),
        Value::Number(number) => json!(number.as_f64().unwrap()),
        other => other.clone(),
    }
}

fn floats(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            Value::Object(map.iter().map(|(k, v)| (k.clone(), floats(v))).collect())
        }
        Value::Array(items) => Value::Array(items.iter().map(floats).collect()),
        Value::Number(number) => json!(number.as_f64().unwrap()),
        other => other.clone(),
    }
}

/// The first path where two answers differ, for a readable failure.
fn first_difference(path: &str, a: &Value, b: &Value) -> Option<String> {
    match (a, b) {
        (Value::Object(_), Value::Object(_)) if today_cell(a, b) => None,
        (Value::Object(x), Value::Object(y)) => {
            for key in x.keys().chain(y.keys()) {
                let (u, v) = (
                    x.get(key).unwrap_or(&Value::Null),
                    y.get(key).unwrap_or(&Value::Null),
                );
                if let Some(found) = first_difference(&format!("{path}.{key}"), u, v) {
                    return Some(found);
                }
            }
            None
        }
        (Value::Array(x), Value::Array(y)) if x.len() == y.len() => {
            let found = x
                .iter()
                .zip(y)
                .enumerate()
                .find_map(|(i, (u, v))| first_difference(&format!("{path}[{i}]"), u, v));
            let sorted = |items: &[Value]| {
                let mut texts: Vec<String> = items.iter().map(Value::to_string).collect();
                texts.sort();
                texts
            };
            // A sheet's tables come in hash-map order: fixed in WASM (no random hash seed
            // there), random natively (native-compute.md, Sheets, Known differences).
            match found {
                Some(_) if path.ends_with(".tables") && sorted(x) == sorted(y) => None,
                found => found,
            }
        }
        _ if a == b => None,
        _ => Some(format!("{path}: native {a} ≠ wasm {b}")),
    }
}

#[test]
fn native_answers_match_the_wasm_engine_on_the_sheet_fixtures() {
    let golden: Vec<Value> = serde_json::from_str(GOLDEN).unwrap();
    assert!(golden.len() > 20, "the golden file covers the fixtures");
    let mut compared = 0;
    for workbook in &golden {
        let file = workbook["file"].as_str().unwrap();
        let bytes = repo(file);
        let engine = format!("golden {file}");
        let mut session = String::new();
        for step in workbook["steps"].as_array().unwrap() {
            let command = step["command"].as_str().unwrap();
            let mut payload: &[u8] = &[];
            let args: Vec<Value> = step["args"]
                .as_array()
                .unwrap()
                .iter()
                .map(|arg| match arg.as_str() {
                    Some("$file") => {
                        payload = &bytes;
                        json!({ "$bytes": [0, bytes.len()] })
                    }
                    Some("$session") => json!(session),
                    _ => arg.clone(),
                })
                .collect();
            let answer = request(&engine, command, Value::Array(args), None, payload);
            let context = format!("{file} {command}");
            assert_eq!(answer.meta["ok"], step["ok"], "{context}: {}", answer.meta);
            if step["ok"] == true {
                if command == "open" {
                    session = answer.meta["result"]["sessionId"]
                        .as_str()
                        .unwrap()
                        .to_string();
                }
                let native = normalize(&answer.meta["result"], &answer, &session);
                let wasm = floats(&step["result"]);
                if let Some(difference) = first_difference(&context, &native, &wasm) {
                    panic!("{difference}");
                }
            } else {
                assert_eq!(answer.meta["message"], step["message"], "{context}");
                assert_eq!(answer.meta["fatal"], false, "{context}");
            }
            compared += 1;
        }
        request(&engine, "dispose", json!([]), None, &[]);
    }
    assert!(compared > 300, "{compared} requests compared");
}

#[test]
fn a_held_archive_crosses_once_and_is_released() {
    let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
    let engine = "held";
    let held = json!({ "held": 1, "bytes": { "$bytes": [0, bytes.len()] } });
    let opened = request(
        engine,
        "open",
        json!([held, "a.xlsx", "en", null, false]),
        None,
        &bytes,
    );
    assert_eq!(opened.meta["ok"], true, "{}", opened.meta);
    let manifest = request(
        engine,
        "archiveManifest",
        json!([{ "held": 1 }, false]),
        None,
        &[],
    );
    assert_eq!(manifest.meta["ok"], true, "named by its handle alone");
    request(engine, "release", json!([1]), None, &[]);
    let gone = request(
        engine,
        "archiveManifest",
        json!([{ "held": 1 }, false]),
        None,
        &[],
    );
    assert_eq!(
        gone.meta["message"],
        "Spreadsheet archive 1 is no longer held"
    );
    assert_eq!(gone.meta["fatal"], false);
    request(engine, "dispose", json!([]), None, &[]);
}

#[test]
fn a_kept_result_is_held_under_its_handle() {
    let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
    let engine = "keep";
    let file = json!({ "$bytes": [0, bytes.len()] });
    let saved = request(
        engine,
        "saveArchive",
        json!([file, {}, false]),
        Some(7),
        &bytes,
    );
    assert_eq!(saved.payload, bytes, "a clean save is the original");
    let manifest = request(
        engine,
        "archiveManifest",
        json!([{ "held": 7 }, false]),
        None,
        &[],
    );
    assert_eq!(manifest.meta["ok"], true, "{}", manifest.meta);
    request(engine, "dispose", json!([]), None, &[]);
}

#[test]
fn engines_are_apart_and_dispose_drops_their_sessions() {
    let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
    let file = json!({ "$bytes": [0, bytes.len()] });
    let opened = request(
        "one",
        "open",
        json!([file, "a.xlsx", "en", null, false]),
        None,
        &bytes,
    );
    let session = opened.meta["result"]["sessionId"].clone();
    let sheet = opened.meta["result"]["sheets"][0]["id"].clone();
    let other = request(
        "two",
        "readFormulaCells",
        json!([session, sheet]),
        None,
        &[],
    );
    assert_eq!(
        other.meta["ok"], false,
        "another page's engine has no such session"
    );
    let own = request(
        "one",
        "readFormulaCells",
        json!([session, sheet]),
        None,
        &[],
    );
    assert_eq!(own.meta["ok"], true);
    request("one", "dispose", json!([]), None, &[]);
    let after = request(
        "one",
        "readFormulaCells",
        json!([session, sheet]),
        None,
        &[],
    );
    assert_eq!(after.meta["ok"], false);
    request("one", "dispose", json!([]), None, &[]);
    request("two", "dispose", json!([]), None, &[]);
}

#[test]
fn an_unknown_command_or_a_broken_frame_is_an_ordinary_error() {
    let answer = request("unknown", "planSave", json!([]), None, &[]);
    assert_eq!(answer.meta["message"], "Unknown spreadsheet worker command");
    assert_eq!(answer.meta["fatal"], false);
    request("unknown", "dispose", json!([]), None, &[]);
    assert!(call(&[1, 2]).is_err());
    let out_of_range =
        json!({ "engine": "x", "command": "archiveManifest", "args": [{ "$bytes": [0, 99] }] });
    let frame = call(&encode_frame(&out_of_range, &[1, 2, 3]).unwrap()).unwrap();
    assert_eq!(
        decode_frame(&frame).unwrap().0["message"],
        "Bytes out of range"
    );
    request("x", "dispose", json!([]), None, &[]);
}

#[test]
fn recalculation_formats_text_as_the_editor_does() {
    let bytes = repo("packages/xlsx-wasm/tests/fixture.xlsx");
    let file = json!({ "$bytes": [0, bytes.len()] });
    let opened = request(
        "text",
        "open",
        json!([file, "a.xlsx", "en", null, false]),
        None,
        &bytes,
    );
    let session = opened.meta["result"]["sessionId"].clone();
    let sheet = opened.meta["result"]["sheets"][0]["name"].clone();
    // IronCalc alone answers #VALUE! and "  /1" here (sheets_text.rs)
    let edits = json!([
        { "sheet": sheet, "row": 50, "column": 0, "input": "=TEXT(45000.75,\"£#,##0.00\")" },
        { "sheet": sheet, "row": 50, "column": 1, "input": "=TEXT(0.5,\"# ?/?\")" },
    ]);
    let range = json!({ "startRow": 50, "endRow": 50, "startColumn": 0, "endColumn": 1 });
    let reads = json!([{ "sheet": sheet, "range": range }]);
    let answer = request(
        "text",
        "recalcCells",
        json!([session, edits, reads]),
        None,
        &[],
    );
    let shown: Vec<&str> = answer.meta["result"]["cells"]
        .as_array()
        .unwrap()
        .iter()
        .map(|cell| cell["formatted"].as_str().unwrap())
        .collect();
    assert_eq!(shown, ["£45,000.75", " 1/2"]);
    request("text", "dispose", json!([]), None, &[]);
}

#[test]
fn a_sheets_tables_come_by_name() {
    let bytes = repo("fixtures/sheets/17-tables.xlsx");
    let file = json!({ "$bytes": [0, bytes.len()] });
    let opened = request(
        "tables",
        "open",
        json!([file, "t.xlsx", "en", null, false]),
        None,
        &bytes,
    );
    let names: Vec<&str> = opened.meta["result"]["sheets"][1]["tables"]
        .as_array()
        .unwrap()
        .iter()
        .map(|table| table["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["NoHeader", "StaffTbl", "Unstyled"]);
    request("tables", "dispose", json!([]), None, &[]);
}

#[test]
fn a_long_text_many_cells_share_crosses_once() {
    let text: Arc<str> = Arc::from("x".repeat(SHARED_TEXT));
    let cell = |column| CellRecord {
        row: 0,
        column,
        value: Some(CellValue::String(Arc::clone(&text))),
        formula: None,
        array_ref: None,
        style_index: None,
        rich: None,
    };
    let mut out = Out::default();
    let cells = cells_json((0..1000).map(cell).collect(), &mut out).unwrap();
    assert_eq!(out.texts.len(), 1);
    assert_eq!(cells[999]["value"], json!({ "$text": 0 }));
}

#[test]
fn native_sheets_are_offered_in_every_desktop_build() {
    assert_eq!(caps(), Value::Bool(true));
}

/// Open and first recalculation of a large workbook, the native half of the measurement in
/// native-compute.md (Sheets); scripts/sheets-native-bench.mjs is the WASM half. Run with
/// `SHEETS_BENCH=<file.xlsx> cargo test --release --lib native::sheets::tests::bench -- --ignored --nocapture`.
#[test]
#[ignore]
fn bench() {
    let path = std::env::var("SHEETS_BENCH").expect("SHEETS_BENCH names a workbook");
    let bytes = std::fs::read(&path).unwrap();
    let file = json!({ "$bytes": [0, bytes.len()] });
    for run in 1..=3 {
        let engine = format!("bench {run}");
        let start = std::time::Instant::now();
        let opened = request(
            &engine,
            "open",
            json!([file, "bench.xlsx", "en", null, false]),
            None,
            &bytes,
        );
        let open = start.elapsed();
        assert_eq!(opened.meta["ok"], true, "{}", opened.meta);
        let session = opened.meta["result"]["sessionId"].clone();
        let sheet = opened.meta["result"]["sheets"][0]["name"].clone();
        let range = json!({ "startRow": 0, "endRow": 19, "startColumn": 0, "endColumn": 9 });
        let edits = json!([{ "sheet": sheet, "row": 1, "column": 1, "input": "7" }]);
        let reads = json!([{ "sheet": sheet, "range": range }]);
        let start = std::time::Instant::now();
        let recalc = request(
            &engine,
            "recalcCells",
            json!([session, edits, reads]),
            None,
            &[],
        );
        let first = start.elapsed();
        assert_eq!(recalc.meta["ok"], true, "{}", recalc.meta);
        let edits = json!([{ "sheet": sheet, "row": 1, "column": 1, "input": "8" }]);
        let start = std::time::Instant::now();
        request(
            &engine,
            "recalcCells",
            json!([session, edits, reads]),
            None,
            &[],
        );
        let again = start.elapsed();
        println!(
            "native run {run}: open {:.0} ms, first recalc {:.0} ms, next recalc {:.0} ms",
            open.as_secs_f64() * 1e3,
            first.as_secs_f64() * 1e3,
            again.as_secs_f64() * 1e3
        );
        request(&engine, "dispose", json!([]), None, &[]);
    }
}
