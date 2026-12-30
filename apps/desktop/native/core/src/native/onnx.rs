// SPDX-License-Identifier: Apache-2.0
// AI inference in the native ONNX Runtime (docs/spec/native-compute.md, ONNX Runtime): the
// library shipped beside the app, opened once; sessions the page opens with the model's
// bytes and runs with raw tensors.
use std::collections::HashMap;
#[cfg(windows)]
use std::path::Path;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use ort::ep::{self, ExecutionProvider, ExecutionProviderDispatch};
use ort::session::{Session, SessionInputValue};
use ort::value::{DynValue, Tensor, TensorElementType, ValueType};
use serde::Deserialize;
use serde_json::{json, Value};

/// Sessions kept open at once; the least recently used one closes first (each holds its
/// model's weights, on the GPU too).
const MAX_SESSIONS: usize = 4;

/// Names a session keeps outputs under (native-compute.md, Commands, Kept values): a decoder
/// needs six, and each may hold a model's whole attention cache.
const MAX_KEPT: usize = 8;

/// The pinned runtime's file name, as `scripts/onnxruntime.mjs` stages it.
#[cfg(target_os = "linux")]
const LIBRARY: &str = "libonnxruntime.so.1";
#[cfg(target_os = "macos")]
const LIBRARY: &str = "libonnxruntime.dylib";
#[cfg(windows)]
const LIBRARY: &str = "onnxruntime.dll";
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
const LIBRARY: &str = "";

/// In the app's resources (`Host::resources`).
fn library_path() -> Option<PathBuf> {
    // development and tests only: a release build opens nothing its environment names
    #[cfg(any(debug_assertions, test))]
    if let Some(path) = std::env::var_os("ORT_DYLIB_PATH") {
        return Some(PathBuf::from(path));
    }
    crate::host::resource_folders()
        .into_iter()
        .map(|folder| folder.join("onnxruntime").join(LIBRARY))
        .find(|path| path.is_file())
}

/// The providers the opened runtime may use, in the order a load tries them; `None` when
/// there is no runtime or it failed to open.
fn providers() -> Option<&'static [&'static str]> {
    static PROVIDERS: OnceLock<Option<Vec<&'static str>>> = OnceLock::new();
    PROVIDERS
        .get_or_init(|| {
            let path = library_path()?;
            #[cfg(windows)]
            load_beside(&path);
            // ort checks the library's API version and refuses an older one
            let builder = ort::init_from(&path).ok()?;
            // ONNX Runtime's Windows build logs telemetry events Windows may send to
            // Microsoft (its docs/Privacy.md); the app sends nothing anywhere
            builder
                .with_name("gladoffice")
                .with_telemetry(false)
                .commit();
            let has = |ep: &dyn ExecutionProvider| ep.is_available().unwrap_or(false);
            Some(provider_list(
                has(&ep::CUDA::default()) && cuda_runtime_present(),
                has(&ep::DirectML::default()) && directml_present(),
            ))
        })
        .as_deref()
}

/// The caps list: the runtime's providers whose own libraries open, GPUs first, CPU last.
/// Core ML is left out: it opened the Smart Denoise model and answered a wrong picture without
/// an error (docs/spec/native-compute.md).
fn provider_list(cuda: bool, directml: bool) -> Vec<&'static str> {
    [
        ("cuda", cuda),
        ("directml", directml),
        ("cpu", true),
    ]
    .into_iter()
    .filter_map(|(name, present)| present.then_some(name))
    .collect()
}

/// NVIDIA's own libraries, which the app never ships: ONNX Runtime's CUDA provider is
/// listed in a GPU build whether or not the user has them.
#[cfg(target_os = "linux")]
fn cuda_runtime_present() -> bool {
    ["libcudart.so.13", "libcublas.so.13"].iter().all(|name| {
        let name = std::ffi::CString::new(*name).unwrap();
        // SAFETY: dlopen with a NUL-terminated name; the handle is closed at once
        unsafe {
            let handle = libc::dlopen(name.as_ptr(), libc::RTLD_LAZY | libc::RTLD_LOCAL);
            if handle.is_null() {
                return false;
            }
            libc::dlclose(handle);
            true
        }
    })
}

#[cfg(not(target_os = "linux"))]
fn cuda_runtime_present() -> bool {
    true
}

/// DirectML.dll, beside the runtime or Windows' own: ONNX Runtime's DirectML build lists
/// the provider even where the DLL does not load.
#[cfg(windows)]
fn directml_present() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::FreeLibrary;
    use windows::Win32::System::LibraryLoader::{LoadLibraryExW, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS};
    // SAFETY: a constant name; this reference is freed at once (load_beside keeps its own)
    unsafe {
        match LoadLibraryExW(w!("DirectML.dll"), None, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS) {
            Ok(module) => {
                let _ = FreeLibrary(module);
                true
            }
            Err(_) => false,
        }
    }
}

