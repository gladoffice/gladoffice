// SPDX-License-Identifier: Apache-2.0
// Native OCR: Tesseract's C API, opened at run time (docs/spec/native-compute.md, OCR).
use std::collections::HashMap;
use std::ffi::{c_char, c_float, c_int, c_void, CStr, CString};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use libloading::Library;
use serde_json::{json, Value};
use tauri::ipc::{Request, Response};
use tauri::{AppHandle, Emitter, Manager};

/// The file `scripts/tesseract.mjs` builds, in the app's `tesseract` resource folder.
#[cfg(target_os = "linux")]
const BUNDLED: &str = "libtesseract.so.5";
#[cfg(target_os = "macos")]
const BUNDLED: &str = "libtesseract.5.dylib";
#[cfg(windows)]
const BUNDLED: &str = "tesseract.dll";
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
const BUNDLED: &str = "";

/// An installed Tesseract 5, when the app carries none (an unpackaged build).
#[cfg(target_os = "linux")]
const SYSTEM: &[&str] = &["libtesseract.so.5"];
#[cfg(target_os = "macos")]
const SYSTEM: &[&str] = &[
    "/opt/homebrew/lib/libtesseract.5.dylib",
    "/usr/local/lib/libtesseract.5.dylib",
];
// none on Windows: a bare DLL name is looked up in the current folder and on PATH
// (native-compute.md, OCR), so Windows uses the bundled copy or tesseract.js
#[cfg(not(any(target_os = "linux", target_os = "macos")))]
const SYSTEM: &[&str] = &[];

const RIL_BLOCK: c_int = 0;
const RIL_PARA: c_int = 1;
const RIL_TEXTLINE: c_int = 2;
const RIL_WORD: c_int = 3;
const OEM_LSTM_ONLY: c_int = 1;
/// Tesseract's API default and so tesseract.js's (native-compute.md, OCR).
const PSM_SINGLE_BLOCK: c_int = 6;
/// `PSM_COUNT` in Tesseract's publictypes.h: modes are 0 to 13.
const PSM_COUNT: i64 = 14;
/// Idle engines kept per language set; the page pool runs at most four workers.
const MAX_IDLE: usize = 4;
/// `{ job, progress }` while a page is read (native-compute.md, OCR).
const PROGRESS_EVENT: &str = "native-ocr-progress";

type Handle = *mut c_void;
/// Tesseract's `TessProgressFunc`: the monitor and the box of the word just read.
type ProgressFunc = unsafe extern "C" fn(Handle, c_int, c_int, c_int, c_int) -> bool;

struct Api {
    version: String,
    bundled: bool,
    create: unsafe extern "C" fn() -> Handle,
    delete: unsafe extern "C" fn(Handle),
    init2: unsafe extern "C" fn(Handle, *const c_char, *const c_char, c_int) -> c_int,
    #[allow(clippy::type_complexity)]
    init5: unsafe extern "C" fn(
        Handle,
        *const c_char,
        c_int,
        *const c_char,
        c_int,
        *mut *mut c_char,
        c_int,
        *mut *mut c_char,
        *mut *mut c_char,
        usize,
        c_int,
    ) -> c_int,
    monitor_create: unsafe extern "C" fn() -> Handle,
    monitor_delete: unsafe extern "C" fn(Handle),
    monitor_set_this: unsafe extern "C" fn(Handle, *mut c_void),
    monitor_get_this: unsafe extern "C" fn(Handle) -> *mut c_void,
    monitor_set_progress_func: unsafe extern "C" fn(Handle, ProgressFunc),
    monitor_progress: unsafe extern "C" fn(Handle) -> c_int,
    set_psm: unsafe extern "C" fn(Handle, c_int),
    set_image: unsafe extern "C" fn(Handle, *const u8, c_int, c_int, c_int, c_int),
    set_resolution: unsafe extern "C" fn(Handle, c_int),
    recognize: unsafe extern "C" fn(Handle, *mut c_void) -> c_int,
    clear: unsafe extern "C" fn(Handle),
    iterator: unsafe extern "C" fn(Handle) -> Handle,
    iterator_delete: unsafe extern "C" fn(Handle),
    page_iterator: unsafe extern "C" fn(Handle) -> Handle,
    at_beginning: unsafe extern "C" fn(Handle, c_int) -> c_int,
    bbox: unsafe extern "C" fn(
        Handle,
        c_int,
        *mut c_int,
        *mut c_int,
        *mut c_int,
        *mut c_int,
    ) -> c_int,
    text: unsafe extern "C" fn(Handle, c_int) -> *mut c_char,
    confidence: unsafe extern "C" fn(Handle, c_int) -> c_float,
    next: unsafe extern "C" fn(Handle, c_int) -> c_int,
    delete_text: unsafe extern "C" fn(*mut c_char),
    _library: Library,
}

