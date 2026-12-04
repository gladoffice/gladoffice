// SPDX-License-Identifier: Apache-2.0
//! Device font bytes (docs/spec/font-embedding.md, 8. Device font bytes). WebKitGTK has no
//! Local Font Access, so the page asks `font_file` for the bytes of an installed face. It
//! scans only the system and user font folders, reads each font file's `name` and `OS/2`
//! tables, and returns the best match: a single-face file as it is, a face of a collection
//! cut out into a standalone sfnt. It never writes anything.

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

use tauri::ipc::Response;

/// Larger files are skipped: no real face is that big, and the chosen one is read whole.
const MAX_FILE: u64 = 64 * 1024 * 1024;
const MAX_DEPTH: usize = 16;
const MAX_FACES: u32 = 256;
const MAX_TABLES: u16 = 512;
const MAX_NAME_TABLE: u32 = 1024 * 1024;
const FONT_EXTENSIONS: [&str; 4] = ["ttf", "otf", "ttc", "otc"];

/// The installed face's bytes, or an empty response when no face matches (an empty
/// ArrayBuffer on the page). `postscript`, when given and found, wins over the family.
#[tauri::command]
pub async fn font_file(
    family: String,
    bold: bool,
    italic: bool,
    postscript: Option<String>,
) -> Result<Response, String> {
    let query = FontQuery {
        family,
        bold,
        italic,
        postscript,
    };
    let bytes = tauri::async_runtime::spawn_blocking(move || find_face(&font_folders(), &query))
        .await
        .map_err(|_| "The font folders could not be read.".to_string())?;
    Ok(Response::new(bytes.unwrap_or_default()))
}

pub struct FontQuery {
    pub family: String,
    pub bold: bool,
    pub italic: bool,
    pub postscript: Option<String>,
}

/// What matching needs from one face. The single names prefer English (Windows 0x0409).
#[derive(Debug, Default, Clone)]
#[cfg_attr(not(test), allow(dead_code))]
pub struct FaceInfo {
    /// typographic family (16), else family (1)
    pub family: Option<String>,
    /// typographic subfamily (17), else subfamily (2)
    pub subfamily: Option<String>,
    pub full_name: Option<String>,
    pub postscript: Option<String>,
    /// every name 1 and 16, in every language, trimmed and lower case
    pub families: Vec<String>,
    /// every name 6, trimmed and lower case
    pub postscripts: Vec<String>,
    pub weight: u16,
    pub italic: bool,
    pub oblique: bool,
}

/// The system and user font folders of this platform; none on mobile.
pub fn font_folders() -> Vec<PathBuf> {
    let env = |name: &str| std::env::var_os(name).map(PathBuf::from);
    let mut folders = Vec::new();
    #[cfg(target_os = "windows")]
    {
        folders.push(
            env("WINDIR")
                .unwrap_or_else(|| PathBuf::from("C:\\Windows"))
                .join("Fonts"),
        );
        if let Some(local) = env("LOCALAPPDATA") {
            folders.push(local.join("Microsoft").join("Windows").join("Fonts"));
        }
    }
    #[cfg(target_os = "macos")]
    {
        folders.push(PathBuf::from("/System/Library/Fonts"));
        folders.push(PathBuf::from("/Library/Fonts"));
        if let Some(home) = env("HOME") {
            folders.push(home.join("Library").join("Fonts"));
        }
    }
    #[cfg(not(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "android",
        target_os = "ios"
    )))]
    {
        folders.push(PathBuf::from("/usr/share/fonts"));
        folders.push(PathBuf::from("/usr/local/share/fonts"));
        if let Some(home) = env("HOME") {
            folders.push(home.join(".local").join("share").join("fonts"));
            folders.push(home.join(".fonts"));
        }
    }
    let _ = &env;
    folders
}

