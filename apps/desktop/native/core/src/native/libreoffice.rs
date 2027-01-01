// SPDX-License-Identifier: Apache-2.0
// Office conversions through the user's installed LibreOffice (docs/spec/native-compute.md,
// LibreOffice): found on the system, never bundled or downloaded. Each call runs one
// headless soffice with a profile of our own, so the user's LibreOffice settings, recent
// files and running instance are never touched.
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Deserialize;

/// Long enough for a large workbook; a hung LibreOffice must not hold a file open forever.
const TIMEOUT: Duration = Duration::from_secs(180);

#[derive(Clone, Debug, PartialEq)]
pub struct Installed {
    pub path: PathBuf,
    pub version: String,
}

/// What the page sends with the bytes (`x-native-meta`).
#[derive(Debug, Deserialize)]
pub struct Meta {
    pub from: String,
    pub to: String,
    pub filter: Option<String>,
}

// Flatpak and Snap builds are left out: their sandboxes see neither our temporary folder
// nor the profile we hand them.
#[cfg(target_os = "windows")]
const KNOWN: &[&str] = &[
    r"C:\Program Files\LibreOffice\program\soffice.com",
    r"C:\Program Files\LibreOffice\program\soffice.exe",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.com",
    r"C:\Program Files (x86)\LibreOffice\program\soffice.exe",
];
#[cfg(target_os = "macos")]
const KNOWN: &[&str] = &["/Applications/LibreOffice.app/Contents/MacOS/soffice"];
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const KNOWN: &[&str] = &[
    "/usr/bin/soffice",
    "/usr/lib/libreoffice/program/soffice",
    "/usr/lib64/libreoffice/program/soffice",
    "/opt/libreoffice/program/soffice",
    "/usr/local/bin/soffice",
];

#[cfg(target_os = "windows")]
const ON_PATH: &[&str] = &["soffice.com", "soffice.exe"];
#[cfg(not(target_os = "windows"))]
const ON_PATH: &[&str] = &["soffice", "libreoffice"];

/// The first soffice on PATH, then in the usual install places.
pub fn find() -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .flat_map(|dir| ON_PATH.iter().map(move |name| dir.join(name)))
        .chain(KNOWN.iter().map(PathBuf::from))
        .find(|candidate| candidate.is_file())
}

/// `LibreOffice 26.2.5.2 620(Build:2)` → `26.2.5.2`.
pub fn parse_version(output: &str) -> Option<String> {
    output
        .lines()
        .filter_map(|line| line.trim().strip_prefix("LibreOffice"))
        .find_map(|rest| rest.split_whitespace().next())
        .filter(|version| version.chars().next().is_some_and(|c| c.is_ascii_digit()))
        .map(str::to_string)
}

fn probe(path: &Path) -> Option<Installed> {
    let mut command = Command::new(path);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());
    hide_window(&mut command);
    own_group(&mut command);
    let child = command.spawn().ok()?;
    let output = wait_output(child, Duration::from_secs(20))?;
    let version = parse_version(&String::from_utf8_lossy(&output))?;
    Some(Installed {
        path: path.to_path_buf(),
        version,
    })
}

/// Whether the app uses an installed LibreOffice on this system: only where a conversion is
/// proven to work and to reach no other machine (docs/spec/native-compute.md, LibreOffice).
/// On macOS nothing was run.
fn used_on(system: &str) -> bool {
    ["linux", "windows"].contains(&system)
}

/// Whether this version may be used there: on Windows none older than the oldest one tried.
fn proven(system: &str, version: &str) -> bool {
    let parts: Option<Vec<u32>> = version.split('.').map(|part| part.parse().ok()).collect();
    system != "windows" || parts.is_some_and(|parts| parts >= vec![26, 2, 5, 2])
}

/// The installed LibreOffice, looked for once per run of the app; none on a system where it is
/// not used, which leaves every conversion to the WebAssembly converter.
pub fn installed() -> Option<&'static Installed> {
    static FOUND: OnceLock<Option<Installed>> = OnceLock::new();
    FOUND
        .get_or_init(|| {
            used_on(std::env::consts::OS)
                .then(find)
                .flatten()
                .and_then(|path| probe(&path))
                .filter(|found| proven(std::env::consts::OS, &found.version))
        })
        .as_ref()
}

/// This feature's part of `native_caps`.
pub fn caps() -> serde_json::Value {
    match installed() {
        Some(found) => {
            serde_json::json!({ "path": found.path.to_string_lossy(), "version": found.version })
        }
        None => serde_json::Value::Null,
    }
}