impl Api {
    unsafe fn open(path: &Path, bundled: bool) -> Result<Api, libloading::Error> {
        let lib = Library::new(path)?;
        macro_rules! sym {
            ($name:literal) => {
                *lib.get(concat!($name, "\0").as_bytes())?
            };
        }
        let version: unsafe extern "C" fn() -> *const c_char = sym!("TessVersion");
        let version = CStr::from_ptr(version()).to_string_lossy().into_owned();
        // Leptonica's messages off (L_SEVERITY_NONE): each new engine logs that its debug
        // font is missing (no TIFF codec). Found in our Linux and macOS build and beside a
        // system Tesseract; our Windows DLL does not export it.
        {
            type SetSeverity = unsafe extern "C" fn(c_int) -> c_int;
            if let Ok(set) = lib.get::<SetSeverity>(b"setMsgSeverity\0") {
                set(6);
            }
        }
        Ok(Api {
            version,
            bundled,
            create: sym!("TessBaseAPICreate"),
            delete: sym!("TessBaseAPIDelete"),
            init2: sym!("TessBaseAPIInit2"),
            init5: sym!("TessBaseAPIInit5"),
            monitor_create: sym!("TessMonitorCreate"),
            monitor_delete: sym!("TessMonitorDelete"),
            monitor_set_this: sym!("TessMonitorSetCancelThis"),
            monitor_get_this: sym!("TessMonitorGetCancelThis"),
            monitor_set_progress_func: sym!("TessMonitorSetProgressFunc"),
            monitor_progress: sym!("TessMonitorGetProgress"),
            set_psm: sym!("TessBaseAPISetPageSegMode"),
            set_image: sym!("TessBaseAPISetImage"),
            set_resolution: sym!("TessBaseAPISetSourceResolution"),
            recognize: sym!("TessBaseAPIRecognize"),
            clear: sym!("TessBaseAPIClear"),
            iterator: sym!("TessBaseAPIGetIterator"),
            iterator_delete: sym!("TessResultIteratorDelete"),
            page_iterator: sym!("TessResultIteratorGetPageIterator"),
            at_beginning: sym!("TessPageIteratorIsAtBeginningOf"),
            bbox: sym!("TessPageIteratorBoundingBox"),
            text: sym!("TessResultIteratorGetUTF8Text"),
            confidence: sym!("TessResultIteratorConfidence"),
            next: sym!("TessResultIteratorNext"),
            delete_text: sym!("TessDeleteText"),
            _library: lib,
        })
    }
}

/// Where the app's resources are, relative to its executable (as ONNX Runtime's).
fn bundled_path() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [
        dir.join("tesseract"),
        dir.join("../lib/gladoffice/tesseract"),
        dir.join("../Resources/tesseract"),
    ]
    .into_iter()
    .map(|folder| folder.join(BUNDLED))
    .find(|path| path.is_file())
}

fn api() -> Option<&'static Api> {
    static API: OnceLock<Option<Api>> = OnceLock::new();
    API.get_or_init(|| {
        // only Tesseract 5 has the API and data format this module reads
        let five = |api: Api| api.version.starts_with('5').then_some(api);
        if let Some(path) = std::env::var_os("GLADOFFICE_TESSERACT_LIB") {
            return unsafe { Api::open(Path::new(&path), true) }
                .ok()
                .and_then(five);
        }
        if let Some(api) = bundled_path().and_then(|p| unsafe { Api::open(&p, true) }.ok()) {
            return five(api);
        }
        SYSTEM
            .iter()
            .find_map(|name| unsafe { Api::open(Path::new(name), false) }.ok())
            .and_then(five)
    })
    .as_ref()
}

struct Engine(Handle);
// one thread at a time uses an engine: it is out of the idle list while it reads
unsafe impl Send for Engine {}

impl Drop for Engine {
    fn drop(&mut self) {
        if let Some(api) = api() {
            unsafe { (api.delete)(self.0) }
        }
    }
}

type Key = (PathBuf, String);

/// The engines of one language set waiting for a page, and the releases that found none
/// idle (a worker ended while its page was still being read): the next ones back end.
#[derive(Default)]
struct Idle {
    engines: Vec<Engine>,
    owed: usize,
}

/// Locked; a map a panic left poisoned is still whole (each change is one step), so it is
/// used as it stands (native-compute.md, A panic is an error).
fn idle() -> std::sync::MutexGuard<'static, HashMap<Key, Idle>> {
    static IDLE: OnceLock<Mutex<HashMap<Key, Idle>>> = OnceLock::new();
    IDLE.get_or_init(Default::default)
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