/// The bytes of the face in `folders` that best matches `query`, as a standalone sfnt.
pub fn find_face(folders: &[PathBuf], query: &FontQuery) -> Option<Vec<u8>> {
    let family = query.family.trim().to_lowercase();
    let postscript = query
        .postscript
        .as_deref()
        .map(|name| name.trim().to_lowercase())
        .filter(|name| !name.is_empty());
    if family.is_empty() && postscript.is_none() {
        return None;
    }
    let mut files = Vec::new();
    for folder in folders {
        collect_fonts(folder, 0, &mut files);
    }
    // (cost, path, face offset): by PostScript name, and by family
    let mut by_postscript: Option<(u32, PathBuf, u32)> = None;
    let mut by_family: Option<(u32, PathBuf, u32)> = None;
    for path in files {
        for (offset, face) in scan_file(&path) {
            let slot = if postscript
                .as_ref()
                .is_some_and(|name| face.postscripts.contains(name))
            {
                &mut by_postscript
            } else if !family.is_empty() && face.families.contains(&family) {
                &mut by_family
            } else {
                continue;
            };
            let cost = cost(&face, query.bold, query.italic);
            if slot.as_ref().is_none_or(|(best, _, _)| cost < *best) {
                *slot = Some((cost, path.clone(), offset));
            }
        }
    }
    let (_, path, offset) = by_postscript.or(by_family)?;
    face_bytes(&path, offset)
}

/// Lower is better: the style first (italic, then oblique for italic), then the weight
/// (400, or 700 with the nearest weight from 600 up, heavier on a tie).
fn cost(face: &FaceInfo, bold: bool, italic: bool) -> u32 {
    let slanted = face.italic || face.oblique;
    let style = match (italic, face.italic, slanted) {
        (true, true, _) => 0,
        (true, false, true) => 1,
        (true, false, false) => 10_000,
        (false, _, true) => 10_000,
        (false, _, false) => 0,
    };
    let weight = i32::from(face.weight);
    let wanted = if bold { 700 } else { 400 };
    let distance = (weight - wanted).unsigned_abs() * 2 + u32::from(weight < wanted);
    let too_light = if bold && weight < 600 { 2_000 } else { 0 };
    style + too_light + distance
}

/// Every font file under `dir`, in name order, following links to a bounded depth.
fn collect_fonts(dir: &Path, depth: usize, out: &mut Vec<PathBuf>) {
    if depth > MAX_DEPTH {
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    let mut paths: Vec<PathBuf> = entries
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .collect();
    paths.sort();
    for path in paths {
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if meta.is_dir() {
            collect_fonts(&path, depth + 1, out);
        } else if meta.is_file() && meta.len() <= MAX_FILE && is_font_file(&path) {
            out.push(path);
        }
    }
}

fn is_font_file(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| {
            FONT_EXTENSIONS
                .iter()
                .any(|known| ext.eq_ignore_ascii_case(known))
        })
}

/// The faces of one file with their table directory offsets; nothing for an unreadable file.
/// Only the headers, `name` and `OS/2` are read.
pub fn scan_file(path: &Path) -> Vec<(u32, FaceInfo)> {
    let Ok(mut file) = File::open(path) else {
        return Vec::new();
    };
    let Ok(size) = file.metadata().map(|meta| meta.len()) else {
        return Vec::new();
    };
    if !(12..=MAX_FILE).contains(&size) {
        return Vec::new();
    }
    let Some(head) = read_at(&mut file, 0, 12) else {
        return Vec::new();
    };
    let offsets: Vec<u32> = if &head[0..4] == b"ttcf" {
        let count = u32_at(&head, 8).unwrap_or(0).min(MAX_FACES) as usize;
        let Some(list) = read_at(&mut file, 12, count * 4) else {
            return Vec::new();
        };
        (0..count).filter_map(|i| u32_at(&list, i * 4)).collect()
    } else {
        vec![0]
    };
    offsets
        .into_iter()
        .filter_map(|offset| face_info(&mut file, size, offset).map(|face| (offset, face)))
        .collect()
}

