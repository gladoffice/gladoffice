// SPDX-License-Identifier: Apache-2.0
//! Cisco's OpenH264 encoder through its C interface, loaded at run time from the file the
//! user downloaded (docs/spec/desktop.md, OpenH264 from Cisco). The layouts follow
//! `codec_api.h`, `codec_app_def.h` and `codec_def.h` of OpenH264 2.7.0 (soname 8); only the
//! encoder is used. Every pointer the library hands back is read within the call.

use std::ffi::{c_int, c_uint, c_void};
use std::sync::Arc;

const VIDEO_FORMAT_I420: c_int = 23;
const FRAME_TYPE_IDR: c_int = 1;
const FRAME_TYPE_SKIP: c_int = 4;
/// camera video, real time: 2.7.0's ParamValidationExt refuses the non-real-time usage (2);
/// with frame skipping off it still writes every frame
const CAMERA_VIDEO_REAL_TIME: c_int = 0;
const RC_BITRATE_MODE: c_int = 1;
// ENCODER_OPTION
const OPTION_DATAFORMAT: c_int = 0;
const OPTION_RC_FRAME_SKIP: c_int = 9;
const OPTION_TRACE_LEVEL: c_int = 25;
const WELS_LOG_QUIET: c_int = 0;
const MAX_LAYER_NUM_OF_FRAME: usize = 128;
/// the largest side the export writes (3840 × 2160) with room for a portrait page
const MAX_SIDE: u32 = 4096;

/// `SEncParamBase`
#[repr(C)]
pub struct EncParamBase {
    usage_type: c_int,
    pic_width: c_int,
    pic_height: c_int,
    target_bitrate: c_int,
    rc_mode: c_int,
    max_frame_rate: f32,
}

/// `SSourcePicture`
#[repr(C)]
pub struct SourcePicture {
    color_format: c_int,
    stride: [c_int; 4],
    data: [*mut u8; 4],
    pic_width: c_int,
    pic_height: c_int,
    time_stamp: i64,
    psnr_y: bool,
    psnr_u: bool,
    psnr_v: bool,
}

/// `SLayerBSInfo`
#[repr(C)]
pub struct LayerBsInfo {
    temporal_id: u8,
    spatial_id: u8,
    quality_id: u8,
    frame_type: c_int,
    layer_type: u8,
    sub_seq_id: c_int,
    nal_count: c_int,
    nal_length_in_byte: *mut c_int,
    bs_buf: *mut u8,
    psnr: [f32; 3],
}

/// `SFrameBSInfo`
#[repr(C)]
pub struct FrameBsInfo {
    layer_num: c_int,
    layer_info: [LayerBsInfo; MAX_LAYER_NUM_OF_FRAME],
    frame_type: c_int,
    frame_size_in_bytes: c_int,
    time_stamp: i64,
}

/// `OpenH264Version`
#[repr(C)]
#[derive(Default)]
pub struct Version {
    major: c_uint,
    minor: c_uint,
    revision: c_uint,
    reserved: c_uint,
}

/// `ISVCEncoder`: a pointer to the table of the encoder's methods
pub type Encoder = *const Vtbl;

/// `ISVCEncoderVtbl`, in its order; the methods the app never calls are kept as slots
#[repr(C)]
pub struct Vtbl {
    initialize: unsafe extern "C" fn(*mut Encoder, *const EncParamBase) -> c_int,
    initialize_ext: usize,
    get_default_params: usize,
    uninitialize: unsafe extern "C" fn(*mut Encoder) -> c_int,
    encode_frame: unsafe extern "C" fn(*mut Encoder, *const SourcePicture, *mut FrameBsInfo) -> c_int,
    encode_parameter_sets: usize,
    /// `ForceIntraFrame(bool bIDR, int iLayerId)`; -1 is every layer (2.x's default)
    force_intra_frame: unsafe extern "C" fn(*mut Encoder, bool, c_int) -> c_int,
    set_option: unsafe extern "C" fn(*mut Encoder, c_int, *mut c_void) -> c_int,
    get_option: usize,
}

type Create = unsafe extern "C" fn(*mut *mut Encoder) -> c_int;
type Destroy = unsafe extern "C" fn(*mut Encoder);
type GetVersion = unsafe extern "C" fn(*mut Version);