fn engine(api: &Api, datapath: &Path, langs: &str) -> Result<Engine, String> {
    let key = (datapath.to_path_buf(), langs.to_string());
    let waiting = idle().get_mut(&key).and_then(|i| i.engines.pop());
    if let Some(engine) = waiting {
        return Ok(engine);
    }
    let lang = CString::new(langs).map_err(|e| e.to_string())?;
    let engine = Engine(unsafe { (api.create)() });
    let status = if langs.contains('+') {
        // Tesseract reads a second language from files only, by a narrow path
        let dir = narrow_path(datapath)?;
        let path = CString::new(dir.to_string_lossy().as_bytes()).map_err(|e| e.to_string())?;
        unsafe { (api.init2)(engine.0, path.as_ptr(), lang.as_ptr(), OEM_LSTM_ONLY) }
    } else {
        // from memory: Rust reads the file, so any folder name works (a Windows user name
        // in Chinese is not in the ANSI code page Tesseract's fopen would use)
        let data = std::fs::read(datapath.join(format!("{langs}.traineddata")))
            .map_err(|e| format!("The language data for {langs} cannot be read: {e}"))?;
        let size = c_int::try_from(data.len()).map_err(|_| "The language data is too large.")?;
        let null = std::ptr::null_mut();
        unsafe {
            (api.init5)(
                engine.0,
                data.as_ptr().cast(),
                size,
                lang.as_ptr(),
                OEM_LSTM_ONLY,
                null,
                0,
                null,
                null,
                0,
                0,
            )
        }
    };
    if status != 0 {
        return Err(format!(
            "Tesseract could not load the language data for {langs}."
        ));
    }
    Ok(engine)
}

/// A folder Tesseract's narrow `fopen` can open. On Windows a cache under a user name
/// outside the ANSI code page is reached by its 8.3 short name; no copy is made, since a
/// copy in a shared folder could be swapped by another local user (Tesseract's parser
/// trusts its files). Without a short name the page falls back to tesseract.js.
fn narrow_path(dir: &Path) -> Result<PathBuf, String> {
    if !cfg!(windows) || is_ascii(dir) {
        return Ok(dir.to_path_buf());
    }
    let path = short_path(dir)?;
    if is_ascii(&path) {
        Ok(path)
    } else {
        Err("No folder Tesseract can read.".into())
    }
}

fn is_ascii(path: &Path) -> bool {
    path.to_str().is_some_and(str::is_ascii)
}

#[cfg(windows)]
fn short_path(dir: &Path) -> Result<PathBuf, String> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};
    use windows::Win32::Storage::FileSystem::GetShortPathNameW;
    let long: Vec<u16> = dir.as_os_str().encode_wide().chain([0]).collect();
    let mut short = vec![0u16; 32_768];
    let n = unsafe { GetShortPathNameW(windows::core::PCWSTR(long.as_ptr()), Some(&mut short)) };
    let n = usize::try_from(n).unwrap_or(usize::MAX);
    if n == 0 || n >= short.len() {
        return Err("No short name for the language data folder.".into());
    }
    Ok(std::ffi::OsString::from_wide(&short[..n]).into())
}

#[cfg(not(windows))]
fn short_path(dir: &Path) -> Result<PathBuf, String> {
    Ok(dir.to_path_buf())
}

/// Keeps an engine for the next page; answers it when it is to end instead.
fn put_back(datapath: &Path, langs: &str, engine: Engine) -> Option<Engine> {
    let mut idle = idle();
    let set = idle
        .entry((datapath.to_path_buf(), langs.to_string()))
        .or_default();
    if set.owed > 0 {
        set.owed -= 1;
        return Some(engine);
    }
    if set.engines.len() >= MAX_IDLE {
        return Some(engine);
    }
    set.engines.push(engine);
    None
}

/// Ends one engine of the set: an idle one now, else the next one back.
fn release(datapath: PathBuf, langs: String) -> Option<Engine> {
    let mut idle = idle();
    let set = idle.entry((datapath, langs)).or_default();
    let engine = set.engines.pop();
    if engine.is_none() {
        set.owed += 1;
    }
    engine
}

/// Decoded pixels for Tesseract: 1 (grey), 3 or 4 bytes a pixel.
struct Pixels {
    data: Vec<u8>,
    width: u32,
    height: u32,
    channels: u32,
}