/// Loads the app's DirectML.dll (when shipped) and the runtime with their own folder in the
/// search for their imports: Windows otherwise looks beside the executable, not beside a DLL
/// opened by its full path. Scoped to these loads, unlike SetDllDirectoryW. The modules stay
/// loaded for the process's life, so ort's open and the provider's later DirectML.dll load
/// find them by name.
#[cfg(windows)]
fn load_beside(library: &Path) {
    use windows::Win32::System::LibraryLoader::{
        LoadLibraryExW, LOAD_LIBRARY_SEARCH_DEFAULT_DIRS, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR,
    };
    let directml = library.with_file_name("DirectML.dll");
    for path in [directml.as_path(), library] {
        if !path.is_file() {
            continue;
        }
        let path = windows::core::HSTRING::from(path.as_os_str());
        // SAFETY: a NUL-terminated absolute path; the handle is kept, never freed
        let _ = unsafe {
            LoadLibraryExW(
                &path,
                None,
                LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS,
            )
        };
    }
}

#[cfg(not(windows))]
fn directml_present() -> bool {
    false
}

/// The probe's `onnx` part (native-compute.md, Capability probe).
pub fn caps() -> Value {
    match providers() {
        Some(list) => json!({ "providers": list, "unorm8": true, "keep": true }),
        None => Value::Null,
    }
}

fn dispatch(provider: &str) -> Option<ExecutionProviderDispatch> {
    Some(match provider {
        "cuda" => ep::CUDA::default().build(),
        "directml" => ep::DirectML::default().build(),
        _ => return None,
    })
}

struct Open {
    id: u32,
    session: Arc<Mutex<Session>>,
    /// outputs that stay here between runs, by the caller's names
    kept: HashMap<String, Arc<DynValue>>,
}

/// The open sessions, the most recently used last.
#[derive(Default)]
struct Sessions {
    next: u32,
    open: Vec<Open>,
}

/// Locked; a map a panic left poisoned is still whole (each change is one Vec step), so it is
/// used as it stands (native-compute.md, A panic is an error).
fn sessions() -> std::sync::MutexGuard<'static, Sessions> {
    static SESSIONS: OnceLock<Mutex<Sessions>> = OnceLock::new();
    SESSIONS
        .get_or_init(Default::default)
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl Sessions {
    fn insert(&mut self, session: Session) -> u32 {
        self.next = self.next.wrapping_add(1);
        if self.open.len() >= MAX_SESSIONS {
            self.open.remove(0);
        }
        self.open.push(Open {
            id: self.next,
            session: Arc::new(Mutex::new(session)),
            kept: HashMap::new(),
        });
        self.next
    }

    fn take(&mut self, id: u32) -> Option<Arc<Mutex<Session>>> {
        let index = self.open.iter().position(|open| open.id == id)?;
        let open = self.open.remove(index);
        let session = open.session.clone();
        self.open.push(open);
        Some(session)
    }

    /// A value session `id` keeps, which counts as a use of that session.
    fn kept(&mut self, id: u32, name: &str) -> Option<Arc<DynValue>> {
        self.take(id)?;
        self.open.last()?.kept.get(name).cloned()
    }

    fn keep(&mut self, id: u32, values: Vec<(String, DynValue)>) -> Result<(), String> {
        let open = self.open.iter_mut().find(|open| open.id == id);
        let kept = &mut open.ok_or("The session is not open.")?.kept;
        let new = values.iter().filter(|(name, _)| !kept.contains_key(name));
        if kept.len() + new.count() > MAX_KEPT {
            return Err(format!("A session keeps at most {MAX_KEPT} values."));
        }
        kept.extend(
            values
                .into_iter()
                .map(|(name, value)| (name, Arc::new(value))),
        );
        Ok(())
    }

    fn release(&mut self, id: u32) {
        self.open.retain(|open| open.id != id);
    }
}

#[derive(Deserialize, Default)]
struct LoadMeta {
    threads: Option<usize>,
    providers: Option<Vec<String>>,
}

fn dtype_name(ty: TensorElementType) -> Option<&'static str> {
    Some(match ty {
        TensorElementType::Float32 => "float32",
        TensorElementType::Int64 => "int64",
        TensorElementType::Int32 => "int32",
        TensorElementType::Uint8 => "uint8",
        TensorElementType::Int8 => "int8",
        TensorElementType::Bool => "bool",
        _ => return None,
    })
}

