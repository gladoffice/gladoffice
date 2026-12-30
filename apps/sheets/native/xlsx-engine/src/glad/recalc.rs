// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! IronCalc-backed formula recalculation with a session-resident model cache.
//!
//! The first request for a session loads the workbook bytes into IronCalc's
//! model; later requests reuse that model and only apply the edits that
//! changed, so a debounced keystroke pays evaluate() instead of a full
//! import. The cache rebuilds when the edit set shrinks (an undo must restore
//! file content the model no longer has). The caller stays fail-soft: a load
//! or evaluation error surfaces as a normal engine error and the renderer
//! keeps showing cached values.

use std::collections::{HashMap, HashSet};
use std::panic::{AssertUnwindSafe, catch_unwind};

use ironcalc::base::Model;
use ironcalc::base::types::CellType;
use serde::{Deserialize, Serialize};

use crate::{CellRange, SidecarError};

pub const MAX_RECALC_EDITS: usize = 10_000;
pub const MAX_RECALC_READ_CELLS: usize = 20_000;
/// Resident models are large (the whole workbook's cell graph); two cover
/// the active workbook plus one recently used neighbour.
const MAX_RESIDENT_MODELS: usize = 2;
/// Sources above this size (compressed bytes) count as heavy for the
/// residency rule in `evict_beyond_cap`.
const HEAVY_SOURCE_BYTES: u64 = 8_000_000;
const MAX_ROWS: u32 = 1_048_576;
const MAX_COLUMNS: u32 = 16_384;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecalcEdit {
    pub sheet: String,
    /// 0-based coordinates on the wire (IronCalc itself is 1-based).
    pub row: u32,
    pub column: u32,
    /// User input: `=SUM(A1:A3)`, `42`, `text`; empty clears.
    pub input: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecalcRead {
    pub sheet: String,
    pub range: CellRange,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecalcCell {
    pub sheet: String,
    pub row: u32,
    pub column: u32,
    /// Display string after evaluation (number formats applied).
    pub formatted: String,
    /// Raw numeric value when the cell evaluates to a number.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub number: Option<f64>,
    /// The logical value when the cell evaluates to TRUE or FALSE; `formatted`
    /// alone cannot tell it from text that spells one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub boolean: Option<bool>,
    /// The engine typed the result as an error (`#DIV/0!`), as opposed to a
    /// formula whose text result merely spells one (`="#N/A"`).
    pub is_error: bool,
    pub is_formula: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecalcResult {
    pub cells: Vec<RecalcCell>,
    /// True when a resident model served this request (no re-import).
    pub cached: bool,
}

type EditKey = (String, u32, u32);

struct ResidentModel {
    model: Model<'static>,
    /// Compressed source size, for the heavy-model rule.
    size: u64,
    /// Edits already in the model, keyed by cell; a request whose edit set no
    /// longer covers these keys forces a rebuild (only the file knows the
    /// original content of a reverted cell).
    applied: HashMap<EditKey, String>,
    last_used: u64,
}

/// Resident models keyed by workbook session id.
#[derive(Default)]
pub struct RecalcCache {
    entries: HashMap<String, ResidentModel>,
    tick: u64,
}

impl RecalcCache {
    pub fn new() -> Self {
        Self::default()
    }

    /// Drop the model of a session that closed.
    pub fn purge(&mut self, session_id: &str) {
        self.entries.remove(session_id);
    }

    /// Recalculates `bytes` (the session's workbook) with the complete
    /// pending edit set applied and returns the requested cells.
    pub fn recalc(
        &mut self,
        session_id: &str,
        bytes: &[u8],
        name: &str,
        edits: &[RecalcEdit],
        reads: &[RecalcRead],
    ) -> Result<RecalcResult, SidecarError> {
        validate_request(edits, reads)?;
        // Take the entry out while working on it: an error mid-apply leaves
        // the model in an unknown state, and a removed entry can never be
        // reused by the next request.
        // every cell the model holds an edit for is still in the edit set (one lookup each:
        // a scan of the edit list per key was quadratic in a large paste)
        let resident = self.entries.remove(session_id).filter(|entry| {
            let wanted: HashSet<(&str, u32, u32)> = edits
                .iter()
                .map(|edit| (edit.sheet.as_str(), edit.row, edit.column))
                .collect();
            entry
                .applied
                .keys()
                .all(|key| wanted.contains(&(key.0.as_str(), key.1, key.2)))
        });
        let cached = resident.is_some();
        // IronCalc can panic on input it does not expect. `load` refuses the
        // workbooks known to panic its importer; for the rest, unwinding
        // builds (native tests) contain the panic to this request, while the
        // WASM build aborts and the worker client restarts the worker.
        let (mut entry, cells) = catch_unwind(AssertUnwindSafe(|| {
            let entry = match resident {
                Some(entry) => entry,
                None => load(bytes, name)?,
            };
            ironcalc::base::formatter::dates::with_date_system(
                entry.model.workbook.settings.date1904,
                || run(entry, edits, reads),
            )
        }))
        .map_err(|_| SidecarError::Workbook(crate::glad::import_guard::UNPROCESSABLE.into()))??;
        self.tick += 1;
        entry.last_used = self.tick;
        self.entries.insert(session_id.to_owned(), entry);
        self.evict_beyond_cap();
        Ok(RecalcResult { cells, cached })
    }

    fn evict_beyond_cap(&mut self) {
        while self.entries.len() > MAX_RESIDENT_MODELS {
            let Some(oldest) = self
                .entries
                .iter()
                .min_by_key(|(_, entry)| entry.last_used)
                .map(|(key, _)| key.clone())
            else {
                return;
            };
            self.entries.remove(&oldest);
        }
        // Heavy sources import into models that dwarf everything else in the
        // process (a 31MB workbook's model holds ~1.2GB resident); keep at
        // most one of those — the most recently used.
        loop {
            let mut heavy: Vec<(String, u64)> = self
                .entries
                .iter()
                .filter(|(_, entry)| entry.size > HEAVY_SOURCE_BYTES)
                .map(|(key, entry)| (key.clone(), entry.last_used))
                .collect();
            if heavy.len() <= 1 {
                return;
            }
            heavy.sort_by_key(|(_, last_used)| *last_used);
            let Some((oldest, _)) = heavy.first() else {
                return;
            };
            self.entries.remove(&oldest.clone());
        }
    }
}

fn validate_request(edits: &[RecalcEdit], reads: &[RecalcRead]) -> Result<(), SidecarError> {
    if edits.len() > MAX_RECALC_EDITS {
        return Err(SidecarError::InvalidRequest(format!(
            "Too many recalc edits (limit {MAX_RECALC_EDITS})."
        )));
    }
    if edits
        .iter()
        .any(|edit| edit.row >= MAX_ROWS || edit.column >= MAX_COLUMNS)
    {
        return Err(SidecarError::InvalidRequest(
            "Recalc edit is outside the worksheet.".into(),
        ));
    }
    let mut read_cells = 0u64;
    for read in reads {
        let range = &read.range;
        if range.end_row < range.start_row
            || range.end_column < range.start_column
            || range.end_row >= MAX_ROWS as usize
            || range.end_column >= MAX_COLUMNS as usize
        {
            return Err(SidecarError::InvalidRequest("Invalid recalc range.".into()));
        }
        read_cells += (range.end_row - range.start_row + 1) as u64
            * (range.end_column - range.start_column + 1) as u64;
    }
    if read_cells > MAX_RECALC_READ_CELLS as u64 {
        return Err(SidecarError::InvalidRequest(format!(
            "Recalc read exceeds {MAX_RECALC_READ_CELLS} cells."
        )));
    }
    Ok(())
}

/// The zone TODAY and NOW count in: the computer's, UTC where the engine does not know it.
fn engine_zone(computer: Option<String>) -> String {
    computer
        .filter(|zone| ironcalc::base::get_all_timezones().contains(zone))
        .unwrap_or_else(|| "UTC".into())
}

fn load(bytes: &[u8], name: &str) -> Result<ResidentModel, SidecarError> {
    crate::glad::import_guard::check(bytes)?;
    let zone = engine_zone(iana_time_zone::get_timezone().ok());
    let workbook =
        ironcalc::import::load_from_xlsx_bytes(bytes, name, "en", &zone).map_err(|error| {
            SidecarError::Workbook(format!("Formula engine import failed: {error}"))
        })?;
    let mut model = Model::from_workbook(workbook, "en").map_err(SidecarError::Workbook)?;
    requote_bare_sheet_names(&mut model);
    pin_unparsable_formulas(&mut model);
    Ok(ResidentModel {
        model,
        size: bytes.len() as u64,
        applied: HashMap::new(),
        last_used: 0,
    })
}

fn run(
    mut entry: ResidentModel,
    edits: &[RecalcEdit],
    reads: &[RecalcRead],
) -> Result<(ResidentModel, Vec<RecalcCell>), SidecarError> {
    let mut dirty = false;
    for edit in edits {
        let key = (edit.sheet.clone(), edit.row, edit.column);
        if entry.applied.get(&key) == Some(&edit.input) {
            continue;
        }
        let sheet = sheet_index(&entry.model, &edit.sheet)?;
        entry
            .model
            .set_user_input(
                sheet,
                edit.row as i32 + 1,
                edit.column as i32 + 1,
                edit.input.clone(),
            )
            .map_err(|error| {
                SidecarError::Workbook(format!("Formula engine rejected an edit: {error}"))
            })?;
        entry.applied.insert(key, edit.input.clone());
        dirty = true;
    }
    if dirty || entry.last_used == 0 {
        entry.model.evaluate();
    }

    let mut cells = Vec::new();
    for read in reads {
        let sheet = sheet_index(&entry.model, &read.sheet)?;
        for row in read.range.start_row..=read.range.end_row {
            for column in read.range.start_column..=read.range.end_column {
                let row_1 = row as i32 + 1;
                let column_1 = column as i32 + 1;
                let formatted = entry
                    .model
                    .get_formatted_cell_value(sheet, row_1, column_1)
                    .unwrap_or_default();
                let formula = entry
                    .model
                    .get_cell_formula(sheet, row_1, column_1)
                    .ok()
                    .flatten();
                let is_formula = formula.is_some();
                if formatted.is_empty() && !is_formula {
                    continue;
                }
                // Known engine gaps where the file's cached value beats the
                // error: CELL("filename") is unimplemented (#175) and RATE's
                // Newton solver dies near -100% where Excel converges (#185).
                if formatted.starts_with('#') {
                    if let Some(text) = &formula {
                        let upper = text.to_uppercase();
                        if upper.contains("CELL(") && upper.contains("\"FILENAME\"") {
                            continue;
                        }
                        if formatted == "#NUM!" && upper.contains("RATE(") {
                            continue;
                        }
                    }
                }
                let number = raw_number(&entry.model, sheet, row_1, column_1);
                let boolean = raw_boolean(&entry.model, sheet, row_1, column_1);
                let is_error = matches!(
                    entry.model.get_cell_type(sheet, row_1, column_1),
                    Ok(CellType::ErrorValue)
                );
                cells.push(RecalcCell {
                    sheet: read.sheet.clone(),
                    row: row as u32,
                    column: column as u32,
                    formatted,
                    number,
                    boolean,
                    is_error,
                    is_formula,
                });
            }
        }
    }
    Ok((entry, cells))
}

/// IronCalc writes a sheet name that needs quoting without its quotes when it
/// converts an imported formula to R1C1: `name_needs_quoting`
/// (`expressions/utils`) lists only `()'$,;-+{}` and space, so a name holding
/// an `&` — `R&D`, `P&L` — slips through. The stored `R&D!R[-17]C[0]` never
/// parses again, and every reference to that sheet is lost along with
/// everything that depends on it.
///
/// Put the quotes back and re-parse. The text is the engine's own R1C1 and
/// the sheet is one of this workbook's, so this restores what the file said
/// rather than guessing at it: a formula is rewritten only when it already
/// failed to parse and only when the quoted form parses cleanly.
fn requote_bare_sheet_names(model: &mut Model) {
    use ironcalc::base::expressions::lexer::LexerMode;
    use ironcalc::base::expressions::parser::{Node, new_parser_english};
    use ironcalc::base::expressions::types::CellReferenceRC;

    let names: Vec<String> = model
        .workbook
        .worksheets
        .iter()
        .map(|worksheet| worksheet.name.clone())
        .collect();
    let mut parser = new_parser_english(
        names.clone(),
        model.workbook.get_defined_names_with_scope(),
        model.workbook.tables.clone(),
    );
    parser.set_lexer_mode(LexerMode::R1C1);

    for (sheet, worksheet) in model.workbook.worksheets.iter_mut().enumerate() {
        let Some(parsed) = model.parsed_formulas.get_mut(sheet) else {
            continue;
        };
        // Stored R1C1 is not tied to a cell, so the sheet is the whole
        // context — the same one `Model::parse_formulas` uses.
        let context = CellReferenceRC {
            sheet: worksheet.name.clone(),
            row: 1,
            column: 1,
        };
        for (index, formula) in worksheet.shared_formulas.iter_mut().enumerate() {
            if !matches!(parsed.get(index), Some(Node::ParseErrorKind { .. })) {
                continue;
            }
            let Some(quoted) = quote_bare_sheet_names(formula, &names) else {
                continue;
            };
            let node = parser.parse(&quoted, &context);
            if matches!(node, Node::ParseErrorKind { .. }) {
                continue;
            }
            parsed[index] = node;
            *formula = quoted;
        }
    }
}

/// Wraps every bare `Name!` reference to one of `names` in quotes, doubling
/// any `'` inside the name as Excel does. Returns None when there was nothing
/// to quote. Text literals and already-quoted names are copied through
/// untouched, so a formula that merely spells a sheet name inside a string is
/// left alone.
fn quote_bare_sheet_names(formula: &str, names: &[String]) -> Option<String> {
    let mut out = String::with_capacity(formula.len());
    let mut index = 0;
    let mut in_text = false;
    let mut in_quoted_name = false;
    let mut changed = false;
    while index < formula.len() {
        let Some(char) = formula[index..].chars().next() else {
            break;
        };
        if in_text || in_quoted_name {
            // A doubled quote toggles off and straight back on, which lands
            // in the same state an escape should leave us in.
            if char == '"' && in_text {
                in_text = false;
            } else if char == '\'' && in_quoted_name {
                in_quoted_name = false;
            }
            out.push(char);
            index += char.len_utf8();
            continue;
        }
        if char == '"' || char == '\'' {
            if char == '"' {
                in_text = true;
            } else {
                in_quoted_name = true;
            }
            out.push(char);
            index += char.len_utf8();
            continue;
        }
        // Longest wins: "R&D" must not shadow "R&D Notes".
        let matched = names
            .iter()
            .filter(|name| !name.is_empty() && formula[index..].starts_with(&format!("{name}!")))
            .max_by_key(|name| name.len());
        if let Some(name) = matched
            && !continues_a_sheet_name(&formula[..index])
        {
            out.push('\'');
            out.push_str(&name.replace('\'', "''"));
            out.push_str("'!");
            index += name.len() + 1;
            changed = true;
            continue;
        }
        out.push(char);
        index += char.len_utf8();
    }
    changed.then_some(out)
}

enum PinnedValue {
    Number(f64),
    Text(String),
    Bool(bool),
}

/// IronCalc cannot parse external-workbook references (`[1]Sheet1!A1`):
/// such a formula evaluates to #ERROR! and the error cascades through every
/// dependent. Excel keeps the cached values when the linked workbook is
/// unreachable, so pin those cells to the value the file carries and let the
/// dependents compute against it. The renderer never sees the cell as a
/// formula afterwards, so its own cached copy stays on screen.
///
/// A formula still naming a sheet of *this* workbook after
/// `requote_bare_sheet_names` has had its turn is excluded: the data is in
/// the file, so a parse failure there is an engine gap, not an unreachable
/// source, and the cached value is not an answer — a file written without
/// cached values (openpyxl writes an empty `<v/>`) imports as zero, which
/// would pin a number nobody computed. Those cells keep their #ERROR!,
/// which the renderer already declines to display.
fn pin_unparsable_formulas(model: &mut Model) {
    use ironcalc::base::expressions::parser::Node;
    use ironcalc::base::types::Cell;
    let names: Vec<String> = model
        .workbook
        .worksheets
        .iter()
        .map(|worksheet| worksheet.name.clone())
        .collect();
    let mut pins = Vec::new();
    for (sheet, worksheet) in model.workbook.worksheets.iter().enumerate() {
        let Some(parsed) = model.parsed_formulas.get(sheet) else {
            continue;
        };
        for (row, columns) in &worksheet.sheet_data {
            for (column, cell) in columns {
                let (formula, value) = match cell {
                    Cell::CellFormulaNumber { f, v, .. } => (*f, PinnedValue::Number(*v)),
                    Cell::CellFormulaString { f, v, .. } => (*f, PinnedValue::Text(v.clone())),
                    Cell::CellFormulaBoolean { f, v, .. } => (*f, PinnedValue::Bool(*v)),
                    _ => continue,
                };
                if !matches!(
                    parsed.get(formula as usize),
                    Some(Node::ParseErrorKind { .. })
                ) {
                    continue;
                }
                let text = worksheet
                    .shared_formulas
                    .get(formula as usize)
                    .map(String::as_str)
                    .unwrap_or_default();
                if references_a_sheet_of_this_workbook(text, &names) {
                    continue;
                }
                pins.push((sheet as u32, *row, *column, value));
            }
        }
    }
    for (sheet, row, column, value) in pins {
        // A pin that fails leaves the cell as it was: #ERROR! on that cell,
        // which the renderer already declines to display.
        let _ = match value {
            PinnedValue::Number(number) => {
                model.update_cell_with_number(sheet, row, column, number)
            }
            PinnedValue::Text(text) => model.update_cell_with_text(sheet, row, column, &text),
            PinnedValue::Bool(flag) => model.update_cell_with_bool(sheet, row, column, flag),
        };
    }
}

/// True when the formula text carries a bare `Name!` reference to one of the
/// workbook's own sheets. The prefix test rejects the external-workbook forms
/// (`[1]Sheet1!A1`, `'[1]Sheet1'!A1`) and any longer name that merely ends in
/// this one.
fn references_a_sheet_of_this_workbook(formula: &str, names: &[String]) -> bool {
    let code = blank_text_literals(formula);
    names.iter().any(|name| {
        !name.is_empty()
            && code
                .match_indices(&format!("{name}!"))
                .any(|(at, _)| at == 0 || !continues_a_sheet_name(&code[..at]))
    })
}

/// The formula with every `"..."` literal replaced by spaces of the same byte
/// length, so a sheet name mentioned inside text does not count as a reference
/// and byte offsets still line up with the original.
fn blank_text_literals(formula: &str) -> String {
    let mut out = String::with_capacity(formula.len());
    let mut in_text = false;
    for char in formula.chars() {
        if char == '"' {
            in_text = !in_text;
            out.push(char);
        } else if in_text {
            out.extend(std::iter::repeat_n(' ', char.len_utf8()));
        } else {
            out.push(char);
        }
    }
    out
}

fn continues_a_sheet_name(before: &str) -> bool {
    match before.chars().next_back() {
        // ']' closes an external-workbook index, '\'' closes a quoted name
        // (which parses fine and never reaches here), '!' a 3-D range.
        Some(']') | Some('\'') | Some('!') => true,
        Some(char) => char.is_alphanumeric() || char == '_' || char == '.',
        None => false,
    }
}

fn sheet_index(model: &Model, name: &str) -> Result<u32, SidecarError> {
    model
        .workbook
        .worksheets
        .iter()
        .position(|worksheet| worksheet.name == name)
        .map(|index| index as u32)
        .ok_or_else(|| SidecarError::InvalidRequest(format!("Unknown sheet: {name}")))
}

fn raw_number(model: &Model, sheet: u32, row: i32, column: i32) -> Option<f64> {
    use ironcalc::base::cell::CellValue;
    match model.get_cell_value_by_index(sheet, row, column) {
        Ok(CellValue::Number(value)) => Some(value),
        _ => None,
    }
}

fn raw_boolean(model: &Model, sheet: u32, row: i32, column: i32) -> Option<bool> {
    use ironcalc::base::cell::CellValue;
    match model.get_cell_value_by_index(sheet, row, column) {
        Ok(CellValue::Boolean(value)) => Some(value),
        _ => None,
    }
}

#[cfg(test)]
#[path = "recalc_tests.rs"]
mod tests;