fn decode_png(bytes: &[u8]) -> Result<Pixels, String> {
    let mut decoder = png::Decoder::new(std::io::Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::EXPAND | png::Transformations::STRIP_16);
    let mut reader = decoder
        .read_info()
        .map_err(|e| format!("Not a PNG image: {e}"))?;
    let size = reader
        .output_buffer_size()
        .ok_or("The PNG image is too large.")?;
    let mut data = vec![0; size];
    let frame = reader
        .next_frame(&mut data)
        .map_err(|e| format!("A broken PNG image: {e}"))?;
    data.truncate(frame.buffer_size());
    let channels = match frame.color_type {
        png::ColorType::Grayscale => 1,
        png::ColorType::Rgb => 3,
        png::ColorType::Rgba => 4,
        png::ColorType::GrayscaleAlpha => {
            data = data.chunks_exact(2).map(|p| p[0]).collect();
            1
        }
        png::ColorType::Indexed => return Err("An indexed PNG was not expanded.".into()),
    };
    Ok(Pixels {
        data,
        width: frame.width,
        height: frame.height,
        channels,
    })
}

fn pixels(bytes: Vec<u8>, meta: &Value) -> Result<Pixels, String> {
    let format = meta["format"].as_str().unwrap_or("png");
    if format == "png" {
        return decode_png(&bytes);
    }
    let channels = match format {
        "rgba" => 4,
        "grey" => 1,
        other => return Err(format!("Unknown image format {other}.")),
    };
    let size = |k: &str| {
        meta[k]
            .as_u64()
            .and_then(|v| u32::try_from(v).ok())
            .filter(|v| *v > 0)
    };
    let (Some(width), Some(height)) = (size("width"), size("height")) else {
        return Err("Raw pixels need a width and a height.".into());
    };
    if bytes.len() as u64 != u64::from(width) * u64::from(height) * u64::from(channels) {
        return Err("The pixels do not match the width and height.".into());
    }
    Ok(Pixels {
        data: bytes,
        width,
        height,
        channels,
    })
}

/// The languages of a request, as Tesseract's `eng+deu`.
fn langs_of(meta: &Value) -> Result<String, String> {
    let langs: Vec<&str> = meta["langs"]
        .as_array()
        .map(|a| a.iter().filter_map(Value::as_str).collect())
        .unwrap_or_default();
    let valid = |l: &&str| !l.is_empty() && l.bytes().all(|b| b.is_ascii_lowercase() || b == b'_');
    if langs.is_empty() || !langs.iter().all(valid) {
        return Err("The request names no valid language.".into());
    }
    Ok(langs.join("+"))
}

/// The page segmentation mode of a request; Tesseract's `SetPageSegMode` does not check it.
fn psm_of(meta: &Value) -> Result<c_int, String> {
    match &meta["psm"] {
        Value::Null => Ok(PSM_SINGLE_BLOCK),
        v => v
            .as_i64()
            .filter(|m| (0..PSM_COUNT).contains(m))
            .and_then(|m| c_int::try_from(m).ok())
            .ok_or_else(|| "The request names no valid page mode.".into()),
    }
}

/// Reads one page on an engine; tesseract.js's blocks, paragraphs, lines and words.
fn read(
    api: &Api,
    engine: &Engine,
    page: &Pixels,
    psm: c_int,
    dpi: Option<c_int>,
    report: &dyn Fn(u32),
) -> Result<Value, String> {
    let h = engine.0;
    let progress = Progress {
        report,
        // the first word reports 0
        last: std::cell::Cell::new(-5),
    };
    let as_int = |v: u32| c_int::try_from(v).map_err(|_| "The image is too large.".to_string());
    let (w, ht, ch) = (
        as_int(page.width)?,
        as_int(page.height)?,
        as_int(page.channels)?,
    );
    unsafe {
        (api.set_psm)(h, psm);
        (api.set_image)(h, page.data.as_ptr(), w, ht, ch, w * ch);
        if let Some(dpi) = dpi {
            (api.set_resolution)(h, dpi);
        }
        let monitor = (api.monitor_create)();
        (api.monitor_set_this)(monitor, std::ptr::from_ref(&progress) as *mut c_void);
        (api.monitor_set_progress_func)(monitor, on_progress);
        let ok = (api.recognize)(h, monitor) == 0;
        (api.monitor_delete)(monitor);
        if ok {
            report(100);
        }
        let blocks = if ok { collect(api, h) } else { Vec::new() };
        (api.clear)(h);
        if !ok {
            return Err("Tesseract could not read the page.".into());
        }
        Ok(json!({ "blocks": blocks }))
    }
}

/// A page's progress, 0 to 100, reported in steps of at least 5.
struct Progress<'a> {
    report: &'a dyn Fn(u32),
    last: std::cell::Cell<i32>,
}

/// Called by Tesseract after each word on the reading thread, `cancel_this` being the
/// `Progress` of `read`, alive for the whole `Recognize` call.
unsafe extern "C" fn on_progress(monitor: Handle, _: c_int, _: c_int, _: c_int, _: c_int) -> bool {
    let Some(api) = api() else { return false };
    let progress = &*((api.monitor_get_this)(monitor) as *const Progress);
    let done = (api.monitor_progress)(monitor);
    if done >= progress.last.get() + 5 {
        progress.last.set(done);
        (progress.report)(done.clamp(0, 100) as u32);
    }
    false
}