const READS: &[&str] = &[
    "doc", "docx", "odt", "rtf", "ppt", "pptx", "odp", "xls", "xlsx", "ods", "pages", "numbers",
    "key", "vsdx", "vsd", "pub",
];
const WRITES: &[&str] = &[
    "doc", "docx", "odt", "rtf", "ppt", "pptx", "odp", "xls", "xlsx", "ods",
];

/// `to[:filter]` for `--convert-to`. A filter name may not carry a `:` (that would add
/// filter options) and the formats are a fixed list, so the page cannot steer soffice
/// beyond picking one of the converter's own filters.
pub fn target(meta: &Meta) -> Result<String, String> {
    if !READS.contains(&meta.from.as_str()) || !WRITES.contains(&meta.to.as_str()) {
        return Err(format!("No conversion from {} to {}.", meta.from, meta.to));
    }
    match meta.filter.as_deref() {
        None | Some("") => Ok(meta.to.clone()),
        Some(filter)
            if filter
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || " ._-()".contains(c)) =>
        {
            Ok(format!("{}:{filter}", meta.to))
        }
        Some(_) => Err("The conversion filter is not valid.".into()),
    }
}

// Seeded into every profile before LibreOffice first reads it: document macros never run
// (the highest security level, and execution switched off), and links from an untrusted
// document to other places are not followed, nor are its linked sections, DDE fields and
// linked sheets updated, so a conversion never reads another file or address into its output.
// The two number "never" differently: Writer 0 (sw/inc/linkenum.hxx), Calc 1 (ScLkUpdMode in
// sc/inc/global.hxx, where 0 is always). LibreOffice loads some linked pictures (a `.doc`'s, a
// workbook's) without asking `BlockUntrustedRefererLinks`, so its requests also go to a proxy
// that is not there (port 9, discard), local addresses included (no exceptions). The
// WebAssembly converter seeds the same text (tools/lo-wasm/runtime/runner.js).
const PROFILE_SETTINGS: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Writer/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Calc/Content/Update"><prop oor:name="Link" oor:op="fuse"><value>1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetProxyType" oor:op="fuse"><value>2</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetNoProxy" oor:op="fuse"><value></value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPProxyName" oor:op="fuse"><value>127.0.0.1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPProxyPort" oor:op="fuse"><value>9</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPSProxyName" oor:op="fuse"><value>127.0.0.1</value></prop></item>
<item oor:path="/org.openoffice.Inet/Settings"><prop oor:name="ooInetHTTPSProxyPort" oor:op="fuse"><value>9</value></prop></item>
</oor:items>
"#;

/// What a profile starts with: the settings above, and a content broker that knows no address
/// but a file in the pool's own folder. The settings alone do not cover the other schemes: a
/// linked picture's `smb:` or `ftp:` address went to the desktop's network mounts (GIO), and on
/// Windows a share (`file://server/`, `\\server\`) would be sent the user's sign-in hash. The
/// list replaces LibreOffice's whole one, so a provider another version adds is not in it
/// either; `vnd.sun.star.expand` is needed to start and leads back to this list.
fn profile_settings(base: &Path) -> String {
    let provider = |scheme: &str, service: &str| {
        format!(
            r#"<node oor:name="{service}" oor:op="replace"><prop oor:name="ServiceName"><value>com.sun.star.ucb.{service}</value></prop><prop oor:name="URLTemplate"><value>{scheme}</value></prop><prop oor:name="Arguments"><value></value></prop></node>"#
        )
    };
    let providers = format!(
        r#"<item oor:path="/org.openoffice.ucb.Configuration/ContentProviders/Local/SecondaryKeys"><node oor:name="Office" oor:op="replace"><node oor:name="ProviderData">{}{}</node></node></item>"#,
        provider("vnd.sun.star.expand", "ExpandContentProvider"),
        provider(&format!("\"{}\".*", own_files(base)), "FileContentProvider"),
    );
    PROFILE_SETTINGS.replace("</oor:items>", &format!("{providers}\n</oor:items>"))
}

/// How the address of every file in the pool's folder starts. Cut at the first character
/// LibreOffice may write another way (an escape, a short 8.3 name): on Windows that is after
/// the drive letter at the earliest, so a share never matches.
fn own_files(base: &Path) -> String {
    let url = file_url(base);
    url.split(['%', '~']).next().unwrap_or(&url).to_string()
}

