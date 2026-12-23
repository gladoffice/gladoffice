// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
use crate::source_file::SourceFile as File;
use std::collections::{HashMap, HashSet};
use std::io::{BufReader, Read, Write};
use std::sync::Arc;

use quick_xml::Reader;
use quick_xml::events::{BytesStart, Event};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use zip::ZipArchive;

pub mod archive;
pub mod browser;
pub mod convert;
mod convert_formula;
pub mod csv_import;
mod import_guard;
pub mod recalc;
mod richdata;
mod shared_formulas;
mod source_file;
mod visuals;

#[cfg(test)]
mod browser_tests;
mod cell_images;
#[cfg(test)]
mod csv_import_tests;
mod refs;
mod sparklines;
mod table_styles;
#[cfg(test)]
mod tests;
mod types;
mod workbook;
mod worksheet;
mod xls_arrays;
mod xml_util;

use cell_images::*;
use refs::*;
use sparklines::*;
use table_styles::*;
pub use types::*;
use workbook::*;
use worksheet::*;
use xml_util::*;

pub use visuals::{CellStyle, MediaResult, ThemeFonts, VisualObject};
use visuals::{ColorContext, SheetVisualSource, SourceFormats};

const CHUNK_ROW_COUNT: usize = 256;
const MAX_RANGE_CELLS: usize = 100_000;
const MAX_FORMULA_CELLS: usize = 100_000;

#[derive(Debug, Default)]
struct ChunkData {
    cells: Vec<CellRecord>,
    rows: Vec<RowProperty>,
}

#[derive(Debug)]
pub enum SidecarError {
    InvalidRequest(String),
    Io(String),
    Workbook(String),
}

impl std::fmt::Display for SidecarError {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::InvalidRequest(message) | Self::Io(message) | Self::Workbook(message) => {
                formatter.write_str(message)
            }
        }
    }
}

impl std::error::Error for SidecarError {}

impl From<std::io::Error> for SidecarError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error.to_string())
    }
}

impl From<zip::result::ZipError> for SidecarError {
    fn from(error: zip::result::ZipError) -> Self {
        Self::Workbook(error.to_string())
    }
}

impl From<quick_xml::Error> for SidecarError {
    fn from(error: quick_xml::Error) -> Self {
        Self::Workbook(error.to_string())
    }
}

pub struct WorkbookSessions {
    sessions: HashMap<String, WorkbookSession>,
}

impl WorkbookSessions {
    pub fn new() -> Self {
        Self {
            sessions: HashMap::new(),
        }
    }

    /// Opens a workbook from its bytes. The session keeps this one copy of
    /// the bytes (recalculation imports the same copy) and indexes each
    /// worksheet in memory on its first read.
    pub fn open_bytes(
        &mut self,
        bytes: impl Into<Arc<[u8]>>,
        name: &str,
        locale: &str,
        short_date_format: Option<&str>,
    ) -> Result<WorkbookMetadata, SidecarError> {
        self.open_package(bytes.into(), name, locale, short_date_format, false)
    }