unsafe fn collect(api: &Api, h: Handle) -> Vec<Value> {
    let it = (api.iterator)(h);
    if it.is_null() {
        return Vec::new(); // a page with nothing on it
    }
    let page = (api.page_iterator)(it);
    let mut blocks: Vec<Value> = Vec::new();
    loop {
        let (mut x0, mut y0, mut x1, mut y1) = (0, 0, 0, 0);
        if (api.bbox)(page, RIL_WORD, &mut x0, &mut y0, &mut x1, &mut y1) != 0 {
            let starts = |level| (api.at_beginning)(page, level) != 0;
            if starts(RIL_BLOCK) || blocks.is_empty() {
                blocks.push(json!({ "paragraphs": [] }));
            }
            let paragraphs = blocks.last_mut().unwrap()["paragraphs"]
                .as_array_mut()
                .unwrap();
            if starts(RIL_PARA) || paragraphs.is_empty() {
                paragraphs.push(json!({ "lines": [] }));
            }
            let lines = paragraphs.last_mut().unwrap()["lines"]
                .as_array_mut()
                .unwrap();
            if starts(RIL_TEXTLINE) || lines.is_empty() {
                lines.push(json!({ "words": [] }));
            }
            let raw = (api.text)(it, RIL_WORD);
            let text = if raw.is_null() {
                String::new()
            } else {
                let text = CStr::from_ptr(raw).to_string_lossy().into_owned();
                (api.delete_text)(raw);
                text
            };
            lines.last_mut().unwrap()["words"]
                .as_array_mut()
                .unwrap()
                .push(json!({
                    "text": text,
                    "bbox": { "x0": x0, "y0": y0, "x1": x1, "y1": y1 },
                    "confidence": (api.confidence)(it, RIL_WORD),
                }));
        }
        if (api.next)(it, RIL_WORD) == 0 {
            break;
        }
    }
    (api.iterator_delete)(it);
    blocks
}

/// `pdf/tessdata/<hash>` as the page names it; nothing that leaves the assets.
fn tessdata_folder(meta: &Value) -> Result<String, String> {
    let folder = meta["tessdata"].as_str().unwrap_or("").trim_matches('/');
    let safe = folder.split('/').all(|part| {
        !part.is_empty()
            && part != ".."
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    });
    if folder.is_empty() || !safe {
        return Err("The request names no language data folder.".into());
    }
    Ok(folder.to_string())
}

/// Unpacks `<lang>.traineddata.gz` of the assets' `folder` into `cache/folder` once;
/// answers the folder Tesseract reads.
fn ensure_data(
    cache: &Path,
    folder: &str,
    langs: &str,
    asset: impl Fn(&str) -> Option<Vec<u8>>,
) -> Result<PathBuf, String> {
    let dir = cache.join(folder);
    for lang in langs.split('+') {
        let file = dir.join(format!("{lang}.traineddata"));
        if file.is_file() {
            continue;
        }
        let gz = asset(&format!("{folder}/{lang}.traineddata.gz"))
            .ok_or_else(|| format!("The app has no language data for {lang}."))?;
        let mut data = Vec::new();
        flate2::read::GzDecoder::new(gz.as_slice())
            .read_to_end(&mut data)
            .map_err(|e| format!("The language data for {lang} is broken: {e}"))?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        // written aside then renamed: a reader never sees half a file
        // pages of a pool may unpack the same language at once: each writes its own part
        static PART: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        let n = PART.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let part = dir.join(format!(
            "{lang}.traineddata.{}-{n}.part",
            std::process::id()
        ));
        std::fs::write(&part, &data).map_err(|e| e.to_string())?;
        std::fs::rename(&part, &file).map_err(|e| e.to_string())?;
    }
    Ok(dir)
}

fn app() -> Option<&'static AppHandle> {
    APP.get()
}
static APP: OnceLock<AppHandle> = OnceLock::new();

/// Gives the module the app, for its assets and cache folder (lib.rs, setup).
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn asset_bytes(path: &str) -> Option<Vec<u8>> {
    app()?
        .asset_resolver()
        .get(path.to_string())
        .map(|a| a.bytes)
}

fn cache_dir() -> Result<PathBuf, String> {
    let app = app().ok_or("The app is not ready.")?;
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?;
    Ok(dir.join("tessdata"))
}