fn face_info(file: &mut File, size: u64, offset: u32) -> Option<FaceInfo> {
    let head = read_at(file, u64::from(offset), 12)?;
    if !is_sfnt_version(u32_at(&head, 0)?) {
        return None;
    }
    let count = u16_at(&head, 4)?.min(MAX_TABLES) as usize;
    let mut directory = head;
    directory.extend(read_at(file, u64::from(offset) + 12, count * 16)?);
    let (_, records) = parse_directory(&directory, 0)?;
    let name = records.iter().find(|record| &record.tag == b"name")?;
    if name.length > MAX_NAME_TABLE {
        return None;
    }
    let mut face = FaceInfo::default();
    parse_name(&read_table(file, size, name, name.length)?, &mut face);
    let os2 = records
        .iter()
        .find(|record| &record.tag == b"OS/2")
        .and_then(|record| read_table(file, size, record, record.length.min(96)))
        .filter(|data| data.len() >= 64);
    match os2 {
        Some(data) => {
            let weight = u16_at(&data, 4).unwrap_or(400);
            face.weight = match weight {
                1..=9 => weight * 100,
                10..=1000 => weight,
                _ => 400,
            };
            let selection = u16_at(&data, 62).unwrap_or(0);
            face.italic = selection & 1 != 0;
            face.oblique = selection & (1 << 9) != 0;
        }
        None => {
            let style = face.subfamily.as_deref().unwrap_or("").to_lowercase();
            face.weight = if style.contains("bold") { 700 } else { 400 };
            face.italic = style.contains("italic");
            face.oblique = style.contains("oblique");
        }
    }
    (!face.families.is_empty() || !face.postscripts.is_empty()).then_some(face)
}

/// Fills the names from a `name` table: Windows and Unicode names as UTF-16BE, Mac names in
/// Mac Roman; other encodings are skipped.
fn parse_name(data: &[u8], face: &mut FaceInfo) {
    let (Some(count), Some(strings)) = (u16_at(data, 2), u16_at(data, 4)) else {
        return;
    };
    // (name id, rank, text): the best-ranked text of each id
    let mut best: Vec<(u16, u8, String)> = Vec::new();
    for i in 0..usize::from(count) {
        let at = 6 + i * 12;
        let fields: Option<Vec<u16>> = (0..6).map(|k| u16_at(data, at + k * 2)).collect();
        let Some(fields) = fields else { break };
        let [platform, encoding, language, id, length, offset] = fields[..] else {
            break;
        };
        if ![1, 2, 4, 6, 16, 17].contains(&id) {
            continue;
        }
        let start = usize::from(strings) + usize::from(offset);
        let Some(bytes) = data.get(start..start + usize::from(length)) else {
            continue;
        };
        let (text, rank) = match (platform, encoding) {
            (3, 0 | 1 | 10) => (utf16_be(bytes), if language == 0x0409 { 0 } else { 1 }),
            (0, _) => (utf16_be(bytes), 2),
            (1, 0) => (mac_roman(bytes), if language == 0 { 3 } else { 4 }),
            _ => continue,
        };
        let text = text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let key = text.to_lowercase();
        let list = match id {
            1 | 16 => Some(&mut face.families),
            6 => Some(&mut face.postscripts),
            _ => None,
        };
        if let Some(list) = list {
            if !list.contains(&key) {
                list.push(key);
            }
        }
        match best.iter_mut().find(|(known, _, _)| *known == id) {
            Some(entry) if rank < entry.1 => *entry = (id, rank, text),
            Some(_) => {}
            None => best.push((id, rank, text)),
        }
    }
    let pick = |id: u16| {
        best.iter()
            .find(|(known, _, _)| *known == id)
            .map(|(_, _, text)| text.clone())
    };
    face.family = pick(16).or_else(|| pick(1));
    face.subfamily = pick(17).or_else(|| pick(2));
    face.full_name = pick(4);
    face.postscript = pick(6);
}

fn utf16_be(bytes: &[u8]) -> String {
    let units = bytes
        .chunks_exact(2)
        .map(|pair| u16::from_be_bytes([pair[0], pair[1]]));
    char::decode_utf16(units)
        .map(|unit| unit.unwrap_or('\u{FFFD}'))
        .collect()
}

/// Mac Roman's upper half, 0x80 to 0xFF.
const MAC_ROMAN_HIGH: &str = concat!(
    "ÄÅÇÉÑÖÜáàâäãåçéè",
    "êëíìîïñóòôöõúùûü",
    "†°¢£§•¶ß®©™´¨≠ÆØ",
    "∞±≤≥¥µ∂∑∏π∫ªºΩæø",
    "¿¡¬√ƒ≈∆«»…\u{A0}ÀÃÕŒœ",
    "–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ",
    "‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔ",
    "\u{F8FF}ÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ",
);

fn mac_roman(bytes: &[u8]) -> String {
    bytes
        .iter()
        .map(|&byte| {
            if byte < 0x80 {
                char::from(byte)
            } else {
                MAC_ROMAN_HIGH
                    .chars()
                    .nth(usize::from(byte - 0x80))
                    .unwrap_or('\u{FFFD}')
            }
        })
        .collect()
}