/// What leads LibreOffice to a file it opens itself, past the content broker: a field of an RTF
/// (INCLUDEPICTURE, whose letters may be written as escapes, so any field), a linked sound or
/// film (ODF's `plugin` element, PowerPoint's `videoFile` and `audioFile`) and an SVG's linked
/// picture (before 26.2.7.2 and 26.8.2.1; also an SVG in base64 or an RTF's hex digits). The last
/// two hide such names from this look: an entity of the document's own, and a document encrypted
/// with Excel's default password, which LibreOffice opens without asking.
const OPENED_DIRECTLY: &[&str] = &[
    "fldinst", ":plugin", "<plugin", "videoFile", "audioFile", "<image", "svg:image", "feImage",
    "PHN2Zy", "PD94bWw", "3c737667", "3C737667", "3c3f786d", "3C3F786D", "<!ENTITY",
    "EncryptedPackage",
];

/// What leads Windows's OLE to a file, which LibreOffice hands a linked object to: any OLE object
/// of an RTF, an ODF or an Office XML document (`holds_an_ole_object` for a binary one).
const OPENED_BY_OLE: &[&str] = &[
    "\\obj", "object-ole", "OLEObject", "oleObj", "oleLink", "ddeLink",
];

/// Whether an ODF object is anything but a part of its own document (`./Object 1`): LibreOffice
/// makes an OLE link of one it cannot open.
fn links_an_object(text: &str) -> bool {
    text.split("object").skip(1).any(|rest| {
        let tag = rest.split('<').next().unwrap_or(rest);
        rest.starts_with(char::is_whitespace)
            && tag.split("href").skip(1).any(|value| !value.starts_with("=\"./"))
    })
}

/// Whether a binary document holds an OLE object: a storage below its root with a class or with
/// OLE's own stream, which the root of any document may have, or a PowerPoint object's record
/// (ExOleObjAtom, as its storage is compressed). One inside another document is an object itself.
fn holds_an_ole_object(bytes: &[u8], letters: &str, inside: bool) -> bool {
    if !bytes.starts_with(b"\xD0\xCF\x11\xE0") {
        return false;
    }
    let Ok(mut file) = cfb::CompoundFile::open(std::io::Cursor::new(bytes)) else {
        return true;
    };
    // counted in the bytes, so that an entry this reader leaves out is seen too
    let own = usize::from(!inside && file.exists("/\u{1}Ole"));
    let mut slides = Vec::new();
    if let Ok(mut stream) = file.open_stream("/PowerPoint Document") {
        if stream.read_to_end(&mut slides).is_err() {
            return true;
        }
    }
    letters.matches("\u{1}Ole").count() > own
        || file.walk().any(|entry| entry.is_storage() && !entry.is_root() && !entry.clsid().is_nil())
        || slides.windows(2).any(|pair| pair == [0xC3, 0x0F])
}

/// Whether an XML part says it is written in letters this look does not read, such as UTF-7.
fn in_another_encoding(text: &str) -> bool {
    let head: String = text.chars().take(200).collect::<String>().to_ascii_lowercase();
    let declared = head.split("?>").next().unwrap_or("").split("encoding").nth(1);
    head.trim_start_matches('\u{feff}').starts_with("<?xml")
        && declared.is_some_and(|value| {
            let name = value.trim_start_matches([' ', '=', '"', '\'']);
            !["utf-8", "utf-16", "us-ascii", "iso-8859-1", "windows-1252"]
                .iter()
                .any(|known| name.starts_with(known))
        })
}

/// How many documents inside one another are looked into.
const DEPTH: u8 = 3;

