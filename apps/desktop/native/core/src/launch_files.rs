// SPDX-License-Identifier: Apache-2.0
//! Files and document folders the system hands to the app (docs/spec/desktop.md, Opening a
//! file from the system): launch arguments, a second launch's arguments and the macOS open
//! event.
use serde::Serialize;
use std::ffi::OsStr;
use std::path::{Component, Path, PathBuf};

/// The folder forms of the package formats (gladdoc.md, Folder form; `electron-builder.json`, `mac.extendInfo`).
pub const DOCUMENT_FOLDER_EXTENSIONS: [&str; 4] = ["glad", "gladdoc", "gladsheet", "gladaudio"];

/// One file or document folder to open, as the page receives it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Opened {
    pub path: String,
    pub folder: bool,
}

/// Keep only arguments that name existing files or document folders. Relative
/// arguments resolve against `cwd`, the directory of the instance that got them. The
/// arguments are taken as the system gives them (`std::env::args_os`): a name that is not
/// UTF-8 is skipped, never a panic.
pub fn openable_paths<I, S>(args: I, cwd: &Path) -> Vec<Opened>
where
    I: IntoIterator<Item = S>,
    S: AsRef<OsStr>,
{
    openable_files(
        args.into_iter()
            .skip(1)
            .filter(|arg| arg.as_ref().as_encoded_bytes().first() != Some(&b'-'))
            .map(|arg| without_parent_segments(cwd.join(arg.as_ref()))),
    )
}

/// The arguments to start again with when some are not UTF-8 (those left out), or None when
/// all are: the single-instance plugin hands a second launch's arguments over with
/// `std::env::args`, which panics on such a name, so the other documents would never arrive.
/// The program's own name (`argv[0]`, an executable reached through a link with an odd name)
/// counts too, and is never passed on: the relaunch names the program by `current_exe()`.
pub fn utf8_relaunch<I: IntoIterator<Item = std::ffi::OsString>>(args: I) -> Option<Vec<String>> {
    let mut args = args.into_iter();
    let odd_program = args.next().is_some_and(|program| program.to_str().is_none());
    let (kept, dropped): (Vec<_>, Vec<_>) = args.map(|arg| arg.into_string()).partition(Result::is_ok);
    (odd_program || !dropped.is_empty()).then(|| kept.into_iter().flatten().collect())
}

/// The command that starts the app again with `args`: the program by its path, named
/// `gladoffice` (`arg0`), so a program path that is not UTF-8 never reaches the next start's
/// arguments. Elsewhere such a path cannot be named otherwise: refused, never a loop.
pub fn relaunch_command(exe: &Path, args: Vec<String>) -> Result<std::process::Command, String> {
    let mut command = std::process::Command::new(exe);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::arg0(&mut command, "gladoffice");
    #[cfg(not(unix))]
    if exe.to_str().is_none() {
        return Err(format!("GladOffice cannot start from {}: its folder's name cannot be read.", exe.display()));
    }
    command.args(args);
    Ok(command)
}

/// A path with `..` in it, its folder resolved and its own name kept (a link not followed):
/// `drafts/../Report.gladdoc` names `Report.gladdoc`, so it is one document, not two.
fn without_parent_segments(path: PathBuf) -> PathBuf {
    if !path.components().any(|part| part == Component::ParentDir) {
        return path;
    }
    let resolved = match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) => std::fs::canonicalize(parent).map(|folder| folder.join(name)),
        _ => std::fs::canonicalize(&path),
    };
    match resolved {
        // Windows answers with its `\\?\` long form; a drive path is given without it
        #[cfg(windows)]
        Ok(resolved) => match resolved.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
            Some(rest) if !rest.starts_with("UNC\\") => PathBuf::from(rest),
            _ => resolved,
        },
        #[cfg(not(windows))]
        Ok(resolved) => resolved,
        Err(_) => path,
    }
}

/// Keep existing files the user hands over, including source code and extensionless
/// text (the shell chooses an editor from the name and bytes or reports an error), and
/// document folders, without a trailing separator.
pub fn openable_files<I: IntoIterator<Item = PathBuf>>(paths: I) -> Vec<Opened> {
    paths
        .into_iter()
        .filter_map(|path| {
            let folder = is_document_folder(&path);
            if !folder && !path.is_file() {
                return None;
            }
            // components() drops a trailing separator, which macOS gives a folder's URL
            let path = if folder { path.components().collect() } else { path };
            let path = path.into_os_string().into_string().ok()?;
            Some(Opened { path, folder })
        })
        .collect()
}