fn outlet(name: &str, ty: &ValueType) -> Value {
    match ty {
        ValueType::Tensor { ty, shape, .. } => json!({
            "name": name,
            "dtype": dtype_name(*ty).unwrap_or(""),
            "dims": shape.iter().collect::<Vec<_>>(),
        }),
        _ => json!({ "name": name, "dtype": "", "dims": [] }),
    }
}

/// The providers a load tries: the caller's, in the caller's order, that the runtime has.
fn provider_order(available: &[&'static str], wanted: Option<&[String]>) -> Vec<&'static str> {
    match wanted {
        Some(wanted) => wanted
            .iter()
            .filter_map(|w| available.iter().copied().find(|p| p == w))
            .fold(Vec::new(), |mut order, p| {
                if !order.contains(&p) {
                    order.push(p);
                }
                order
            }),
        None => available.to_vec(),
    }
}

/// Opens a session on the first provider of `order` that takes the model.
fn open(model: &[u8], meta: &LoadMeta) -> Result<(Session, &'static str), String> {
    let available = providers().ok_or("ONNX Runtime is not available.")?;
    let order = provider_order(available, meta.providers.as_deref());
    let mut last = String::from("No provider was asked for.");
    for provider in order {
        let attempt = (|| {
            let mut builder = Session::builder().map_err(|e| e.to_string())?;
            if let Some(threads) = meta.threads {
                builder = builder
                    .with_intra_threads(threads)
                    .map_err(|e| e.to_string())?;
            }
            if provider == "directml" {
                // ONNX Runtime's DirectML provider supports neither (its documentation)
                builder = builder
                    .with_memory_pattern(false)
                    .map_err(|e| e.to_string())?
                    .with_parallel_execution(false)
                    .map_err(|e| e.to_string())?;
            }
            if let Some(ep) = dispatch(provider) {
                builder = builder
                    .with_execution_providers([ep.error_on_failure()])
                    .map_err(|e| e.to_string())?;
            }
            builder.commit_from_memory(model).map_err(|e| e.to_string())
        })();
        match attempt {
            Ok(session) => return Ok((session, provider)),
            Err(error) => last = format!("{provider}: {error}"),
        }
    }
    Err(last)
}

fn load(model: &[u8], meta: &LoadMeta) -> Result<Value, String> {
    let (session, provider) = open(model, meta)?;
    let inputs: Vec<Value> = session
        .inputs()
        .iter()
        .map(|o| outlet(o.name(), o.dtype()))
        .collect();
    let outputs: Vec<Value> = session
        .outputs()
        .iter()
        .map(|o| outlet(o.name(), o.dtype()))
        .collect();
    let id = sessions().insert(session);
    Ok(json!({ "session": id, "provider": provider, "inputs": inputs, "outputs": outputs }))
}

#[derive(Deserialize)]
struct TensorMeta {
    name: String,
    /// a value a session keeps: the other fields are then absent
    kept: Option<KeptMeta>,
    #[serde(default)]
    dtype: String,
    #[serde(default)]
    dims: Vec<i64>,
    #[serde(default)]
    offset: usize,
    #[serde(default)]
    length: usize,
    /// a float32 input sent as one byte an element (native-compute.md, Commands)
    #[serde(default)]
    unorm8: bool,
}

/// The value session `session` keeps under `name`.
#[derive(Deserialize)]
struct KeptMeta {
    session: u32,
    name: String,
}

#[derive(Deserialize)]
struct RunMeta {
    session: u32,
    inputs: Vec<TensorMeta>,
    outputs: Option<Vec<String>>,
    /// the block side the float32 outputs are answered as bytes over
    unorm8: Option<usize>,
    /// outputs that stay in this session under the names given, instead of being answered
    #[serde(default)]
    keep: HashMap<String, String>,
}

/// An input: its bytes from the body, or a value that never left.
enum Input {
    Sent(DynValue),
    Kept(Arc<DynValue>),
}

fn input_of(meta: &TensorMeta, body: &[u8]) -> Result<Input, String> {
    match &meta.kept {
        Some(from) => sessions()
            .kept(from.session, &from.name)
            .map(Input::Kept)
            .ok_or_else(|| format!("The value {} is not kept.", from.name)),
        None => tensor(meta, body).map(Input::Sent),
    }
}

fn size_of(dtype: &str) -> Option<usize> {
    Some(match dtype {
        "float32" | "int32" => 4,
        "int64" => 8,
        "uint8" | "int8" | "bool" => 1,
        _ => return None,
    })
}

fn tensor(meta: &TensorMeta, body: &[u8]) -> Result<DynValue, String> {
    if meta.unorm8 && meta.dtype != "float32" {
        return Err(format!(
            "The tensor {} is unorm8 but not float32.",
            meta.name
        ));
    }
    let size = match meta.unorm8 {
        true => Some(1),
        false => size_of(&meta.dtype),
    }
    .ok_or_else(|| format!("The tensor type {} is not supported.", meta.dtype))?;
    let count = meta.dims.iter().try_fold(1usize, |n, &d| {
        usize::try_from(d).ok().and_then(|d| n.checked_mul(d))
    });
    if count.and_then(|n| n.checked_mul(size)) != Some(meta.length) {
        return Err(format!(
            "The tensor {}'s length does not match its dims.",
            meta.name
        ));
    }
    let bytes = meta
        .offset
        .checked_add(meta.length)
        .and_then(|end| body.get(meta.offset..end))
        .ok_or_else(|| format!("The tensor {} runs past the body.", meta.name))?;
    let dims = meta.dims.clone();
    macro_rules! from_le {
        ($t:ty, $n:literal) => {
            Tensor::from_array((
                dims,
                bytes
                    .chunks_exact($n)
                    .map(|c| <$t>::from_le_bytes(c.try_into().unwrap()))
                    .collect::<Vec<$t>>(),
            ))
            .map(|t| t.into_dyn())
        };
    }
    match meta.dtype.as_str() {
        // f64 then f32, as the page's Float32Array stores byte / 255
        "float32" if meta.unorm8 => Tensor::from_array((
            dims,
            bytes
                .iter()
                .map(|&b| (f64::from(b) / 255.0) as f32)
                .collect::<Vec<_>>(),
        ))
        .map(|t| t.into_dyn()),
        "float32" => from_le!(f32, 4),
        "int64" => from_le!(i64, 8),
        "int32" => from_le!(i32, 4),
        "uint8" => Tensor::from_array((dims, bytes.to_vec())).map(|t| t.into_dyn()),
        "int8" => Tensor::from_array((dims, bytes.iter().map(|&b| b as i8).collect::<Vec<_>>()))
            .map(|t| t.into_dyn()),
        _ => Tensor::from_array((dims, bytes.iter().map(|&b| b != 0).collect::<Vec<_>>()))
            .map(|t| t.into_dyn()),
    }
    .map_err(|e| e.to_string())
}

/// Appends a tensor's elements, little-endian, and answers its dtype and dims.
fn write_tensor(value: &DynValue, out: &mut Vec<u8>) -> Result<(&'static str, Vec<i64>), String> {
    let ty = value.dtype().tensor_type().and_then(dtype_name);
    macro_rules! to_le {
        ($t:ty) => {{
            let (shape, data) = value
                .try_extract_tensor::<$t>()
                .map_err(|e| e.to_string())?;
            for item in data {
                out.extend_from_slice(&item.to_le_bytes());
            }
            shape.to_vec()
        }};
    }
    let dims = match ty {
        Some("float32") => to_le!(f32),
        Some("int64") => to_le!(i64),
        Some("int32") => to_le!(i32),
        Some("uint8") => to_le!(u8),
        Some("int8") => to_le!(i8),
        Some("bool") => {
            let (shape, data) = value
                .try_extract_tensor::<bool>()
                .map_err(|e| e.to_string())?;
            out.extend(data.iter().map(|&b| b as u8));
            shape.to_vec()
        }
        _ => return Err("An output's type is not supported.".into()),
    };
    Ok((ty.unwrap_or_default(), dims))
}

/// Appends a float32 `[N, C, H, W]` output as bytes `[N, C, H/block, W/block]`
/// (native-compute.md, Commands).
fn write_unorm8(value: &DynValue, block: usize, out: &mut Vec<u8>) -> Result<Vec<i64>, String> {
    let (shape, data) = value
        .try_extract_tensor::<f32>()
        .map_err(|e| e.to_string())?;
    let side = |d: i64| {
        usize::try_from(d)
            .ok()
            .filter(|&d| block > 0 && d % block == 0)
    };
    let &[n, c, h, w] = &shape[..] else {
        return Err("An unorm8 output is not [N, C, H, W].".into());
    };
    let (Some(height), Some(width)) = (side(h), side(w)) else {
        return Err(format!(
            "An unorm8 output's sides are not multiples of {block}."
        ));
    };
    unorm8_blocks(data, height, width, block, out);
    Ok(vec![n, c, h / block as i64, w / block as i64])
}

/// The page's `toUnorm8` (packages/cutout/src/upscale-tiles.ts), bit for bit: each block's
/// values clamped to 0..1 (NaN stays NaN), summed in f64 row by row, then
/// round(sum / block² × 255), NaN giving 0.
fn unorm8_blocks(data: &[f32], height: usize, width: usize, block: usize, out: &mut Vec<u8>) {
    let area = (block * block) as f64;
    out.reserve(data.len() / (block * block));
    for plane in data.chunks_exact(height * width) {
        for y in (0..height).step_by(block) {
            for x in (0..width).step_by(block) {
                let mut sum = 0.0f64;
                for by in 0..block {
                    let row = (y + by) * width + x;
                    for &v in &plane[row..row + block] {
                        sum += f64::from(v).clamp(0.0, 1.0);
                    }
                }
                out.push((sum / area * 255.0).round() as u8);
            }
        }
    }
}

fn run(meta: &RunMeta, body: &[u8]) -> Result<Vec<u8>, String> {
    let session = sessions()
        .take(meta.session)
        .ok_or("The session is not open.")?;
    let inputs = meta
        .inputs
        .iter()
        .map(|t| Ok((t.name.clone(), input_of(t, body)?)))
        .collect::<Result<Vec<_>, String>>()?;
    // a panic mid-run leaves its session in an unknown state: it is closed, and the page
    // loads the model again on this answer
    let Ok(mut session) = session.lock() else {
        sessions().release(meta.session);
        return Err("The session is not open.".into());
    };
    let names: Vec<String> = match &meta.outputs {
        Some(names) => names.clone(),
        None => session
            .outputs()
            .iter()
            .map(|o| o.name().to_string())
            .filter(|name| !meta.keep.contains_key(name))
            .collect(),
    };
    let feeds: Vec<(&str, SessionInputValue)> = inputs
        .iter()
        .map(|(name, input)| {
            let value = match input {
                Input::Sent(value) => value,
                Input::Kept(value) => value.as_ref(),
            };
            (name.as_str(), value.into())
        })
        .collect();
    let start = Instant::now();
    let mut results = session.run(feeds).map_err(|e| e.to_string())?;
    let ms = start.elapsed().as_secs_f64() * 1e3;
    let mut bytes = Vec::new();
    let mut outputs = Vec::with_capacity(names.len());
    for name in &names {
        let value = results
            .remove(name.as_str())
            .ok_or_else(|| format!("The model has no output {name}."))?;
        let offset = bytes.len();
        let (dtype, dims) = match meta.unorm8 {
            Some(block) => ("uint8", write_unorm8(&value, block, &mut bytes)?),
            None => write_tensor(&value, &mut bytes)?,
        };
        outputs.push(json!({
            "name": name, "dtype": dtype, "dims": dims,
            "offset": offset, "length": bytes.len() - offset,
        }));
    }
    let mut kept = Vec::with_capacity(meta.keep.len());
    for (name, under) in &meta.keep {
        let value = results
            .remove(name.as_str())
            .ok_or_else(|| format!("The model has no output {name}."))?;
        kept.push((under.clone(), value));
    }
    if !kept.is_empty() {
        sessions().keep(meta.session, kept)?;
    }
    super::encode_frame(&json!({ "outputs": outputs, "ms": ms }), &bytes)
}

pub async fn native_onnx_load(meta: Value, body: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let meta: LoadMeta = match meta {
        Value::Null => LoadMeta::default(),
        meta => serde_json::from_value(meta).map_err(|e| e.to_string())?,
    };
    let body = body.map(<[u8]>::to_vec);
    super::blocking(move || {
        let model = body
            .filter(|b| !b.is_empty())
            .ok_or("The request has no model.")?;
        load(&model, &meta)
    })
    .await?
    .map(|answer| answer.to_string().into_bytes())
}

pub async fn native_onnx_run(meta: Value, body: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let meta: RunMeta = serde_json::from_value(meta).map_err(|e| e.to_string())?;
    let body = body.map(<[u8]>::to_vec).unwrap_or_default();
    super::blocking(move || run(&meta, &body)).await?
}

/// Async: dropping a GPU session frees the provider's handles, kept off the UI thread.
pub async fn native_onnx_release(meta: Value, _body: Option<&[u8]>) -> Result<Vec<u8>, String> {
    super::blocking(move || release(&meta)).await??;
    Ok(Vec::new())
}

/// Closes the session `{ "session": n }` names; one that is not open is no error.
fn release(meta: &Value) -> Result<(), String> {
    let id = meta["session"]
        .as_u64()
        .and_then(|id| u32::try_from(id).ok())
        .ok_or("The request names no session.")?;
    sessions().release(id);
    Ok(())
}

#[cfg(test)]
#[path = "onnx_tests.rs"]
mod tests;
