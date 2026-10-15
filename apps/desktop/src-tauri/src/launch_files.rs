// SPDX-License-Identifier: Apache-2.0
use std::path::{Path, PathBuf};

/// Keep only arguments that name existing files. Relative
/// arguments resolve against `cwd`, the directory of the instance that got them.
pub fn openable_paths<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<String> {
    openable_files(
        args.into_iter()
            .skip(1)
            .filter(|arg| !arg.starts_with('-'))
            .map(|arg| cwd.join(arg)),
    )
}

/// Keep existing files the user hands over, including source code and extensionless
/// text. The shell chooses an editor from the name and bytes or reports an error.
pub fn openable_files<I: IntoIterator<Item = PathBuf>>(paths: I) -> Vec<String> {
    paths
        .into_iter()
        .filter(|path| path.is_file())
        .filter_map(|path| path.into_os_string().into_string().ok())
        .collect()
}

/// Files handed to the app, held only until the page asks for them.
#[derive(Default)]
pub struct LaunchQueue {
    ready: bool,
    pending: Vec<String>,
}

impl LaunchQueue {
    /// Queue the files while no page listens; otherwise return them to emit.
    pub fn deliver(&mut self, files: Vec<String>) -> Option<Vec<String>> {
        if self.ready {
            return Some(files);
        }
        self.pending.extend(files);
        None
    }

    /// The page has registered its listener: hand over the queue, then emit.
    pub fn drain(&mut self) -> Vec<String> {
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
        assert_eq!(openable_paths(args, &scratch.0), files);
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
        assert_eq!(openable_paths(args, &scratch.0), files);
    }

    #[test]
    fn preserves_existing_supported_formats_and_argument_order() {
        let scratch = Scratch::new();
        let files: Vec<String> = [
            "docx", "pptx", "pptm", "ppsx", "potx", "pdf", "glad", "gladoffice", "md", "markdown",
            "txt", "html", "htm", "svg", "json",
        ]
        .into_iter()
        .map(|extension| scratch.file(&format!("document.{extension}")))
        .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args, &scratch.0), files);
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
        assert_eq!(openable_paths(args, &scratch.0), vec![unsupported, docx]);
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
        assert_eq!(openable_files(opened), vec![unsupported, docx]);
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
        assert_eq!(openable_paths(args.clone(), &scratch.0), vec![absolute]);
        let elsewhere = Scratch::new();
        assert!(openable_paths(args, &elsewhere.0).is_empty());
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
        assert_eq!(queue.drain(), files);
        assert_eq!(queue.deliver(launched), Some(files));
    }

    #[test]
    fn launch_files_queue_only_until_the_page_drains_them() {
        let mut queue = LaunchQueue::default();
        assert_eq!(queue.deliver(vec!["a".into()]), None);
        assert_eq!(queue.deliver(vec!["b".into()]), None);
        assert_eq!(queue.drain(), vec!["a".to_string(), "b".to_string()]);
        assert_eq!(queue.deliver(vec!["c".into()]), Some(vec!["c".to_string()]));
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
        assert_eq!(queue.drain(), vec!["c".to_string()]);
    }
}