/// Whether the document may name such a file. Its content decides, as it does for LibreOffice,
/// not its extension; a zip that cannot be read in full, or whose headers disagree, may.
fn may_open_files_itself(bytes: &[u8], ole: bool, depth: u8) -> bool {
    let inside = depth < DEPTH;
    // UTF-16 without its zero bytes reads as its letters
    let letters: Vec<u8> = bytes.iter().copied().filter(|b| *b != 0).collect();
    let text = String::from_utf8_lossy(&letters);
    if OPENED_DIRECTLY.iter().any(|name| text.contains(name))
        || in_another_encoding(&text)
        || ole
            && (OPENED_BY_OLE.iter().any(|name| text.contains(name))
                || links_an_object(&text)
                || holds_an_ole_object(bytes, &text, inside))
        // a gzipped picture, which may be an SVG
        || bytes.starts_with(&[0x1f, 0x8b])
    {
        return true;
    }
    drop(text);
    drop(letters);
    if !bytes.starts_with(b"PK") {
        return false;
    }
    let Ok(mut zip) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else {
        return true;
    };
    // LibreOffice may read a part this directory leaves out, lists twice or names otherwise
    let timed = zip::ZipArchive::new(std::io::Cursor::new(with_directory_times(&mut zip, bytes)));
    if !timed.is_ok_and(|mut timed| timed.validate_header_consistency().is_ok()) {
        return true;
    }
    (0..zip.len()).any(|at| {
        let mut part = Vec::new();
        let read = zip.by_index(at).map(|file| {
            file.take(MAX_PART + 1)
                .read_to_end(&mut part)
                .is_ok_and(|size| size as u64 <= MAX_PART)
        });
        // an encrypted, damaged or huge part, or documents packed in documents without end
        !read.unwrap_or(false) || depth == 0 || may_open_files_itself(&part, ole, depth - 1)
    })
}
/// The zip with the directory's times in its local headers: some programs write two, which says
/// nothing about the parts, and the crate's check compares them with the rest.
fn with_directory_times(zip: &mut zip::ZipArchive<std::io::Cursor<&[u8]>>, bytes: &[u8]) -> Vec<u8> {
    let mut timed = bytes.to_vec();
    for at in 0..zip.len() {
        let Ok((local, listed)) = zip
            .by_index_raw(at)
            .map(|file| (file.header_start() as usize, file.central_header_start() as usize))
        else {
            continue;
        };
        let time = bytes.get(listed..).filter(|entry| entry.starts_with(b"PK\x01\x02")).and_then(|entry| entry.get(12..16));
        let header = timed.get_mut(local..).filter(|entry| entry.starts_with(b"PK\x03\x04")).and_then(|entry| entry.get_mut(10..14));
        if let (Some(time), Some(header)) = (time, header) {
            header.copy_from_slice(time);
        }
    }
    timed
}
const MAX_PART: u64 = 512 * 1024 * 1024;

/// A profile slot's folder, named by the seed it was made with: the seed is written only into
/// a new profile, so a slot seeded by an older build (whose Calc link update said "always")
/// is never taken again.
fn slot_name(base: &Path, slot: usize) -> String {
    format!("{}{slot}", seed_prefix(base))
}

fn seed_prefix(base: &Path) -> String {
    let seed = profile_settings(base)
        .bytes()
        .fold(0x811c_9dc5_u32, |hash, byte| {
            (hash ^ u32::from(byte)).wrapping_mul(0x0100_0193)
        });
    format!("profile-{seed:08x}-")
}

/// Removes the slots older builds seeded, which are never taken again (`slot_name`).
fn remove_older_slots(base: &Path) {
    let prefix = seed_prefix(base);
    for entry in std::fs::read_dir(base).into_iter().flatten().flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        // a lock: an older build still running (an update with its window open) uses it
        if name.starts_with("profile-")
            && !name.starts_with(&prefix)
            && !entry.path().join(".lock").exists()
        {
            let _ = std::fs::remove_dir_all(entry.path());
        }
    }
}

/// Where the profiles and the jobs' files live: private to the user, and the profiles are
/// kept between calls (a warm profile saves about 0.4 s a conversion).
pub struct Pool {
    base: PathBuf,
    idle: Mutex<Vec<PathBuf>>,
    next: AtomicUsize,
}

fn private_dir(path: &Path) -> std::io::Result<()> {
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(path)
}

/// The pool's folder, made if missing and refused unless it is the user's own, no link and
/// closed to others: `mode` leaves a folder that already exists as it is, and in a shared
/// `/tmp` another user could have made it first, with a profile that runs macros.
fn private_base(path: &Path) -> Result<(), String> {
    private_dir(path).map_err(|e| format!("The conversion folder could not be made: {e}"))?;
    #[cfg(windows)]
    if !on_a_drive(path) {
        return Err("The conversion folder is not on a drive of this computer.".into());
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::{MetadataExt, PermissionsExt};
        let meta = std::fs::symlink_metadata(path)
            .map_err(|e| format!("The conversion folder could not be read: {e}"))?;
        // SAFETY: geteuid has no preconditions and cannot fail
        let uid = unsafe { libc::geteuid() };
        if !meta.is_dir() || meta.uid() != uid || meta.permissions().mode() & 0o077 != 0 {
            return Err(format!(
                "The conversion folder {} is not private to this user.",
                path.display()
            ));
        }
    }
    Ok(())
}