/// A folder named like a package format that holds the `mimetype` file every folder form
/// has, so a plain folder that only has the name is never granted.
pub(crate) fn is_document_folder(path: &Path) -> bool {
    path.join("mimetype").is_file()
        && path
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| {
                DOCUMENT_FOLDER_EXTENSIONS
                    .iter()
                    .any(|known| known.eq_ignore_ascii_case(extension))
            })
}

/// Files handed to the app, held only until the page asks for them.
#[derive(Default)]
pub struct LaunchQueue {
    ready: bool,
    pending: Vec<Opened>,
}

impl LaunchQueue {
    /// Queue the files while no page listens; otherwise return them to emit.
    pub fn deliver(&mut self, files: Vec<Opened>) -> Option<Vec<Opened>> {
        if self.ready {
            return Some(files);
        }
        self.pending.extend(files);
        None
    }

    /// The page has registered its listener: hand over the queue, then emit.
    pub fn drain(&mut self) -> Vec<Opened> {
        self.ready = true;
        std::mem::take(&mut self.pending)
    }

    /// A page is loading and listens again only once it drains.
    pub fn page_loading(&mut self) {
        self.ready = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    static NEXT: AtomicUsize = AtomicUsize::new(0);

    struct Scratch(PathBuf);
    impl Scratch {
        fn new() -> Self {
            let path = std::env::temp_dir().join(format!(
                "gladoffice-launch-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            ));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }
        fn file(&self, name: &str) -> String {
            let path = self.0.join(name);
            std::fs::write(&path, b"fixture").unwrap();
            path.to_string_lossy().into_owned()
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }
    impl Scratch {
        /// A document folder holding a `mimetype` entry, as a package folder does.
        fn folder(&self, name: &str) -> String {
            let path = self.0.join(name);
            std::fs::create_dir(&path).unwrap();
            std::fs::write(path.join("mimetype"), b"application/vnd.gladoffice.document+zip").unwrap();
            path.to_string_lossy().into_owned()
        }
    }
    impl Opened {
        fn file(path: impl Into<String>) -> Self {
            Self { path: path.into(), folder: false }
        }
    }
    impl From<&str> for Opened {
        fn from(path: &str) -> Self {
            Opened::file(path)
        }
    }

    fn files_of(paths: Vec<String>) -> Vec<Opened> {
        paths.into_iter().map(Opened::file).collect()
    }

    fn folder(path: &str) -> Opened {
        Opened { path: path.to_string(), folder: true }
    }

    #[test]
    fn document_folders_given_at_launch_open_as_folders() {
        let scratch = Scratch::new();
        let docx = scratch.file("report.docx");
        let gladdoc = scratch.folder("report.gladdoc");
        let gladsheet = scratch.folder("Budget.GLADSHEET");
        let glad = scratch.folder("poster.glad");
        let gladaudio = scratch.folder("interview.gladaudio");
        let zipped = scratch.file("notes.gladdoc");
        let args = vec![
            "gladoffice".to_string(),
            docx.clone(),
            gladdoc.clone(),
            // a relative folder, as a terminal gives it
            "Budget.GLADSHEET".to_string(),
            glad.clone(),
            gladaudio.clone(),
            zipped.clone(),
        ];
        assert_eq!(
            openable_paths(args, &scratch.0),
            vec![
                Opened::file(docx),
                folder(&gladdoc),
                folder(&gladsheet),
                folder(&glad),
                folder(&gladaudio),
                Opened::file(zipped)
            ]
        );
    }

    #[test]
    fn the_system_open_event_hands_over_document_folders_without_a_trailing_separator() {
        let scratch = Scratch::new();
        let gladdoc = scratch.folder("report.gladdoc");
        let mut slashed = gladdoc.clone();
        slashed.push(std::path::MAIN_SEPARATOR);
        assert_eq!(openable_files([PathBuf::from(&slashed)]), vec![folder(&gladdoc)]);
    }

    #[test]
    fn other_folders_stay_dropped_while_document_folders_pass() {
        let scratch = Scratch::new();
        let plain = scratch.0.join("photos");
        std::fs::create_dir(&plain).unwrap();
        let music = scratch.0.join("song.gladmusic");
        std::fs::create_dir(&music).unwrap();
        // named like a document folder, but without the `mimetype` file every folder form has
        let bare = scratch.0.join("bare.gladdoc");
        std::fs::create_dir(&bare).unwrap();
        let gladdoc = scratch.folder("report.gladdoc");
        let opened = openable_files([
            plain,
            music,
            bare,
            scratch.0.join("missing.gladdoc"),
            PathBuf::from(&gladdoc),
        ]);
        assert_eq!(opened, vec![folder(&gladdoc)]);
    }

    #[test]
    fn launch_and_running_instance_deliveries_carry_the_folder_flag() {
        let scratch = Scratch::new();
        let gladdoc = scratch.folder("report.gladdoc");
        let docx = scratch.file("report.docx");
        let args = vec!["gladoffice".to_string(), gladdoc.clone(), docx.clone()];
        let mut queue = LaunchQueue::default();
        // started for them: queued until the page asks
        assert_eq!(queue.deliver(openable_paths(args.clone(), &scratch.0)), None);
        let drained = queue.drain();
        assert_eq!(drained, vec![folder(&gladdoc), Opened::file(docx.clone())]);
        // already running: a second launch's arguments are emitted at once
        assert_eq!(queue.deliver(openable_paths(args, &scratch.0)), Some(drained.clone()));
        let payload = serde_json::to_value(&drained).unwrap();
        assert_eq!(
            payload,
            serde_json::json!([{ "path": gladdoc, "folder": true }, { "path": docx, "folder": false }])
        );
    }

    #[test]
    fn accepts_every_advertised_spreadsheet_extension_and_case_variant() {
        let scratch = Scratch::new();
        let files: Vec<String> = [
            "xlsx", "xlsm", "xltx", "xltm", "xls", "xlsb", "ods", "csv", "tsv",
        ]
        .into_iter()
        .flat_map(|extension| [extension.to_string(), extension.to_uppercase()])
        .map(|extension| scratch.file(&format!("report.{extension}")))
        .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args, &scratch.0), files_of(files));
    }

    #[test]
    fn accepts_word_macro_and_template_families() {
        let scratch = Scratch::new();
        let files: Vec<String> = [
            "docx", "docm", "dotx", "dotm", "DOCM", "DOTX", "DOTM", "doc", "odt", "rtf", "RTF",
        ]
        .into_iter()
        .map(|extension| scratch.file(&format!("document.{extension}")))
        .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args, &scratch.0), files_of(files));
    }

    #[test]
    fn preserves_existing_supported_formats_and_argument_order() {
        let scratch = Scratch::new();
        let files: Vec<String> = [
            "docx", "pptx", "pptm", "ppsx", "potx", "pdf", "glad", "md", "markdown",
            "txt", "html", "htm", "svg", "json",
        ]
        .into_iter()
        .map(|extension| scratch.file(&format!("document.{extension}")))
        .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args, &scratch.0), files_of(files));
    }

    #[test]
    fn ignores_missing_option_and_directory_arguments() {
        let scratch = Scratch::new();
        let docx = scratch.file("space name.docx");
        let unsupported = scratch.file("program.exe");
        let directory = scratch.0.join("folder.pdf");
        std::fs::create_dir(&directory).unwrap();
        let args = vec![
            "gladoffice".to_string(),
            "--flag.pdf".to_string(),
            unsupported.clone(),
            scratch.0.join("missing.pdf").to_string_lossy().into_owned(),
            directory.to_string_lossy().into_owned(),
            docx.clone(),
        ];
        assert_eq!(openable_paths(args, &scratch.0), files_of(vec![unsupported, docx]));
    }

    #[test]
    fn files_the_system_opens_keep_only_existing_files() {
        let scratch = Scratch::new();
        let docx = scratch.file("report.docx");
        let unsupported = scratch.file("program.exe");
        let directory = scratch.0.join("folder.pdf");
        std::fs::create_dir(&directory).unwrap();
        let opened = vec![
            PathBuf::from(&unsupported),
            scratch.0.join("missing.pdf"),
            directory,
            PathBuf::from(&docx),
        ];
        assert_eq!(openable_files(opened), files_of(vec![unsupported, docx]));
    }

    #[test]
    fn relative_launch_arguments_resolve_against_the_sending_instances_directory() {
        let scratch = Scratch::new();
        let absolute = scratch.file("report.docx");
        let args = vec![
            "gladoffice".to_string(),
            "report.docx".to_string(),
            "missing.docx".to_string(),
        ];
        assert_eq!(openable_paths(args.clone(), &scratch.0), files_of(vec![absolute]));
        let elsewhere = Scratch::new();
        assert!(openable_paths(args, &elsewhere.0).is_empty());
    }

    #[test]
    fn a_launch_argument_with_parent_segments_names_the_folder_as_it_is() {
        // two spellings of one document folder would open it in two tabs
        let scratch = Scratch::new();
        std::fs::create_dir(scratch.0.join("drafts")).unwrap();
        scratch.folder("Report.gladdoc");
        let args = ["gladoffice", "drafts/../Report.gladdoc"];
        let canonical = std::fs::canonicalize(&scratch.0).unwrap();
        // Windows answers with its `\\?\` long form, which a drive path is given without
        let canonical = match canonical.to_str().and_then(|text| text.strip_prefix(r"\\?\")) {
            Some(rest) if cfg!(windows) && !rest.starts_with("UNC\\") => PathBuf::from(rest),
            _ => canonical,
        };
        let expected = canonical.join("Report.gladdoc");
        assert_eq!(
            openable_paths(args, &scratch.0),
            vec![folder(&expected.to_string_lossy())]
        );
    }

    // APFS refuses such a name
    #[cfg(all(unix, not(target_os = "macos")))]
    #[test]
    fn a_launch_argument_that_is_not_utf8_is_skipped_without_a_panic() {
        use std::os::unix::ffi::OsStringExt;
        let scratch = Scratch::new();
        let docx = scratch.file("report.docx");
        let odd = std::ffi::OsString::from_vec(b"r\xffport.docx".to_vec());
        std::fs::write(scratch.0.join(&odd), b"x").unwrap();
        let args = vec!["gladoffice".into(), odd, std::ffi::OsString::from(&docx)];
        assert_eq!(openable_paths(args, &scratch.0), files_of(vec![docx]));
    }

    #[cfg(unix)]
    #[test]
    fn a_second_launch_with_a_name_that_is_not_utf8_starts_again_without_it() {
        use std::os::unix::ffi::OsStringExt;
        let odd = std::ffi::OsString::from_vec(b"r\xffport.docx".to_vec());
        let args = vec!["gladoffice".into(), odd, "report.docx".into(), "--flag".into()];
        assert_eq!(utf8_relaunch(args), Some(vec!["report.docx".to_string(), "--flag".to_string()]));
        assert_eq!(utf8_relaunch(vec!["gladoffice".into(), "report.docx".into()]), None);
    }

    #[cfg(unix)]
    #[test]
    fn a_launch_through_a_program_name_that_is_not_utf8_relaunches_without_parsing_it() {
        use std::os::unix::ffi::OsStringExt;
        let program = std::ffi::OsString::from_vec(b"/opt/gl\xffdoffice".to_vec());
        let args = vec![program, "report.docx".into()];
        assert_eq!(utf8_relaunch(args), Some(vec!["report.docx".to_string()]));
        // installed under a folder whose name is not UTF-8: started by its path, named plainly
        let exe = PathBuf::from(std::ffi::OsString::from_vec(b"/opt/gl\xffd/gladoffice".to_vec()));
        let command = relaunch_command(&exe, vec!["report.docx".into()]).unwrap();
        assert_eq!(command.get_program(), exe.as_os_str());
        assert_eq!(command.get_args().collect::<Vec<_>>(), ["report.docx"]);
    }

    #[test]
    fn system_and_launch_files_deliver_code_and_extensionless_text() {
        let scratch = Scratch::new();
        let names = ["hello.py", "main.js", "style.css", "config.yaml", "README"];
        let files: Vec<String> = names.iter().map(|name| scratch.file(name)).collect();
        let opened = openable_files(files.iter().map(PathBuf::from));
        let args = std::iter::once("gladoffice".to_string())
            .chain(names.iter().map(|name| name.to_string()));
        let launched = openable_paths(args, &scratch.0);
        let mut queue = LaunchQueue::default();
        assert_eq!(queue.deliver(opened), None);
        assert_eq!(queue.drain(), files_of(files.clone()));
        assert_eq!(queue.deliver(launched), Some(files_of(files)));
    }

    #[test]
    fn launch_files_queue_only_until_the_page_drains_them() {
        let mut queue = LaunchQueue::default();
        assert_eq!(queue.deliver(vec!["a".into()]), None);
        assert_eq!(queue.deliver(vec!["b".into()]), None);
        assert_eq!(queue.drain(), vec![Opened::from("a"), Opened::from("b")]);
        assert_eq!(queue.deliver(vec!["c".into()]), Some(vec![Opened::from("c")]));
        assert!(queue.drain().is_empty());
    }

    #[test]
    fn a_page_load_queues_again_without_replaying_earlier_files() {
        let mut queue = LaunchQueue::default();
        queue.deliver(vec!["a".into()]);
        queue.drain();
        assert!(queue.deliver(vec!["b".into()]).is_some());
        queue.page_loading();
        assert_eq!(queue.deliver(vec!["c".into()]), None);
        assert_eq!(queue.drain(), vec![Opened::from("c")]);
    }
}