/// `bytes` in an in-memory file sealed against every change (writes, growing, shrinking and
/// new seals): what `dlopen` maps is exactly what passed the checks.
#[cfg(target_os = "linux")]
pub fn sealed(bytes: &[u8]) -> std::io::Result<std::fs::File> {
    use std::io::Write;
    use std::os::fd::{AsRawFd, FromRawFd};
    // SAFETY: a NUL-terminated name; the descriptor is owned by `file` from here on
    let fd = unsafe { libc::memfd_create(c"openh264".as_ptr(), libc::MFD_CLOEXEC | libc::MFD_ALLOW_SEALING) };
    if fd < 0 {
        return Err(std::io::Error::last_os_error());
    }
    let mut file = unsafe { std::fs::File::from_raw_fd(fd) };
    file.write_all(bytes)?;
    let seals = libc::F_SEAL_SEAL | libc::F_SEAL_SHRINK | libc::F_SEAL_GROW | libc::F_SEAL_WRITE;
    // SAFETY: a memfd this function owns
    if unsafe { libc::fcntl(file.as_raw_fd(), libc::F_ADD_SEALS, seals) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(file)
}

/// A library opened with `dlopen`, closed when dropped.
#[cfg(unix)]
pub struct Library(*mut c_void);

#[cfg(unix)]
impl Library {
    /// Loads exactly `bytes` (the file that passed its checks): they go into a sealed
    /// in-memory file that nothing can change or replace, and `dlopen` opens that, never the
    /// path on disk, which another program could swap in between.
    #[cfg(target_os = "linux")]
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, String> {
        use std::os::fd::AsRawFd;
        let file = sealed(bytes).map_err(|e| format!("OpenH264 could not be loaded: {e}"))?;
        let name = std::ffi::CString::new(format!("/proc/self/fd/{}", file.as_raw_fd())).map_err(|_| "The path is not valid.")?;
        // the mapping stays once loaded; the descriptor closes with `file`
        Self::open_name(&name)
    }

    #[cfg(not(target_os = "linux"))]
    pub fn from_bytes(_: &[u8]) -> Result<Self, String> {
        Err("OpenH264 is not offered on this system.".into())
    }

    pub fn open_name(name: &std::ffi::CStr) -> Result<Self, String> {
        // SAFETY: a NUL-terminated name; the handle is closed once, in Drop
        let handle = unsafe { libc::dlopen(name.as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL) };
        if handle.is_null() {
            Err(format!("{} could not be loaded: {}", name.to_string_lossy(), last_error()))
        } else {
            Ok(Library(handle))
        }
    }

    pub fn symbol(&self, name: &std::ffi::CStr) -> Result<*mut c_void, String> {
        // SAFETY: an open handle and a NUL-terminated name
        let address = unsafe { libc::dlsym(self.0, name.as_ptr()) };
        if address.is_null() {
            Err(format!("{} is missing from the library.", name.to_string_lossy()))
        } else {
            Ok(address)
        }
    }
}

#[cfg(unix)]
fn last_error() -> String {
    // SAFETY: dlerror answers null or a string valid until the next dl call on this thread
    let message = unsafe { libc::dlerror() };
    if message.is_null() {
        "unknown error".into()
    } else {
        unsafe { std::ffi::CStr::from_ptr(message) }.to_string_lossy().into_owned()
    }
}

#[cfg(unix)]
impl Drop for Library {
    fn drop(&mut self) {
        // SAFETY: the handle came from dlopen and is closed only here
        unsafe { libc::dlclose(self.0) };
    }
}

// SAFETY: a dlopen handle may be used and closed from any thread
#[cfg(unix)]
unsafe impl Send for Library {}
#[cfg(unix)]
unsafe impl Sync for Library {}

/// Elsewhere the codec is not offered (docs/spec/desktop.md, Platforms).
#[cfg(not(unix))]
pub struct Library;

/// The library's entry points, and the library they live in.
pub struct Api {
    create: Create,
    destroy: Destroy,
    pub version: [u32; 3],
    _library: Option<Library>,
}

impl Api {
    /// Loads the library from its checked bytes and finds its entry points.
    #[cfg(unix)]
    pub fn load(bytes: &[u8]) -> Result<Self, String> {
        let library = Library::from_bytes(bytes)?;
        // SAFETY: the symbols are OpenH264's exported C functions with these signatures
        let (create, destroy, version) = unsafe {
            (
                std::mem::transmute::<*mut c_void, Create>(library.symbol(c"WelsCreateSVCEncoder")?),
                std::mem::transmute::<*mut c_void, Destroy>(library.symbol(c"WelsDestroySVCEncoder")?),
                std::mem::transmute::<*mut c_void, GetVersion>(library.symbol(c"WelsGetCodecVersionEx")?),
            )
        };
        Ok(Self::with(create, destroy, version, Some(library)))
    }

    #[cfg(not(unix))]
    pub fn load(_: &[u8]) -> Result<Self, String> {
        Err("OpenH264 is not offered on this system.".into())
    }

    #[cfg_attr(not(unix), allow(dead_code))]
    fn with(create: Create, destroy: Destroy, version: GetVersion, library: Option<Library>) -> Self {
        let mut v = Version::default();
        // SAFETY: fills the struct it is given
        unsafe { version(&mut v) };
        Api {
            create,
            destroy,
            version: [v.major, v.minor, v.revision],
            _library: library,
        }
    }
}

/// What an encoder is opened with.
#[derive(Clone, Copy, Debug)]
pub struct Settings {
    pub width: u32,
    pub height: u32,
    pub fps: f32,
    pub bitrate: u32,
}

/// One encoder; dropped, it is uninitialised and destroyed.
pub struct H264 {
    api: Arc<Api>,
    encoder: *mut Encoder,
    width: usize,
    height: usize,
    info: Box<FrameBsInfo>,
}

// SAFETY: the encoder is used by one thread at a time (the session lock) and has no
// thread affinity
unsafe impl Send for H264 {}

impl H264 {
    pub fn new(api: Arc<Api>, settings: Settings) -> Result<Self, String> {
        let Settings { width, height, fps, bitrate } = settings;
        if width == 0 || height == 0 || width > MAX_SIDE || height > MAX_SIDE || width % 2 == 1 || height % 2 == 1 {
            return Err(format!("OpenH264 cannot encode {width} × {height}."));
        }
        if !(1.0..=120.0).contains(&fps) || bitrate == 0 || bitrate > i32::MAX as u32 {
            return Err("The video settings are not valid.".into());
        }
        let mut encoder: *mut Encoder = std::ptr::null_mut();
        // SAFETY: the library writes the new encoder's pointer
        if unsafe { (api.create)(&mut encoder) } != 0 || encoder.is_null() {
            return Err("OpenH264 could not create an encoder.".into());
        }
        let me = H264 {
            api,
            encoder,
            width: width as usize,
            height: height as usize,
            // SAFETY: plain integers and null pointers
            info: Box::new(unsafe { std::mem::zeroed() }),
        };
        let mut quiet = WELS_LOG_QUIET;
        me.option(OPTION_TRACE_LEVEL, &mut quiet as *mut c_int as *mut c_void)?;
        let base = EncParamBase {
            usage_type: CAMERA_VIDEO_REAL_TIME,
            pic_width: width as c_int,
            pic_height: height as c_int,
            target_bitrate: bitrate as c_int,
            rc_mode: RC_BITRATE_MODE,
            max_frame_rate: fps,
        };
        // SAFETY: a live encoder and a filled parameter struct
        if unsafe { ((**me.encoder).initialize)(me.encoder, &base) } != 0 {
            return Err("OpenH264 refused the video settings.".into());
        }
        let mut format = VIDEO_FORMAT_I420;
        me.option(OPTION_DATAFORMAT, &mut format as *mut c_int as *mut c_void)?;
        // every frame is written: a skipped one would leave a gap in the video
        let mut skip = false;
        me.option(OPTION_RC_FRAME_SKIP, &mut skip as *mut bool as *mut c_void)?;
        Ok(me)
    }

    fn option(&self, id: c_int, value: *mut c_void) -> Result<(), String> {
        // SAFETY: a live encoder; `value` points at the type the option takes
        match unsafe { ((**self.encoder).set_option)(self.encoder, id, value) } {
            0 => Ok(()),
            _ => Err("OpenH264 refused a setting.".into()),
        }
    }

    /// The I420 frame's size in bytes: the luma plane and two quarter-size chroma planes.
    pub fn frame_len(&self) -> usize {
        self.width * self.height + 2 * (self.width / 2) * (self.height / 2)
    }

    /// Encodes one I420 frame: whether it is a key frame and its access unit in Annex B
    /// (start codes and NAL units, SPS and PPS before an IDR); no bytes when the encoder
    /// skipped the frame.
    pub fn encode(&mut self, i420: &[u8], key: bool, timestamp_ms: i64) -> Result<(bool, Vec<u8>), String> {
        if i420.len() != self.frame_len() {
            return Err("The frame does not have the encoder's size.".into());
        }
        if key {
            // SAFETY: a live encoder
            unsafe { ((**self.encoder).force_intra_frame)(self.encoder, true, -1) };
        }
        let (w, h) = (self.width, self.height);
        let base = i420.as_ptr() as *mut u8;
        let picture = SourcePicture {
            color_format: VIDEO_FORMAT_I420,
            stride: [w as c_int, (w / 2) as c_int, (w / 2) as c_int, 0],
            // SAFETY: offsets inside the checked length; the encoder only reads the planes
            data: unsafe { [base, base.add(w * h), base.add(w * h + (w / 2) * (h / 2)), std::ptr::null_mut()] },
            pic_width: w as c_int,
            pic_height: h as c_int,
            time_stamp: timestamp_ms,
            psnr_y: false,
            psnr_u: false,
            psnr_v: false,
        };
        // SAFETY: zeroing plain integers and pointers before each call, as the API asks
        unsafe { std::ptr::write_bytes(&mut *self.info as *mut FrameBsInfo, 0, 1) };
        // SAFETY: a live encoder, a picture over `i420` and an output struct it fills
        if unsafe { ((**self.encoder).encode_frame)(self.encoder, &picture, &mut *self.info) } != 0 {
            return Err("OpenH264 could not encode a frame.".into());
        }
        let info = &*self.info;
        if info.frame_type == FRAME_TYPE_SKIP {
            return Ok((false, Vec::new()));
        }
        let mut out = Vec::with_capacity(info.frame_size_in_bytes.max(0) as usize);
        let layers = (info.layer_num.max(0) as usize).min(MAX_LAYER_NUM_OF_FRAME);
        for layer in &info.layer_info[..layers] {
            let count = layer.nal_count.max(0) as usize;
            if count == 0 || layer.nal_length_in_byte.is_null() || layer.bs_buf.is_null() {
                continue;
            }
            // SAFETY: the encoder's own arrays for this call: `count` lengths, and the
            // layer's NAL units back to back in its buffer
            let size: usize =
                unsafe { std::slice::from_raw_parts(layer.nal_length_in_byte, count) }.iter().map(|n| (*n).max(0) as usize).sum();
            out.extend_from_slice(unsafe { std::slice::from_raw_parts(layer.bs_buf, size) });
        }
        Ok((info.frame_type == FRAME_TYPE_IDR, out))
    }
}

impl Drop for H264 {
    fn drop(&mut self) {
        // SAFETY: a live encoder, destroyed once
        unsafe {
            ((**self.encoder).uninitialize)(self.encoder);
            (self.api.destroy)(self.encoder);
        }
    }
}

#[cfg(test)]
pub(crate) mod fake {
    //! A stand-in for the library: records what the app asks for and answers a fixed bitstream.
    use super::*;
    use std::cell::RefCell;

    thread_local! {
        pub static LOG: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    }
    pub fn log(entry: String) {
        LOG.with(|log| log.borrow_mut().push(entry));
    }
    pub fn take_log() -> Vec<String> {
        LOG.with(|log| std::mem::take(&mut *log.borrow_mut()))
    }

    #[repr(C)]
    struct Fake {
        vtbl: *const Vtbl,
        frames: u32,
        intra: bool,
        lengths: [c_int; 3],
        buffer: [u8; 64],
    }

    static VTBL: Vtbl = Vtbl {
        initialize,
        initialize_ext: 0,
        get_default_params: 0,
        uninitialize,
        encode_frame,
        encode_parameter_sets: 0,
        force_intra_frame,
        set_option,
        get_option: 0,
    };

    unsafe extern "C" fn create(out: *mut *mut Encoder) -> c_int {
        let fake = Box::new(Fake { vtbl: &VTBL, frames: 0, intra: false, lengths: [0; 3], buffer: [0; 64] });
        unsafe { *out = Box::into_raw(fake) as *mut Encoder };
        log("create".into());
        0
    }
    unsafe extern "C" fn destroy(encoder: *mut Encoder) {
        drop(unsafe { Box::from_raw(encoder as *mut Fake) });
        log("destroy".into());
    }
    unsafe extern "C" fn version(v: *mut Version) {
        unsafe { *v = Version { major: 2, minor: 7, revision: 0, reserved: 0 } };
    }
    unsafe extern "C" fn initialize(_: *mut Encoder, p: *const EncParamBase) -> c_int {
        let p = unsafe { &*p };
        log(format!(
            "initialize usage={} {}x{} bitrate={} rc={} fps={}",
            p.usage_type, p.pic_width, p.pic_height, p.target_bitrate, p.rc_mode, p.max_frame_rate
        ));
        0
    }
    unsafe extern "C" fn uninitialize(_: *mut Encoder) -> c_int {
        log("uninitialize".into());
        0
    }
    unsafe extern "C" fn set_option(_: *mut Encoder, id: c_int, value: *mut c_void) -> c_int {
        let shown = if id == OPTION_RC_FRAME_SKIP {
            unsafe { *(value as *const bool) }.to_string()
        } else {
            unsafe { *(value as *const c_int) }.to_string()
        };
        log(format!("option {id}={shown}"));
        0
    }
    unsafe extern "C" fn force_intra_frame(encoder: *mut Encoder, idr: bool, layer: c_int) -> c_int {
        unsafe { (*(encoder as *mut Fake)).intra = idr };
        log(format!("intra {idr} {layer}"));
        0
    }
    /// An IDR (two layers: SPS + PPS, then the slice) for the first frame and a forced one,
    /// a P slice otherwise, and a skip for timestamp 999.
    unsafe extern "C" fn encode_frame(encoder: *mut Encoder, picture: *const SourcePicture, info: *mut FrameBsInfo) -> c_int {
        let (fake, picture, info) = unsafe { (&mut *(encoder as *mut Fake), &*picture, &mut *info) };
        log(format!(
            "encode format={} strides={:?} {}x{} t={} first={}",
            picture.color_format,
            &picture.stride[..3],
            picture.pic_width,
            picture.pic_height,
            picture.time_stamp,
            unsafe { *picture.data[0] }
        ));
        if picture.time_stamp == 999 {
            info.frame_type = FRAME_TYPE_SKIP;
            return 0;
        }
        let idr = fake.frames == 0 || fake.intra;
        fake.frames += 1;
        fake.intra = false;
        if idr {
            let bytes = [0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x1f, 0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80, 0, 0, 0, 1, 0x65, 0x88, 0x84];
            fake.buffer[..bytes.len()].copy_from_slice(&bytes);
            fake.lengths = [8, 8, 7];
            info.layer_num = 2;
            info.layer_info[0].nal_count = 2;
            info.layer_info[0].nal_length_in_byte = fake.lengths.as_mut_ptr();
            info.layer_info[0].bs_buf = fake.buffer.as_mut_ptr();
            info.layer_info[1].nal_count = 1;
            info.layer_info[1].nal_length_in_byte = unsafe { fake.lengths.as_mut_ptr().add(2) };
            info.layer_info[1].bs_buf = unsafe { fake.buffer.as_mut_ptr().add(16) };
            info.frame_type = FRAME_TYPE_IDR;
        } else {
            let bytes = [0, 0, 0, 1, 0x41, 0x9a];
            fake.buffer[..bytes.len()].copy_from_slice(&bytes);
            fake.lengths = [6, 0, 0];
            info.layer_num = 1;
            info.layer_info[0].nal_count = 1;
            info.layer_info[0].nal_length_in_byte = fake.lengths.as_mut_ptr();
            info.layer_info[0].bs_buf = fake.buffer.as_mut_ptr();
            info.frame_type = 3;
        }
        0
    }

    pub fn plain() -> Api {
        Api::with(create, destroy, version, None)
    }

    pub fn api() -> Arc<Api> {
        Arc::new(plain())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings() -> Settings {
        Settings { width: 4, height: 2, fps: 30.0, bitrate: 2_000_000 }
    }

    #[test]
    fn the_encoder_is_set_up_for_i420_without_frame_skipping_or_logging() {
        fake::take_log();
        let encoder = H264::new(fake::api(), settings()).unwrap();
        assert_eq!(encoder.frame_len(), 8 + 2 * 2);
        assert_eq!(
            fake::take_log(),
            [
                "create",
                "option 25=0",
                // camera video, real time: OpenH264 2.7 refuses the non-real-time usage (2)
                "initialize usage=0 4x2 bitrate=2000000 rc=1 fps=30",
                "option 0=23",
                "option 9=false"
            ]
        );
        assert_eq!(fake::api().version, [2, 7, 0]);
    }

    #[test]
    fn a_key_frame_request_forces_an_idr() {
        let mut encoder = H264::new(fake::api(), settings()).unwrap();
        let frame = [7u8; 12];
        assert!(encoder.encode(&frame, false, 0).unwrap().0, "the first frame is an IDR");
        assert!(!encoder.encode(&frame, false, 33).unwrap().0);
        fake::take_log();
        assert!(encoder.encode(&frame, true, 66).unwrap().0);
        // ForceIntraFrame(bool bIDR, int iLayerId): -1, every layer, as 2.7.0's default
        assert_eq!(fake::take_log()[0], "intra true -1");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn the_bytes_to_load_are_sealed_against_any_change() {
        use std::io::Write;
        use std::os::fd::AsRawFd;
        let mut file = sealed(b"checked bytes").unwrap();
        let seals = unsafe { libc::fcntl(file.as_raw_fd(), libc::F_GET_SEALS) };
        let wanted = libc::F_SEAL_SEAL | libc::F_SEAL_SHRINK | libc::F_SEAL_GROW | libc::F_SEAL_WRITE;
        assert_eq!(seals & wanted, wanted, "sealed: {seals:#x}");
        assert!(file.write_all(b"other").is_err(), "nothing can be written once sealed");
        assert!(file.set_len(1).is_err(), "nor can it shrink");
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn a_library_is_loaded_from_sealed_memory_not_from_its_path() {
        let Some(bytes) = ["/lib/x86_64-linux-gnu/libbz2.so.1.0", "/lib/aarch64-linux-gnu/libbz2.so.1.0", "/usr/lib64/libbz2.so.1"]
            .iter()
            .find_map(|path| std::fs::read(path).ok())
        else {
            return; // no libbz2 to load here
        };
        let library = Library::from_bytes(&bytes).unwrap();
        assert!(library.symbol(c"BZ2_bzlibVersion").is_ok());
    }

    #[test]
    fn the_access_unit_joins_every_layer_s_nal_units() {
        let mut encoder = H264::new(fake::api(), settings()).unwrap();
        fake::take_log();
        let (key, unit) = encoder.encode(&[9u8; 12], false, 0).unwrap();
        assert!(key);
        assert_eq!(
            unit,
            [0, 0, 0, 1, 0x67, 0x42, 0xc0, 0x1f, 0, 0, 0, 1, 0x68, 0xce, 0x3c, 0x80, 0, 0, 0, 1, 0x65, 0x88, 0x84]
        );
        // the planes: luma 4 × 2, then 2 × 1 for each chroma plane
        assert_eq!(fake::take_log(), ["encode format=23 strides=[4, 2, 2] 4x2 t=0 first=9"]);
        assert_eq!(encoder.encode(&[9u8; 12], false, 33).unwrap(), (false, vec![0, 0, 0, 1, 0x41, 0x9a]));
    }

    #[test]
    fn a_skipped_frame_answers_no_bytes() {
        let mut encoder = H264::new(fake::api(), settings()).unwrap();
        assert_eq!(encoder.encode(&[0u8; 12], false, 999).unwrap(), (false, vec![]));
    }

    #[test]
    fn a_frame_of_the_wrong_size_is_refused() {
        let mut encoder = H264::new(fake::api(), settings()).unwrap();
        assert!(encoder.encode(&[0u8; 11], false, 0).is_err());
        for bad in [
            Settings { width: 3, ..settings() },
            Settings { width: 0, ..settings() },
            Settings { height: 5000, ..settings() },
            Settings { fps: 0.0, ..settings() },
            Settings { bitrate: 0, ..settings() },
        ] {
            assert!(H264::new(fake::api(), bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn finishing_destroys_the_encoder() {
        let encoder = H264::new(fake::api(), settings()).unwrap();
        fake::take_log();
        drop(encoder);
        assert_eq!(fake::take_log(), ["uninitialize", "destroy"]);
    }
}