/// A resolved Windows path without its `\\?\` prefix; a share's keeps it and is refused
/// (`on_a_drive`).
#[cfg(any(windows, test))]
fn plain_path(path: &Path) -> PathBuf {
    let text = path.to_string_lossy();
    match text.strip_prefix(r"\\?\") {
        Some(plain) if on_a_drive(Path::new(plain)) => PathBuf::from(plain),
        _ => path.to_path_buf(),
    }
}

/// Whether a Windows path starts at a drive, so that what it allows is never a share.
#[cfg(any(windows, test))]
fn on_a_drive(path: &Path) -> bool {
    matches!(path.to_string_lossy().as_bytes(), [letter, b':', b'\\', ..] if letter.is_ascii_alphabetic())
}

/// Removes a folder when the job ends, however it ends.
struct Removed(PathBuf);
impl Drop for Removed {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn file_url(path: &Path) -> String {
    let text = path.to_string_lossy().replace('\\', "/");
    let encoded: String = text
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' | b':' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

impl Pool {
    pub fn new(base: PathBuf) -> Self {
        // LibreOffice resolves links in some paths, and macOS's temporary folder is behind one
        // (/var): every path it is given, and the one it may open, is the resolved one
        #[cfg(unix)]
        let base = match (base.parent().map(Path::canonicalize), base.file_name()) {
            (Some(Ok(parent)), Some(name)) => parent.join(name),
            _ => base,
        };
        // and Windows's may be a short 8.3 one (`RUNNER~1`), which LibreOffice writes in full
        #[cfg(windows)]
        let base = match (base.parent().map(Path::canonicalize), base.file_name()) {
            (Some(Ok(parent)), Some(name)) => plain_path(&parent.join(name)),
            _ => base,
        };
        Pool {
            base,
            idle: Mutex::new(Vec::new()),
            next: AtomicUsize::new(0),
        }
    }

    /// A profile no other call uses now: an idle one, or a new slot. Slots keep their names
    /// across runs of the app, so the first conversion after a start is warm too.
    fn take_profile(&self) -> std::io::Result<PathBuf> {
        if let Some(profile) = self.idle.lock().unwrap().pop() {
            return Ok(profile);
        }
        let slot = self.next.fetch_add(1, Ordering::Relaxed);
        if slot == 0 {
            remove_older_slots(&self.base);
        }
        let profile = self.base.join(slot_name(&self.base, slot));
        // a lock left by a LibreOffice that was killed would stop the next start
        let _ = std::fs::remove_file(profile.join(".lock"));
        let settings = profile.join("user");
        private_dir(&settings)?;
        let xcu = settings.join("registrymodifications.xcu");
        if !xcu.exists() {
            std::fs::write(&xcu, profile_settings(&self.base))?;
        }
        Ok(profile)
    }