    /// The intermediate workbook of a split save has already passed the session's input checks.
    pub fn open_package(
        &mut self,
        source_bytes: Arc<[u8]>,
        name: &str,
        locale: &str,
        short_date_format: Option<&str>,
        generated: bool,
    ) -> Result<WorkbookMetadata, SidecarError> {
        let (mut archive, worksheet_metadata) =
            browser::open_archive(Arc::clone(&source_bytes), generated)?;
        let name = name.to_owned();
        let entry_count = archive.len();
        let mut color_context = visuals::read_theme_palette(&mut archive)?;
        visuals::read_indexed_palette(&mut archive, &mut color_context)?;
        let theme_colors = color_context.palette_hex();
        let theme_fonts = visuals::read_theme_fonts(&mut archive)?;
        let shared_strings = Arc::new(read_shared_strings(&mut archive, &color_context)?);
        let (declarations, workbook_protection, active_tab, date_1904) =
            read_sheet_declarations(&mut archive)?;
        let relationships = read_workbook_relationships(&mut archive)?;
        let (styles, dxf_styles, normal_font_name) = visuals::read_styles(
            &mut archive,
            &color_context,
            theme_fonts.as_ref(),
            locale,
            short_date_format,
        )?;
        let custom_table_styles = read_custom_table_styles(&mut archive, &dxf_styles);
        let rich_value_images = richdata::read_rich_value_images(&mut archive);
        let wps_cell_images = read_wps_cell_images(&mut archive);
        let mut cell_image_count = 0usize;
        let mut sheets = Vec::with_capacity(declarations.len());
        let mut runtimes = Vec::with_capacity(declarations.len());
        let mut visual_sources = Vec::with_capacity(declarations.len());
        let mut sheet_names = Vec::with_capacity(declarations.len());

        for declaration in declarations {
            let (target, chart_sheet) = relationships
                .get(&declaration.relationship_id)
                .ok_or_else(|| {
                    SidecarError::Workbook(format!(
                        "Missing worksheet relationship {}.",
                        declaration.relationship_id
                    ))
                })?;
            let worksheet_path = normalize_worksheet_path(target)?;
            let entry = zip_entry(&mut archive, &worksheet_path)?;
            let source_xml_bytes = entry.size();
            let metadata = worksheet_metadata.get(entry.name()?.as_ref());
            drop(entry);
            let dimensions =
                read_sheet_dimensions(&mut archive, &worksheet_path, &color_context, metadata)?;
            let tables = read_sheet_tables(
                &mut archive,
                &worksheet_path,
                &color_context,
                &custom_table_styles,
            )?;
            let comments = visuals::read_comments(&mut archive, &worksheet_path)?
                .into_iter()
                .filter_map(|(reference, author, text)| {
                    let anchor = reference.split(':').next().unwrap_or(&reference);
                    let (row, column) = parse_address(&anchor.replace('$', "")).ok()?;
                    Some(CommentInfo {
                        row,
                        column,
                        author,
                        text,
                    })
                })
                .collect();
            let sparklines = read_sheet_sparklines(&mut archive, &worksheet_path, metadata)?;
            let cell_images = read_sheet_cell_images(
                &mut archive,
                &worksheet_path,
                &rich_value_images,
                &wps_cell_images,
                &mut cell_image_count,
            )?;
            let pivot_infos = visuals::read_pivot_tables(&mut archive, &worksheet_path)?;
            let pivot_ranges = pivot_infos
                .iter()
                .filter_map(|info| parse_range_reference(&info.output_ref))
                .collect();
            let pivot_tables = pivot_infos
                .into_iter()
                .map(|info| {
                    let mut palette =
                        pivot_style_palette(info.style_name.as_deref(), &color_context);
                    if !info.show_row_stripes {
                        palette.stripe_fill = None;
                        palette.second_row_stripe_fill = None;
                    }
                    if !info.show_col_stripes {
                        palette.column_stripe_fill = None;
                        palette.second_column_stripe_fill = None;
                    }
                    PivotTableInfo {
                        palette,
                        styled: info
                            .style_name
                            .as_deref()
                            .is_some_and(|name| !name.is_empty()),
                        path: info.path,
                        cache_path: info.cache_path,
                        output_ref: info.output_ref,
                        first_data_row: info.first_data_row,
                        first_data_col: info.first_data_col,
                        row_grand_totals: info.row_grand_totals,
                        row_kinds: info.row_kinds,
                    }
                })
                .collect();
            let id = format!("sheet-{}", declaration.sheet_id);
            // A table may extend past the last written cell (a header-only
            // sheet whose table spans empty data rows); its banding and
            // frame still render there, so the grid must reach it.
            let (mut row_count, mut column_count) = (dimensions.row_count, dimensions.column_count);
            for table in &tables {
                row_count = row_count.max(table.range.end_row + 1);
                column_count = column_count.max(table.range.end_column + 1);
            }
            sheet_names.push((declaration.name.clone(), worksheet_path.clone()));
            sheets.push(SheetMetadata {
                id: id.clone(),
                name: declaration.name,
                chart_sheet: *chart_sheet,
                row_count,
                column_count,
                source_xml_bytes,
                column_widths: dimensions.column_widths,
                default_row_height: dimensions.default_row_height,
                default_row_height_fixed: dimensions.default_row_height_fixed,
                default_column_width: dimensions.default_column_width,
                base_column_width: dimensions.base_column_width,
                freeze: dimensions.freeze,
                hidden: declaration.hidden,
                tab_color: dimensions.tab_color,
                show_grid_lines: dimensions.show_grid_lines,
                show_formulas: dimensions.show_formulas,
                show_row_col_headers: dimensions.show_row_col_headers,
                right_to_left: dimensions.right_to_left,
                zoom_scale: dimensions.zoom_scale,
                tables,
                comments,
                pivot_ranges,
                pivot_tables,
                sparklines,
                print_area: None,
                print_titles: None,
                has_scoped_defined_names: false,
                cell_images,
            });
            visual_sources.push(SheetVisualSource {
                sheet_id: id,
                worksheet_path: worksheet_path.clone(),
            });
            runtimes.push(SheetRuntime::new(worksheet_path));
        }
        if sheets.is_empty() {
            return Err(SidecarError::Workbook(
                "Workbook contains no readable worksheets.".into(),
            ));
        }
        // Value-less cells are kept when their xf paints something visible
        // (fill/border) or differs from the default xf in number format,
        // font or alignment — formatting a user's future input inherits (#169).
        let default_style = styles.first().cloned().unwrap_or_default();
        let styled_xfs: Arc<Vec<bool>> = Arc::new(
            styles
                .iter()
                .map(|style| style.styles_blank_cell(&default_style))
                .collect(),
        );
        let mut source_formats = SourceFormats::new(sheet_names, &styles);
        let visual_objects = visuals::read_visual_objects(
            &mut archive,
            &visual_sources,
            &color_context,
            &mut source_formats,
            &worksheet_metadata,
        )?;
        let (defined_names, print_names, scoped_sheets) = read_defined_names(&mut archive)?;
        for (sheet_index, sheet) in sheets.iter_mut().enumerate() {
            if let Some(names) = print_names.get(&sheet_index) {
                sheet.print_area = names.area.clone();
                sheet.print_titles = names.titles.clone();
            }
            sheet.has_scoped_defined_names = scoped_sheets.contains(&sheet_index);
        }

        let session_id = Uuid::new_v4().to_string();
        self.sessions.insert(
            session_id.clone(),
            WorkbookSession {
                source_bytes,
                name: name.clone(),
                sheets: sheets.clone(),
                runtimes,
                shared_strings,
                styled_xfs,
                color_context: Arc::new(color_context),
                visuals: visual_objects.clone(),
                date_1904,
            },
        );
        Ok(WorkbookMetadata {
            session_id,
            name,
            entry_count,
            sheets,
            active_tab,
            styles,
            dxf_styles,
            visuals: visual_objects,
            defined_names,
            theme_colors,
            theme_fonts,
            normal_font_name,
            workbook_protection,
            date1904: date_1904,
            short_date_format: short_date_format.map(ToOwned::to_owned),
        })
    }