/// The bytes of the face at `offset`: the file itself, or the face cut out of a collection.
fn face_bytes(path: &Path, offset: u32) -> Option<Vec<u8>> {
    if fs::metadata(path).ok()?.len() > MAX_FILE {
        return None;
    }
    let data = fs::read(path).ok()?;
    if data.get(0..4)? == b"ttcf" {
        cut_face(&data, offset as usize)
    } else {
        is_sfnt_version(u32_at(&data, 0)?).then_some(data)
    }
}

/// One face of a collection as a standalone sfnt: its tables, in directory order, each
/// 4-byte padded, with new offsets; the checksums are the collection's.
pub fn cut_face(data: &[u8], offset: usize) -> Option<Vec<u8>> {
    let (version, records) = parse_directory(data, offset)?;
    let count = records.len();
    if count == 0 {
        return None;
    }
    let tables: Vec<&[u8]> = records
        .iter()
        .map(|record| {
            let start = record.offset as usize;
            data.get(start..start.checked_add(record.length as usize)?)
        })
        .collect::<Option<_>>()?;
    // a face's own tables never add up to more than the file that holds them: ranges a
    // malformed collection overlaps would otherwise be copied once each
    let total = tables.iter().map(|table| table.len()).sum::<usize>();
    if total > data.len() {
        return None;
    }
    let mut out = Vec::with_capacity(12 + 16 * count + total + 3 * count);
    let selector = count.ilog2();
    let range = (1usize << selector) * 16;
    out.extend(version.to_be_bytes());
    for value in [count, range, selector as usize, count * 16 - range] {
        out.extend((value as u16).to_be_bytes());
    }
    let mut next = 12 + 16 * count;
    for (record, table) in records.iter().zip(&tables) {
        out.extend(record.tag);
        out.extend(record.checksum.to_be_bytes());
        out.extend(u32::try_from(next).ok()?.to_be_bytes());
        out.extend(record.length.to_be_bytes());
        next += table.len().next_multiple_of(4);
    }
    for table in tables {
        out.extend(table);
        out.resize(out.len().next_multiple_of(4), 0);
    }
    Some(out)
}

#[derive(Debug, Clone)]
pub struct TableRecord {
    pub tag: [u8; 4],
    pub checksum: u32,
    pub offset: u32,
    pub length: u32,
}

/// The sfnt version and table records of the directory at `offset` in `data`.
pub fn parse_directory(data: &[u8], offset: usize) -> Option<(u32, Vec<TableRecord>)> {
    let version = u32_at(data, offset)?;
    if !is_sfnt_version(version) {
        return None;
    }
    let count = u16_at(data, offset + 4)?.min(MAX_TABLES) as usize;
    let records = (0..count)
        .map(|i| {
            let at = offset + 12 + i * 16;
            Some(TableRecord {
                tag: data.get(at..at + 4)?.try_into().ok()?,
                checksum: u32_at(data, at + 4)?,
                offset: u32_at(data, at + 8)?,
                length: u32_at(data, at + 12)?,
            })
        })
        .collect::<Option<_>>()?;
    Some((version, records))
}

fn is_sfnt_version(version: u32) -> bool {
    matches!(&version.to_be_bytes(), [0, 1, 0, 0] | b"OTTO" | b"true")
}

fn read_table(file: &mut File, size: u64, record: &TableRecord, length: u32) -> Option<Vec<u8>> {
    if u64::from(record.offset) + u64::from(record.length) > size {
        return None;
    }
    read_at(file, u64::from(record.offset), length as usize)
}

fn read_at(file: &mut File, offset: u64, length: usize) -> Option<Vec<u8>> {
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut buffer = vec![0; length];
    file.read_exact(&mut buffer).ok()?;
    Some(buffer)
}