/// The language codes of `pdf/tessdata/<hash>/<lang>.traineddata.gz` asset paths.
fn langs_in<'a>(paths: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut langs: Vec<String> = paths
        .filter_map(|p| {
            let p = p.trim_start_matches('/').strip_prefix("pdf/tessdata/")?;
            let (_, name) = p.rsplit_once('/')?;
            name.strip_suffix(".traineddata.gz").map(str::to_string)
        })
        .collect();
    langs.sort();
    langs.dedup();
    langs
}

/// The caps part (native-compute.md, OCR): `null` without a library or language data.
pub fn caps() -> Value {
    let Some(api) = api() else { return Value::Null };
    let Some(app) = app() else { return Value::Null };
    let paths: Vec<String> = app
        .asset_resolver()
        .iter()
        .map(|(p, _)| p.to_string())
        .collect();
    let langs = langs_in(paths.iter().map(String::as_str));
    if langs.is_empty() {
        return Value::Null; // a development build serves no embedded assets
    }
    json!({
        "version": api.version,
        "library": if api.bundled { "bundled" } else { "system" },
        "langs": langs,
    })
}

fn recognize(
    bytes: Vec<u8>,
    meta: &Value,
    datapath: &Path,
    report: &dyn Fn(u32),
) -> Result<Value, String> {
    let api = api().ok_or("No Tesseract library.")?;
    let langs = langs_of(meta)?;
    let page = pixels(bytes, meta)?;
    let psm = psm_of(meta)?;
    let dpi = meta["dpi"].as_i64().and_then(|v| c_int::try_from(v).ok());
    let engine = engine(api, datapath, &langs)?;
    let result = read(api, &engine, &page, psm, dpi, report);
    if result.is_ok() {
        // an engine that is to end ends here, outside the idle list's lock
        drop(put_back(datapath, &langs, engine));
    }
    result
}

#[tauri::command]
pub async fn native_ocr_recognize(request: Request<'_>) -> Result<Response, String> {
    let meta = super::request_meta(&request)?;
    let bytes = crate::body_bytes(request.body())
        .ok_or("The request has no body.")?
        .into_owned();
    super::blocking(move || {
        let langs = langs_of(&meta)?;
        let datapath = ensure_data(&cache_dir()?, &tessdata_folder(&meta)?, &langs, asset_bytes)?;
        // the page's progress as the `native-ocr-progress` event, named by the page's `job`
        let job = meta["job"].clone();
        let report = |progress: u32| {
            if let (Some(app), false) = (app(), job.is_null()) {
                let _ = app.emit(PROGRESS_EVENT, json!({ "job": job, "progress": progress }));
            }
        };
        let result = recognize(bytes, &meta, &datapath, &report)?;
        serde_json::to_vec(&result)
            .map(Response::new)
            .map_err(|e| e.to_string())
    })
    .await?
}

