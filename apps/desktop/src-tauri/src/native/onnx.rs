// SPDX-License-Identifier: Apache-2.0
// AI inference in the native ONNX Runtime (docs/spec/native-compute.md, ONNX Runtime): the
// library shipped beside the app, opened once; sessions the page opens with the model's
// bytes and runs with raw tensors.
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Instant;

use ort::ep::{self, ExecutionProvider, ExecutionProviderDispatch};
use ort::session::Session;
use ort::value::{DynValue, Tensor, TensorElementType, ValueType};
use serde::Deserialize;
use serde_json::{json, Value};
use tauri::ipc::{Request, Response};
use tauri::Manager;

/// Sessions kept open at once; the least recently used one closes first (each holds its
/// model's weights, on the GPU too).
const MAX_SESSIONS: usize = 4;

/// The pinned runtime's file name, as `scripts/onnxruntime.mjs` stages it.
#[cfg(target_os = "linux")]
const LIBRARY: &str = "libonnxruntime.so.1";
#[cfg(target_os = "macos")]
const LIBRARY: &str = "libonnxruntime.dylib";
#[cfg(windows)]
const LIBRARY: &str = "onnxruntime.dll";
#[cfg(not(any(target_os = "linux", target_os = "macos", windows)))]
const LIBRARY: &str = "";

/// Where the app's resources are, relative to its executable (Tauri's resource folder:
/// beside it on Windows, the package's lib folder on Linux, Resources in a macOS bundle).
fn library_path() -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("ORT_DYLIB_PATH") {
        return Some(PathBuf::from(path));
    }
    let exe = std::env::current_exe().ok()?;
    let dir = exe.parent()?;
    [
        dir.join("onnxruntime"),
        dir.join("../lib/gladoffice/onnxruntime"),
        dir.join("../Resources/onnxruntime"),
    ]
    .into_iter()
    .map(|folder| folder.join(LIBRARY))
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
            search_beside(&path);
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
                has(&ep::CoreML::default()),
            ))
        })
        .as_deref()
}

/// The caps list: the runtime's providers whose own libraries open, GPUs first, CPU last.
fn provider_list(cuda: bool, directml: bool, coreml: bool) -> Vec<&'static str> {
    [
        ("cuda", cuda),
        ("directml", directml),
        ("coreml", coreml),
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
    use windows::Win32::System::LibraryLoader::LoadLibraryW;
    // SAFETY: a constant name; the module is freed at once
    unsafe {
        match LoadLibraryW(w!("DirectML.dll")) {
            Ok(module) => {
                let _ = FreeLibrary(module);
                true
            }
            Err(_) => false,
        }
    }
}

/// Windows looks for a DLL's own imports (DirectML.dll, the providers) beside the
/// executable, not beside the DLL that ort opens by its full path.
#[cfg(windows)]
fn search_beside(library: &Path) {
    if let Some(folder) = library.parent() {
        let folder = windows::core::HSTRING::from(folder.as_os_str());
        // SAFETY: a NUL-terminated path the call copies
        let _ = unsafe { windows::Win32::System::LibraryLoader::SetDllDirectoryW(&folder) };
    }
}

#[cfg(not(windows))]
fn directml_present() -> bool {
    false
}

/// The probe's `onnx` part (native-compute.md, Capability probe).
pub fn caps() -> Value {
    match providers() {
        Some(list) => json!({ "providers": list }),
        None => Value::Null,
    }
}

fn dispatch(provider: &str) -> Option<ExecutionProviderDispatch> {
    Some(match provider {
        "cuda" => ep::CUDA::default().build(),
        "directml" => ep::DirectML::default().build(),
        "coreml" => ep::CoreML::default().build(),
        _ => return None,
    })
}

struct Open {
    id: u32,
    session: Arc<Mutex<Session>>,
}

/// The open sessions, the most recently used last.
#[derive(Default)]
struct Sessions {
    next: u32,
    open: Vec<Open>,
}

fn sessions() -> &'static Mutex<Sessions> {
    static SESSIONS: OnceLock<Mutex<Sessions>> = OnceLock::new();
    SESSIONS.get_or_init(Default::default)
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

    fn release(&mut self, id: u32) {
        self.open.retain(|open| open.id != id);
    }
}

#[derive(Deserialize, Default)]
struct LoadMeta {
    path: Option<String>,
    threads: Option<usize>,
    providers: Option<Vec<String>>,
}