    pub fn read_range(
        &mut self,
        session_id: &str,
        sheet_id: &str,
        range: &CellRange,
    ) -> Result<RangeResult, SidecarError> {
        let session = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))?;
        let sheet_index = session
            .sheets
            .iter()
            .position(|sheet| sheet.id == sheet_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown worksheet.".into()))?;
        range.validate(&session.sheets[sheet_index])?;
        session.ensure_parser(sheet_index)?;
        session.read_range(sheet_index, range)
    }

    pub fn read_formula_cells(
        &mut self,
        session_id: &str,
        sheet_id: &str,
    ) -> Result<FormulaCellsResult, SidecarError> {
        let session = self
            .sessions
            .get_mut(session_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))?;
        let sheet_index = session
            .sheets
            .iter()
            .position(|sheet| sheet.id == sheet_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown worksheet.".into()))?;
        session.ensure_parser(sheet_index)?;
        session.read_formula_cells(sheet_index)
    }

    /// The workbook bytes and file name behind a session.
    pub fn source(&self, session_id: &str) -> Result<(&[u8], &str), SidecarError> {
        self.sessions
            .get(session_id)
            .map(|session| (&*session.source_bytes, session.name.as_str()))
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))
    }

    pub fn close(&mut self, session_id: &str) -> Result<(), SidecarError> {
        self.sessions
            .remove(session_id)
            .map(drop)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))
    }

    pub fn read_media(
        &self,
        session_id: &str,
        visual_id: &str,
    ) -> Result<MediaResult, SidecarError> {
        let session = self
            .sessions
            .get(session_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))?;
        let media_path = session
            .visuals
            .iter()
            .find(|visual| visual.id == visual_id)
            .and_then(|visual| {
                visual
                    .media_path
                    .as_deref()
                    .or(visual.fill_media_path.as_deref())
            })
            .or_else(|| {
                session
                    .sheets
                    .iter()
                    .flat_map(|sheet| sheet.cell_images.iter())
                    .find(|image| image.id == visual_id)
                    .map(|image| image.media_path.as_str())
            })
            .map(str::to_owned)
            .or_else(|| session.header_footer_picture_path(visual_id))
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook image.".into()))?;
        let mut archive = ZipArchive::new(session.source())?;
        visuals::read_media(&mut archive, &media_path)
    }
}