#[tauri::command]
pub async fn native_ocr_release(request: Request<'_>) -> Result<(), String> {
    let meta = super::request_meta(&request)?;
    let langs = langs_of(&meta)?;
    let datapath = cache_dir()?.join(tessdata_folder(&meta)?);
    super::blocking(move || drop(release(datapath, langs))).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../..");

    fn eng_asset(path: &str) -> Option<Vec<u8>> {
        let name = path.rsplit('/').next()?;
        std::fs::read(format!("{ROOT}/apps/pdf/assets/tessdata/{name}")).ok()
    }

    /// The test data folder with `langs` unpacked, or None (and a note) without a library.
    fn ready_with(langs: &str) -> Option<PathBuf> {
        if api().is_none() {
            eprintln!("no Tesseract 5 library (GLADOFFICE_TESSERACT_LIB): skipped");
            return None;
        }
        // a folder name outside ASCII, as a cache under a Chinese user name
        let cache =
            std::env::temp_dir().join(format!("gladoffice-ocr-测试-{}", std::process::id()));
        Some(ensure_data(&cache, "pdf/tessdata/test", langs, eng_asset).unwrap())
    }

    fn recognize(bytes: Vec<u8>, meta: &Value, datapath: &Path) -> Result<Value, String> {
        super::recognize(bytes, meta, datapath, &|_| {})
    }

    #[test]
    fn a_page_reports_its_progress_and_two_languages_read_from_files() {
        let Some(data) = ready_with("eng+fra") else {
            return;
        };
        let steps = std::cell::RefCell::new(Vec::new());
        let meta = json!({ "langs": ["eng"] });
        super::recognize(fixture(), &meta, &data, &|p| steps.borrow_mut().push(p)).unwrap();
        let steps = steps.into_inner();
        assert!(!steps.is_empty(), "no progress");
        assert!(steps.windows(2).all(|w| w[0] < w[1]) && *steps.last().unwrap() <= 100);
        let two = recognize(fixture(), &json!({ "langs": ["eng", "fra"] }), &data).unwrap();
        assert_eq!(words(&two).len(), 9);
    }

    fn ready() -> Option<PathBuf> {
        ready_with("eng")
    }

    fn fixture() -> Vec<u8> {
        std::fs::read(concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/tests/fixtures/ocr-eng.png"
        ))
        .unwrap()
    }

    fn words(result: &Value) -> Vec<String> {
        let mut out = Vec::new();
        for b in result["blocks"].as_array().unwrap() {
            for p in b["paragraphs"].as_array().unwrap() {
                for l in p["lines"].as_array().unwrap() {
                    for w in l["words"].as_array().unwrap() {
                        assert!(w["bbox"]["x1"].as_i64() >= w["bbox"]["x0"].as_i64());
                        assert!(w["confidence"].as_f64().unwrap() >= 0.0);
                        out.push(w["text"].as_str().unwrap().to_string());
                    }
                }
            }
        }
        out
    }

    #[test]
    fn recognize_reads_a_rendered_english_line() {
        let Some(data) = ready() else { return };
        let result = recognize(fixture(), &json!({ "langs": ["eng"] }), &data).unwrap();
        assert_eq!(
            words(&result).join(" "),
            "The quick brown fox jumps over the lazy dog"
        );
        let lines: usize = result["blocks"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|b| b["paragraphs"].as_array().unwrap())
            .map(|p| p["lines"].as_array().unwrap().len())
            .sum();
        assert_eq!(lines, 1);
    }

    #[test]
    fn a_raw_grey_image_reads_like_its_png() {
        let Some(data) = ready() else { return };
        let png = decode_png(&fixture()).unwrap();
        let grey: Vec<u8> = png
            .data
            .chunks_exact(png.channels as usize)
            .map(|p| p[0])
            .collect();
        let meta =
            json!({ "langs": ["eng"], "format": "grey", "width": png.width, "height": png.height });
        let raw = recognize(grey, &meta, &data).unwrap();
        let from_png = recognize(fixture(), &json!({ "langs": ["eng"] }), &data).unwrap();
        assert_eq!(words(&raw), words(&from_png));
    }

    #[test]
    fn a_page_mode_outside_tesseracts_range_is_an_error() {
        assert_eq!(psm_of(&json!({})), Ok(PSM_SINGLE_BLOCK));
        assert_eq!(psm_of(&json!({ "psm": 0 })), Ok(0));
        assert_eq!(psm_of(&json!({ "psm": 13 })), Ok(13));
        for bad in [
            json!(-1),
            json!(14),
            json!(i64::MAX),
            json!("6"),
            json!(6.5),
        ] {
            assert!(psm_of(&json!({ "psm": bad })).is_err());
        }
    }

    #[test]
    fn a_folder_is_used_in_place_never_copied() {
        let dir = std::env::temp_dir().join("tessdata-\u{6570}\u{636e}");
        assert_eq!(
            narrow_path(Path::new("/data/tessdata")).unwrap(),
            Path::new("/data/tessdata")
        );
        if !cfg!(windows) {
            assert_eq!(narrow_path(&dir).unwrap(), dir);
        }
    }

    #[test]
    fn meta_without_langs_is_an_error() {
        assert!(langs_of(&json!({})).is_err());
        assert!(langs_of(&json!({ "langs": ["../eng"] })).is_err());
        assert_eq!(
            langs_of(&json!({ "langs": ["eng", "chi_sim"] })).unwrap(),
            "eng+chi_sim"
        );
        assert!(tessdata_folder(&json!({ "tessdata": "pdf/../etc" })).is_err());
        assert_eq!(
            tessdata_folder(&json!({ "tessdata": "/pdf/tessdata/abc123/" })).unwrap(),
            "pdf/tessdata/abc123"
        );
        let raw = json!({ "format": "grey", "width": 2, "height": 2 });
        assert!(pixels(vec![0; 3], &raw).is_err());
    }

    #[test]
    fn language_data_unpacks_once_into_the_cache() {
        let cache =
            std::env::temp_dir().join(format!("gladoffice-ocr-cache-{}", std::process::id()));
        let reads = std::cell::Cell::new(0);
        let asset = |p: &str| {
            reads.set(reads.get() + 1);
            eng_asset(p)
        };
        let dir = ensure_data(&cache, "pdf/tessdata/x", "eng", asset).unwrap();
        ensure_data(&cache, "pdf/tessdata/x", "eng", asset).unwrap();
        assert_eq!(reads.get(), 1);
        assert!(
            std::fs::metadata(dir.join("eng.traineddata"))
                .unwrap()
                .len()
                > 1_000_000
        );
        assert!(ensure_data(&cache, "pdf/tessdata/x", "xyz", asset).is_err());
        std::fs::remove_dir_all(&cache).unwrap();
    }

    #[test]
    fn a_release_during_a_page_ends_that_engine_when_it_comes_back() {
        let dir = PathBuf::from("/release-test");
        let lang = "eng".to_string();
        // TessBaseAPIDelete(nullptr) deletes nothing
        assert!(release(dir.clone(), lang.clone()).is_none());
        assert!(put_back(&dir, &lang, Engine(std::ptr::null_mut())).is_some());
        assert!(put_back(&dir, &lang, Engine(std::ptr::null_mut())).is_none());
        assert!(release(dir.clone(), lang.clone()).is_some());
    }

    #[test]
    fn asset_paths_list_the_languages() {
        let paths = [
            "/index.html",
            "/pdf/tessdata/ab12/eng.traineddata.gz",
            "pdf/tessdata/ab12/chi_sim.traineddata.gz",
        ];
        assert_eq!(langs_in(paths.into_iter()), ["chi_sim", "eng"]);
    }

    /// The pages of GLADOFFICE_OCR_PAGES (a folder of PNGs) in GLADOFFICE_OCR_LANG on one and
    /// on four engines, 3 runs each, engines loaded first (native-compute.md, OCR).
    /// Run with `-- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn ocr_throughput() {
        let lang = std::env::var("GLADOFFICE_OCR_LANG").unwrap_or("eng".into());
        let Some(data) = ready_with(&lang) else {
            return;
        };
        let dir = std::env::var("GLADOFFICE_OCR_PAGES").expect("GLADOFFICE_OCR_PAGES");
        let mut files: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        files.sort();
        let pages: Vec<Vec<u8>> = files.iter().map(|f| std::fs::read(f).unwrap()).collect();
        let meta = json!({ "langs": [lang] });
        let read_all = |threads: usize, pages: &[Vec<u8>]| {
            let next = std::sync::atomic::AtomicUsize::new(0);
            let count = std::sync::atomic::AtomicUsize::new(0);
            std::thread::scope(|s| {
                for _ in 0..threads {
                    s.spawn(|| loop {
                        let i = next.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
                        let Some(page) = pages.get(i) else { break };
                        let result = recognize(page.clone(), &meta, &data).unwrap();
                        let n = words(&result)
                            .iter()
                            .filter(|w| !w.trim().is_empty())
                            .count();
                        count.fetch_add(n, std::sync::atomic::Ordering::SeqCst);
                    });
                }
            });
            count.into_inner()
        };
        for threads in [1usize, 4] {
            read_all(threads, &vec![pages[0].clone(); threads]);
            for run in 0..3 {
                let load = std::fs::read_to_string("/proc/loadavg").unwrap_or_default();
                let start = std::time::Instant::now();
                let words = read_all(threads, &pages);
                println!(
                    "{} pages, {threads} engines, run {run}: {:.2} s, {words} words, load {}",
                    pages.len(),
                    start.elapsed().as_secs_f64(),
                    load.split(' ').next().unwrap_or("?")
                );
            }
        }
    }

    /// Resident memory of 1 to 4 engines in GLADOFFICE_OCR_LANG, loaded and after reading the
    /// first page of GLADOFFICE_OCR_PAGES (native-compute.md, OCR). Linux only (/proc).
    /// Run alone with `-- --ignored --nocapture`.
    #[test]
    #[ignore]
    fn ocr_memory() {
        let lang = std::env::var("GLADOFFICE_OCR_LANG").unwrap_or("eng".into());
        let Some(data) = ready_with(&lang) else {
            return;
        };
        let rss = || {
            let status = std::fs::read_to_string("/proc/self/status").unwrap();
            let line = status.lines().find(|l| l.starts_with("VmRSS:")).unwrap();
            line.split_whitespace()
                .nth(1)
                .unwrap()
                .parse::<u64>()
                .unwrap()
                / 1024
        };
        let dir = std::env::var("GLADOFFICE_OCR_PAGES").expect("GLADOFFICE_OCR_PAGES");
        let mut files: Vec<_> = std::fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().path())
            .collect();
        files.sort();
        let page = pixels(std::fs::read(&files[0]).unwrap(), &json!({})).unwrap();
        let api = api().unwrap();
        let base = rss();
        let mut engines = Vec::new();
        for n in 1..=4 {
            engines.push(engine(api, &data, &lang).unwrap());
            let loaded = rss();
            read(
                api,
                engines.last().unwrap(),
                &page,
                PSM_SINGLE_BLOCK,
                None,
                &|_| {},
            )
            .unwrap();
            println!(
                "{n} engines: +{} MB loaded, +{} MB after a page",
                loaded - base,
                rss() - base
            );
        }
    }
}