/// A path the page names inside the app's cache folder; one that leaves it is refused.
fn cache_path(cache: &Path, relative: &str) -> Result<PathBuf, String> {
    let relative = Path::new(relative);
    if relative.as_os_str().is_empty()
        || !relative
            .components()
            .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err("The model's path must be inside the app's cache folder.".into());
    }
    let path = cache.join(relative);
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    let root = cache.canonicalize().map_err(|e| e.to_string())?;
    if !real.starts_with(&root) {
        return Err("The model's path must be inside the app's cache folder.".into());
    }
    Ok(real)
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
                    .and_then(|b| b.with_parallel_execution(false))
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
    let id = sessions()
        .lock()
        .map_err(|e| e.to_string())?
        .insert(session);
    Ok(json!({ "session": id, "provider": provider, "inputs": inputs, "outputs": outputs }))
}

#[derive(Deserialize)]
struct TensorMeta {
    name: String,
    dtype: String,
    dims: Vec<i64>,
    offset: usize,
    length: usize,
}

#[derive(Deserialize)]
struct RunMeta {
    session: u32,
    inputs: Vec<TensorMeta>,
    outputs: Option<Vec<String>>,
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
    let size = size_of(&meta.dtype)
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

fn run(meta: &RunMeta, body: &[u8]) -> Result<Vec<u8>, String> {
    let session = sessions()
        .lock()
        .map_err(|e| e.to_string())?
        .take(meta.session)
        .ok_or("The session is not open.")?;
    let inputs = meta
        .inputs
        .iter()
        .map(|t| Ok((t.name.clone(), tensor(t, body)?)))
        .collect::<Result<Vec<_>, String>>()?;
    let mut session = session.lock().map_err(|e| e.to_string())?;
    let names: Vec<String> = match &meta.outputs {
        Some(names) => names.clone(),
        None => session
            .outputs()
            .iter()
            .map(|o| o.name().to_string())
            .collect(),
    };
    let start = Instant::now();
    let mut results = session.run(inputs).map_err(|e| e.to_string())?;
    let ms = start.elapsed().as_secs_f64() * 1e3;
    let mut bytes = Vec::new();
    let mut outputs = Vec::with_capacity(names.len());
    for name in &names {
        let value = results
            .remove(name.as_str())
            .ok_or_else(|| format!("The model has no output {name}."))?;
        let offset = bytes.len();
        let (dtype, dims) = write_tensor(&value, &mut bytes)?;
        outputs.push(json!({
            "name": name, "dtype": dtype, "dims": dims,
            "offset": offset, "length": bytes.len() - offset,
        }));
    }
    super::encode_frame(&json!({ "outputs": outputs, "ms": ms }), &bytes)
}

#[tauri::command]
pub async fn native_onnx_load(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<Response, String> {
    let meta: LoadMeta = match super::request_meta(&request)? {
        Value::Null => LoadMeta::default(),
        meta => serde_json::from_value(meta).map_err(|e| e.to_string())?,
    };
    let body = crate::body_bytes(request.body()).map(|b| b.into_owned());
    let path = match &meta.path {
        Some(relative) => {
            let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
            Some(cache_path(&cache, relative)?)
        }
        None => None,
    };
    tauri::async_runtime::spawn_blocking(move || {
        let model = match path {
            Some(path) => std::fs::read(path).map_err(|e| e.to_string())?,
            None => body
                .filter(|b| !b.is_empty())
                .ok_or("The request has no model.")?,
        };
        load(&model, &meta)
    })
    .await
    .map_err(|e| e.to_string())?
    .map(|answer| Response::new(answer.to_string().into_bytes()))
}

#[tauri::command]
pub async fn native_onnx_run(request: Request<'_>) -> Result<Response, String> {
    let meta: RunMeta =
        serde_json::from_value(super::request_meta(&request)?).map_err(|e| e.to_string())?;
    let body = crate::body_bytes(request.body())
        .map(|b| b.into_owned())
        .unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || run(&meta, &body))
        .await
        .map_err(|e| e.to_string())?
        .map(Response::new)
}

/// Async: dropping a GPU session frees the provider's handles, kept off the UI thread.
#[tauri::command]
pub async fn native_onnx_release(request: Request<'_>) -> Result<Response, String> {
    let meta = super::request_meta(&request)?;
    tauri::async_runtime::spawn_blocking(move || release(&meta))
        .await
        .map_err(|e| e.to_string())??;
    Ok(Response::new(Vec::new()))
}

/// Closes the session `{ "session": n }` names; one that is not open is no error.
fn release(meta: &Value) -> Result<(), String> {
    let id = meta["session"]
        .as_u64()
        .and_then(|id| u32::try_from(id).ok())
        .ok_or("The request names no session.")?;
    sessions().lock().map_err(|e| e.to_string())?.release(id);
    Ok(())
}

#[cfg(test)]
#[path = "onnx_tests.rs"]
mod tests;