impl Default for WorkbookSessions {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
impl WorkbookSessions {
    /// Test shorthand: opens a fixture file in the engine's default locale.
    fn open(&mut self, path: &std::path::Path) -> Result<WorkbookMetadata, SidecarError> {
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or("workbook.xlsx");
        self.open_bytes(std::fs::read(path)?, name, "zh", None)
    }
}

struct WorkbookSession {
    source_bytes: Arc<[u8]>,
    name: String,
    sheets: Vec<SheetMetadata>,
    runtimes: Vec<SheetRuntime>,
    shared_strings: Arc<Vec<SharedString>>,
    styled_xfs: Arc<Vec<bool>>,
    color_context: Arc<ColorContext>,
    visuals: Vec<VisualObject>,
    date_1904: bool,
}

impl WorkbookSession {
    fn source(&self) -> File {
        File::new(Arc::clone(&self.source_bytes))
    }

    /// Media path behind a header/footer picture id (`&G` slots live on the
    /// indexed sheet state, so only indexed sheets can resolve one).
    fn header_footer_picture_path(&self, picture_id: &str) -> Option<String> {
        self.runtimes.iter().find_map(|runtime| {
            runtime
                .index
                .page_setup
                .as_ref()?
                .header_footer_pictures
                .iter()
                .find(|picture| picture.id == picture_id)
                .map(|picture| picture.media_path.clone())
        })
    }

    /// Indexes a worksheet on its first read; later reads use the index.
    fn ensure_parser(&mut self, sheet_index: usize) -> Result<(), SidecarError> {
        if self.runtimes[sheet_index].index.complete {
            return Ok(());
        }
        let mut archive = ZipArchive::new(self.source())?;
        // The capped overlay list is the single source of truth: only cells
        // that actually got a picture record lose their cached error.
        let rich_image_cells = self.sheets[sheet_index]
            .cell_images
            .iter()
            .map(|image| (image.row, image.column))
            .collect();
        let runtime = &mut self.runtimes[sheet_index];
        runtime.index = SheetIndex::default();
        let result = index_worksheet(
            &mut archive,
            &runtime.worksheet_path,
            sheet_index,
            &self.shared_strings,
            &self.styled_xfs,
            &self.color_context,
            &rich_image_cells,
            self.date_1904,
            &mut runtime.index,
        );
        match &result {
            Ok(()) => runtime.index.complete = true,
            Err(error) => runtime.index.error = Some(error.to_string()),
        }
        result
    }