fn u16_at(data: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes(
        data.get(at..at.checked_add(2)?)?.try_into().ok()?,
    ))
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes(
        data.get(at..at.checked_add(4)?)?.try_into().ok()?,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    const FONTS: &str = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../../packages/ui/src/fonts/"
    );

    fn font(name: &str) -> Vec<u8> {
        fs::read(format!("{FONTS}{name}")).unwrap()
    }

    /// A fresh folder under the system temp folder, removed on drop.
    struct TempDir(PathBuf);

    impl TempDir {
        fn new(label: &str) -> Self {
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let dir = std::env::temp_dir().join(format!(
                "gladoffice-fonts-{label}-{}-{nanos}",
                std::process::id()
            ));
            fs::create_dir_all(&dir).unwrap();
            Self(dir)
        }

        fn write(&self, relative: &str, bytes: &[u8]) -> PathBuf {
            let path = self.0.join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, bytes).unwrap();
            path
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn query(family: &str, bold: bool, italic: bool, postscript: Option<&str>) -> FontQuery {
        FontQuery {
            family: family.into(),
            bold,
            italic,
            postscript: postscript.map(Into::into),
        }
    }

    fn only_face(path: &Path) -> FaceInfo {
        let faces = scan_file(path);
        assert_eq!(faces.len(), 1, "{path:?}");
        faces[0].1.clone()
    }

    /// A single-face sfnt with these tables, in this order.
    fn build_sfnt(version: &[u8; 4], tables: &[([u8; 4], Vec<u8>)]) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend(version);
        out.extend((tables.len() as u16).to_be_bytes());
        out.extend([0; 6]);
        let mut next = 12 + 16 * tables.len();
        for (tag, data) in tables {
            out.extend(tag);
            out.extend(0u32.to_be_bytes());
            out.extend((next as u32).to_be_bytes());
            out.extend((data.len() as u32).to_be_bytes());
            next += data.len().next_multiple_of(4);
        }
        for (_, data) in tables {
            out.extend(data);
            out.resize(out.len().next_multiple_of(4), 0);
        }
        out
    }

    /// A collection of these single-face files; no table is shared.
    fn build_ttc(faces: &[Vec<u8>]) -> Vec<u8> {
        let directories: Vec<(u32, Vec<TableRecord>)> = faces
            .iter()
            .map(|face| parse_directory(face, 0).unwrap())
            .collect();
        let header = 12 + 4 * faces.len();
        let mut offsets = Vec::new();
        let mut next = header;
        for (_, records) in &directories {
            offsets.push(next);
            next += 12 + 16 * records.len();
        }
        let mut out = Vec::new();
        out.extend(b"ttcf");
        out.extend(0x0001_0000u32.to_be_bytes());
        out.extend((faces.len() as u32).to_be_bytes());
        for offset in &offsets {
            out.extend((*offset as u32).to_be_bytes());
        }
        let mut data = Vec::new();
        for (face, (version, records)) in faces.iter().zip(&directories) {
            out.extend(version.to_be_bytes());
            out.extend(face[4..12].iter());
            for record in records {
                let start = record.offset as usize;
                out.extend(record.tag);
                out.extend(record.checksum.to_be_bytes());
                out.extend(((next + data.len()) as u32).to_be_bytes());
                out.extend(record.length.to_be_bytes());
                data.extend(&face[start..start + record.length as usize]);
                data.resize(data.len().next_multiple_of(4), 0);
            }
        }
        out.extend(data);
        out
    }

    /// A `name` table: (platform, encoding, language, id, encoded text).
    fn name_table(records: &[(u16, u16, u16, u16, Vec<u8>)]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut strings: Vec<u8> = Vec::new();
        out.extend(0u16.to_be_bytes());
        out.extend((records.len() as u16).to_be_bytes());
        out.extend(((6 + 12 * records.len()) as u16).to_be_bytes());
        for (platform, encoding, language, id, text) in records {
            for value in [
                *platform,
                *encoding,
                *language,
                *id,
                text.len() as u16,
                strings.len() as u16,
            ] {
                out.extend(value.to_be_bytes());
            }
            strings.extend(text);
        }
        out.extend(strings);
        out
    }

    fn utf16(text: &str) -> Vec<u8> {
        text.encode_utf16().flat_map(u16::to_be_bytes).collect()
    }

    fn os2_table(weight: u16, selection: u16) -> Vec<u8> {
        let mut out = vec![0; 78];
        out[4..6].copy_from_slice(&weight.to_be_bytes());
        out[62..64].copy_from_slice(&selection.to_be_bytes());
        out
    }

    /// The table data of a face, by tag.
    fn tables(data: &[u8], offset: usize) -> Vec<([u8; 4], Vec<u8>)> {
        let (_, records) = parse_directory(data, offset).unwrap();
        records
            .iter()
            .map(|r| {
                (
                    r.tag,
                    data[r.offset as usize..(r.offset + r.length) as usize].to_vec(),
                )
            })
            .collect()
    }

    /// font_file finds a face by family, weight and style in the font folders
    #[test]
    fn font_file_finds_a_face_by_family_weight_and_style_in_the_font_folders() {
        let dir = TempDir::new("find");
        for family in ["Carlito", "Caladea"] {
            for style in ["Regular", "Bold", "Italic", "BoldItalic"] {
                let name = format!("{family}-{style}.ttf");
                dir.write(&format!("system/{family}/nested/{name}"), &font(&name));
            }
        }
        let folders = [dir.0.join("missing"), dir.0.join("system")];
        let cases = [
            (
                query("Carlito GO", false, false, None),
                "Carlito-Regular.ttf",
            ),
            (query("carlito go", true, false, None), "Carlito-Bold.ttf"),
            (query("Carlito GO", false, true, None), "Carlito-Italic.ttf"),
            (
                query(" CARLITO GO ", true, true, None),
                "Carlito-BoldItalic.ttf",
            ),
            (query("Caladea", true, true, None), "Caladea-BoldItalic.ttf"),
            (query("Caladea", false, true, None), "Caladea-Italic.ttf"),
            // the PostScript name wins over the wanted weight and style
            (
                query("Carlito GO", false, false, Some("CarlitoGO-Bold")),
                "Carlito-Bold.ttf",
            ),
            // an unknown PostScript name falls back to the family
            (
                query("Caladea", true, false, Some("NoSuch-Face")),
                "Caladea-Bold.ttf",
            ),
        ];
        for (query, expected) in cases {
            assert!(
                find_face(&folders, &query) == Some(font(expected)),
                "{expected}"
            );
        }
        let regular = only_face(&dir.0.join("system/Carlito/nested/Carlito-Regular.ttf"));
        assert_eq!((regular.weight, regular.italic), (400, false));
        let bold_italic = only_face(&dir.0.join("system/Carlito/nested/Carlito-BoldItalic.ttf"));
        assert_eq!((bold_italic.weight, bold_italic.italic), (700, true));
    }

    /// font_file reads only from the font folders and returns nothing for an unknown family
    #[test]
    fn font_file_reads_only_from_the_font_folders_and_returns_nothing_for_an_unknown_family() {
        let dir = TempDir::new("only");
        dir.write("fonts/Caladea-Regular.ttf", &font("Caladea-Regular.ttf"));
        dir.write("fonts/broken.ttf", b"\0\x01\0\0 not a font at all");
        dir.write("fonts/truncated.ttf", &font("Carlito-Regular.ttf")[..300]);
        dir.write("fonts/empty.otf", b"");
        dir.write("fonts/bad.ttc", b"ttcf\0\x01\0\0\xff\xff\xff\xff");
        dir.write("fonts/Carlito.txt", &font("Carlito-Regular.ttf"));
        dir.write(
            "elsewhere/Carlito-Regular.ttf",
            &font("Carlito-Regular.ttf"),
        );
        let folders = [dir.0.join("fonts")];
        assert!(find_face(&folders, &query("Carlito GO", false, false, None)).is_none());
        assert!(find_face(
            &folders,
            &query("Carlito GO", false, false, Some("CarlitoGO"))
        )
        .is_none());
        assert!(find_face(&folders, &query("No Such Family", false, false, None)).is_none());
        assert!(find_face(&folders, &query("", false, false, None)).is_none());
        assert!(
            find_face(&folders, &query("Caladea", false, false, None))
                == Some(font("Caladea-Regular.ttf"))
        );
        assert!(find_face(
            &[dir.0.join("elsewhere")],
            &query("Carlito GO", false, false, None)
        )
        .is_some());
        assert!(scan_file(&dir.0.join("fonts/truncated.ttf")).is_empty());
        assert!(scan_file(&dir.0.join("fonts/bad.ttc")).is_empty());
        assert!(cut_face(b"ttcf", 0).is_none());
    }

    /// a collection whose face names the same bytes many times is never copied out that often
    #[test]
    fn a_face_whose_tables_overlap_past_its_collection_is_refused() {
        let count = 512usize;
        let mut data = vec![0u8; 12 + 16 * count + 1024];
        data[0..4].copy_from_slice(&0x0001_0000u32.to_be_bytes());
        data[4..6].copy_from_slice(&(count as u16).to_be_bytes());
        let size = data.len() as u32;
        for i in 0..count {
            let at = 12 + i * 16;
            data[at..at + 4].copy_from_slice(&(i as u32).to_be_bytes());
            // every table is the whole file
            data[at + 12..at + 16].copy_from_slice(&size.to_be_bytes());
        }
        assert!(cut_face(&data, 0).is_none());
    }

    /// the name table is read from TrueType, OpenType and collection files
    #[test]
    fn the_name_table_is_read_from_truetype_opentype_and_collection_files() {
        let dir = TempDir::new("names");
        // TrueType
        let truetype = only_face(&dir.write("fonts/Carlito-Bold.ttf", &font("Carlito-Bold.ttf")));
        assert_eq!(truetype.family.as_deref(), Some("Carlito GO"));
        assert_eq!(truetype.subfamily.as_deref(), Some("Bold"));
        assert_eq!(truetype.postscript.as_deref(), Some("CarlitoGO-Bold"));
        assert_eq!(truetype.weight, 700);

        // OpenType (CFF): Mac Roman and Windows names, the English Windows one preferred
        let names = name_table(&[
            (1, 0, 0, 1, b"Caf\x8e Sans".to_vec()),
            (1, 0, 0, 2, b"Semibold Italic".to_vec()),
            (3, 1, 0x0407, 16, utf16("Kaffee Grotesk")),
            (3, 1, 0x0409, 16, utf16("Café Grotesk")),
            (3, 1, 0x0409, 6, utf16("CafeGrotesk-SemiboldItalic")),
        ]);
        let cff = build_sfnt(
            b"OTTO",
            &[
                (*b"CFF ", vec![1, 0, 4, 1]),
                (*b"OS/2", os2_table(600, 1)),
                (*b"name", names),
            ],
        );
        let opentype = only_face(&dir.write("fonts/Cafe.otf", &cff));
        assert_eq!(opentype.family.as_deref(), Some("Café Grotesk"));
        assert_eq!(opentype.subfamily.as_deref(), Some("Semibold Italic"));
        assert_eq!(
            opentype.postscript.as_deref(),
            Some("CafeGrotesk-SemiboldItalic")
        );
        for family in ["café sans", "kaffee grotesk", "café grotesk"] {
            assert!(
                opentype.families.iter().any(|known| known == family),
                "{family}"
            );
        }
        assert_eq!((opentype.weight, opentype.italic), (600, true));
        // a bold query takes the semibold face when nothing heavier is installed
        let folders = [dir.0.join("fonts")];
        assert!(find_face(&folders, &query("Café Sans", true, true, None)) == Some(cff.clone()));

        // a collection: the matching face is cut out into a standalone sfnt
        let (regular, bold) = (font("Carlito-Regular.ttf"), font("Caladea-Bold.ttf"));
        let collection = dir.write(
            "collection/Pair.ttc",
            &build_ttc(&[regular.clone(), bold.clone()]),
        );
        let faces = scan_file(&collection);
        let families: Vec<_> = faces
            .iter()
            .map(|(_, face)| face.family.clone().unwrap())
            .collect();
        assert_eq!(families, ["Carlito GO", "Caladea"]);
        let cut = find_face(
            &[dir.0.join("collection")],
            &query("Caladea", true, false, None),
        )
        .unwrap();
        assert_eq!(&cut[0..4], &[0, 1, 0, 0]);
        assert_eq!(cut.len() % 4, 0);
        assert_eq!(tables(&cut, 0), tables(&bold, 0));
        let face = only_face(&dir.write("cut/Cut.ttf", &cut));
        assert_eq!(face.family.as_deref(), Some("Caladea"));
        assert_eq!(face.postscript.as_deref(), Some("Caladea-Bold"));
        assert_eq!(face.weight, 700);
        let (_, records) = parse_directory(&cut, 0).unwrap();
        let (_, source) = parse_directory(&bold, 0).unwrap();
        let sums =
            |list: &[TableRecord]| list.iter().map(|r| (r.tag, r.checksum)).collect::<Vec<_>>();
        assert_eq!(sums(&records), sums(&source));
        let first = find_face(
            &[dir.0.join("collection")],
            &query("Carlito GO", false, false, None),
        )
        .unwrap();
        assert_eq!(tables(&first, 0), tables(&regular, 0));
    }
}
