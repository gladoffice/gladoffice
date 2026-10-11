// SPDX-License-Identifier: Apache-2.0
/// Extensions the suite opens; matches the file associations in tauri.conf.json.
const OPENABLE: &[&str] = &[
    "docx", "docm", "dotx", "dotm", "doc", "odt", "rtf", "xlsx", "xlsm", "xltx", "xltm", "xls",
    "xlsb", "ods", "csv", "tsv", "pptx", "pptm", "ppsx", "potx", "pdf", "gladoffice", "md",
    "markdown", "txt", "html", "htm", "svg", "json",
];

/// Keep only arguments that name existing files the suite can open.
pub fn openable_paths<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.starts_with('-'))
        .filter(|arg| {
            let path = std::path::Path::new(arg);
            let extension = path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.to_ascii_lowercase())
                .unwrap_or_default();
            OPENABLE.contains(&extension.as_str()) && path.is_file()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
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
        let files: Vec<String> = ["xlsx", "xlsm", "xltx", "xltm", "xls", "xlsb", "ods", "csv", "tsv"]
            .into_iter()
            .flat_map(|extension| [extension.to_string(), extension.to_uppercase()])
            .map(|extension| scratch.file(&format!("report.{extension}")))
            .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args), files);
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
        assert_eq!(openable_paths(args), files);
    }

    #[test]
    fn preserves_existing_supported_formats_and_argument_order() {
        let scratch = Scratch::new();
        let files: Vec<String> = [
            "docx", "pptx", "pptm", "ppsx", "potx", "pdf", "gladoffice", "md", "markdown", "txt",
            "html", "htm", "svg", "json",
        ]
        .into_iter()
        .map(|extension| scratch.file(&format!("document.{extension}")))
        .collect();
        let args = std::iter::once("gladoffice".to_string()).chain(files.iter().cloned());
        assert_eq!(openable_paths(args), files);
    }

    #[test]
    fn ignores_unsupported_missing_option_and_directory_arguments() {
        let scratch = Scratch::new();
        let docx = scratch.file("space name.docx");
        let unsupported = scratch.file("program.exe");
        let directory = scratch.0.join("folder.pdf");
        std::fs::create_dir(&directory).unwrap();
        let args = vec![
            "gladoffice".to_string(),
            "--flag.pdf".to_string(),
            unsupported,
            scratch.0.join("missing.pdf").to_string_lossy().into_owned(),
            directory.to_string_lossy().into_owned(),
            docx.clone(),
        ];
        assert_eq!(openable_paths(args), vec![docx]);
    }
}