    fn read_range(
        &self,
        sheet_index: usize,
        range: &CellRange,
    ) -> Result<RangeResult, SidecarError> {
        let index = &self.runtimes[sheet_index].index;
        if let Some(error) = &index.error {
            return Err(SidecarError::Workbook(error.clone()));
        }
        let indexed_through_row = index.indexed_through_row;
        let indexing_complete = index.complete;
        let merges = index
            .merges
            .iter()
            .filter(|merge| {
                merge.start_row <= range.end_row
                    && merge.end_row >= range.start_row
                    && merge.start_column <= range.end_column
                    && merge.end_column >= range.start_column
            })
            .copied()
            .collect::<Vec<_>>();
        let hyperlinks = index
            .hyperlinks
            .iter()
            .filter(|link| {
                link.row >= range.start_row
                    && link.row <= range.end_row
                    && link.column >= range.start_column
                    && link.column <= range.end_column
            })
            .cloned()
            .collect::<Vec<_>>();
        let conditional_rules = if indexing_complete {
            index.conditional_rules.clone()
        } else {
            Vec::new()
        };
        let auto_filter = if indexing_complete {
            index.auto_filter
        } else {
            None
        };
        let auto_filter_columns = if indexing_complete {
            index.auto_filter_columns.clone()
        } else {
            Vec::new()
        };
        let data_validations = if indexing_complete {
            index.data_validations.clone()
        } else {
            Vec::new()
        };
        let sheet_protection = if indexing_complete {
            index.sheet_protection
        } else {
            None
        };
        let row_breaks = if indexing_complete {
            index.row_breaks.clone()
        } else {
            Vec::new()
        };
        let col_breaks = if indexing_complete {
            index.col_breaks.clone()
        } else {
            Vec::new()
        };
        let protected_ranges = if indexing_complete {
            index.protected_ranges.clone()
        } else {
            Vec::new()
        };
        let page_setup = if indexing_complete {
            index.page_setup.clone()
        } else {
            None
        };
        let first_chunk = range.start_row / CHUNK_ROW_COUNT;
        let last_available_row = indexed_through_row
            .map(|row| row.min(range.end_row))
            .unwrap_or(0);
        let last_chunk = last_available_row / CHUNK_ROW_COUNT;

        let mut cells = Vec::new();
        let mut rows = Vec::new();
        for chunk in (first_chunk..=last_chunk).filter_map(|i| index.chunks.get(&i)) {
            cells.extend(
                chunk
                    .cells
                    .iter()
                    .filter(|cell| {
                        cell.row >= range.start_row
                            && cell.row <= range.end_row
                            && cell.column >= range.start_column
                            && cell.column <= range.end_column
                    })
                    .cloned(),
            );
            rows.extend(
                chunk
                    .rows
                    .iter()
                    .filter(|row| row.row >= range.start_row && row.row <= range.end_row)
                    .cloned(),
            );
        }
        Ok(RangeResult {
            cells,
            rows,
            merges,
            hyperlinks,
            conditional_rules,
            auto_filter,
            auto_filter_columns,
            data_validations,
            sheet_protection,
            row_breaks,
            col_breaks,
            protected_ranges,
            page_setup,
            indexed_through_row,
            indexing_complete,
        })
    }

    /// All formula cells indexed so far; the closure analyzer polls until
    /// `indexing_complete`. Capped — a sheet over the cap sets `truncated`.
    fn read_formula_cells(&self, sheet_index: usize) -> Result<FormulaCellsResult, SidecarError> {
        let index = &self.runtimes[sheet_index].index;
        if let Some(error) = &index.error {
            return Err(SidecarError::Workbook(error.clone()));
        }
        Ok(FormulaCellsResult {
            cells: index.formula_cells.clone(),
            indexing_complete: index.complete,
            truncated: index.formula_truncated,
        })
    }
}

struct SheetRuntime {
    worksheet_path: String,
    index: SheetIndex,
}

impl SheetRuntime {
    fn new(worksheet_path: String) -> Self {
        Self {
            worksheet_path,
            index: SheetIndex::default(),
        }
    }
}

#[derive(Default)]
struct SheetIndex {
    indexed_through_row: Option<usize>,
    complete: bool,
    error: Option<String>,
    chunks: HashMap<usize, ChunkData>,
    merges: Vec<MergedRange>,
    hyperlinks: Vec<HyperlinkRecord>,
    conditional_rules: Vec<ConditionalRule>,
    auto_filter: Option<MergedRange>,
    auto_filter_columns: Vec<FilterColumnCriteria>,
    data_validations: Vec<DataValidationRule>,
    sheet_protection: Option<SheetProtectionInfo>,
    row_breaks: Vec<usize>,
    col_breaks: Vec<usize>,
    protected_ranges: Vec<ProtectedRangeInfo>,
    page_setup: Option<PagePrintInfo>,
    /// Formula cells collected while indexing, capped at MAX_FORMULA_CELLS.
    formula_cells: Vec<CellRecord>,
    formula_truncated: bool,
}

#[derive(Debug)]
struct SheetDeclaration {
    name: String,
    sheet_id: String,
    relationship_id: String,
    hidden: bool,
}