    pub fn convert(
        &self,
        soffice: &Path,
        bytes: &[u8],
        meta: &Meta,
        timeout: Duration,
    ) -> Result<Vec<u8>, String> {
        let to = target(meta)?;
        if may_open_files_itself(bytes, cfg!(windows), DEPTH) {
            return Err("This document may name files LibreOffice would open.".into());
        }
        private_base(&self.base)?;
        static JOBS: AtomicUsize = AtomicUsize::new(0);
        let job = self.base.join(format!(
            "job-{}-{}",
            std::process::id(),
            JOBS.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = std::fs::remove_dir_all(&job);
        let _removed = Removed(job.clone());
        let out = job.join("out");
        private_dir(&out).map_err(|e| format!("The conversion folder could not be made: {e}"))?;
        let input = job.join(format!("document.{}", meta.from));
        std::fs::File::create(&input)
            .and_then(|mut file| file.write_all(bytes))
            .map_err(|e| format!("The document could not be handed to LibreOffice: {e}"))?;
        let profile = self
            .take_profile()
            .map_err(|e| format!("The LibreOffice profile could not be made: {e}"))?;

        let mut command = Command::new(soffice);
        command
            .arg(format!("-env:UserInstallation={}", file_url(&profile)))
            // LibreOffice quits at its start when it may write to its own folder of extensions
            // for all users (an administrator's Windows, an unpacked copy) but the content broker
            // does not let it: that folder is one of the profile's
            .arg(format!(
                "-env:UNO_SHARED_PACKAGES_CACHE={}",
                file_url(&profile.join("shared"))
            ))
            .args([
                "--headless",
                "--invisible",
                "--nologo",
                "--norestore",
                "--nodefault",
                "--nolockcheck",
            ])
            .arg("--convert-to")
            .arg(&to)
            .arg("--outdir")
            .arg(&out)
            .arg(&input)
            // its temporary files (a zipped document's parts) must be where it may open them
            .env("TMPDIR", &job)
            .env("TMP", &job)
            .env("TEMP", &job)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        hide_window(&mut command);
        own_group(&mut command);
        let child = command
            .spawn()
            .map_err(|e| format!("LibreOffice could not be started: {e}"))?;
        if wait_output(child, timeout).is_none() {
            // the profile may be half written; a new slot replaces it
            let _ = std::fs::remove_dir_all(&profile);
            return Err(format!(
                "LibreOffice did not finish within {} s.",
                timeout.as_secs()
            ));
        }
        self.idle.lock().unwrap().push(profile);
        std::fs::read(out.join(format!("document.{}", meta.to)))
            .map_err(|_| "LibreOffice could not convert this document.".to_string())
    }
}

fn pool() -> &'static Pool {
    static POOL: OnceLock<Pool> = OnceLock::new();
    POOL.get_or_init(|| {
        // XDG_RUNTIME_DIR is the user's own; Linux's /tmp is shared by every user
        let base = std::env::var_os("XDG_RUNTIME_DIR")
            .filter(|_| cfg!(target_os = "linux"))
            .map(PathBuf::from)
            .unwrap_or_else(std::env::temp_dir);
        Pool::new(base.join("gladoffice-libreoffice"))
    })
}

/// Waits for the child, reading its output; kills it (and what it started) after `timeout`.
fn wait_output(mut child: Child, timeout: Duration) -> Option<Vec<u8>> {
    let reader = child.stdout.take().map(|mut stdout| {
        std::thread::spawn(move || {
            let mut text = Vec::new();
            let _ = stdout.read_to_end(&mut text);
            text
        })
    });
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < timeout => std::thread::sleep(Duration::from_millis(20)),
            _ => {
                kill_tree(&mut child);
                return None;
            }
        }
    }
    Some(
        reader
            .map(|r| r.join().unwrap_or_default())
            .unwrap_or_default(),
    )
}

// soffice is a launcher that starts soffice.bin as its child: killing only the launcher
// would leave the real LibreOffice running.
#[cfg(unix)]
fn own_group(command: &mut Command) {
    std::os::unix::process::CommandExt::process_group(command, 0);
}
#[cfg(not(unix))]
fn own_group(_command: &mut Command) {}

#[cfg(unix)]
fn kill_tree(child: &mut Child) {
    unsafe { libc::kill(-(child.id() as i32), libc::SIGKILL) };
    let _ = child.kill();
    let _ = child.wait();
}
#[cfg(windows)]
fn kill_tree(child: &mut Child) {
    let mut taskkill = Command::new("taskkill");
    taskkill
        .args(["/T", "/F", "/PID", &child.id().to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_window(&mut taskkill);
    let _ = taskkill.status();
    let _ = child.kill();
    let _ = child.wait();
}
#[cfg(not(any(unix, windows)))]
fn kill_tree(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(windows)]
fn hide_window(command: &mut Command) {
    // CREATE_NO_WINDOW: no console flashes up for soffice.com or taskkill
    std::os::windows::process::CommandExt::creation_flags(command, 0x0800_0000);
}
#[cfg(not(windows))]
fn hide_window(_command: &mut Command) {}

/// The document is the raw body; `{from, to, filter?}` is the `x-native-meta` header.
/// Answers the converted document's bytes.
pub async fn native_libreoffice_convert(
    meta: serde_json::Value,
    body: Option<&[u8]>,
) -> Result<Vec<u8>, String> {
    let meta = match meta {
        serde_json::Value::Null => return Err("The conversion request has no metadata.".into()),
        meta => serde_json::from_value::<Meta>(meta).map_err(|e| e.to_string())?,
    };
    let bytes = body
        .ok_or("The conversion request has no document.")?
        .to_vec();
    let soffice = installed()
        .ok_or("LibreOffice is not installed.")?
        .path
        .clone();
    super::blocking(move || pool().convert(&soffice, &bytes, &meta, TIMEOUT)).await?
}

#[cfg(test)]
#[path = "libreoffice_tests.rs"]
mod tests;
