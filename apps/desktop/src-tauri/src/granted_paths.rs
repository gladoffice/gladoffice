// SPDX-License-Identifier: Apache-2.0
//! Paths the user handed to the app (dialogs, launch arguments, OS open events).
//! The native file commands touch nothing else. Dependency-free so it also runs
//! under `rustc --test`.
use std::path::{Path, PathBuf};

/// How many recently granted paths are kept; older ones need a dialog again.
pub const LIMIT: usize = 1000;

#[derive(Default, Debug)]
pub struct GrantedPaths {
    /// Oldest first. Each grant stores the path as given and its resolved form.
    entries: Vec<String>,
}

/// The file a path names: symbolic links and dot segments resolved. A file that
/// does not exist yet (a new save target) resolves through its parent directory.
fn resolve(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    std::fs::canonicalize(path).ok().or_else(|| {
        let name = path.file_name()?;
        Some(std::fs::canonicalize(path.parent()?).ok()?.join(name))
    })
}

impl GrantedPaths {
    pub fn new(entries: Vec<String>) -> Self {
        let mut granted = Self { entries };
        granted.trim();
        granted
    }

    pub fn entries(&self) -> &[String] {
        &self.entries
    }

    /// Record a path the user chose. Returns whether the list changed.
    pub fn grant(&mut self, path: &str) -> bool {
        let given = Path::new(path);
        if !given.is_absolute() {
            return false;
        }
        let before = self.entries.clone();
        let mut forms = vec![path.to_string()];
        if let Some(resolved) = resolve(given).and_then(|p| p.into_os_string().into_string().ok()) {
            if resolved != path {
                forms.push(resolved);
            }
        }
        self.entries.retain(|entry| !forms.contains(entry));
        self.entries.extend(forms);
        self.trim();
        self.entries != before
    }

    /// Whether the native commands may read or write this path.
    pub fn allows(&self, path: &str) -> bool {
        let given = Path::new(path);
        if !given.is_absolute() {
            return false;
        }
        self.contains(path)
            || resolve(given)
                .and_then(|p| p.into_os_string().into_string().ok())
                .is_some_and(|resolved| self.contains(&resolved))
    }

    fn contains(&self, path: &str) -> bool {
        self.entries.iter().any(|entry| entry == path)
    }

    fn trim(&mut self) {
        // Two entries per grant at most.
        let excess = self.entries.len().saturating_sub(LIMIT * 2);
        self.entries.drain(..excess);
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
                "gladoffice-grants-{}-{}",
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
        fn path(&self, name: &str) -> String {
            self.0.join(name).to_string_lossy().into_owned()
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn grants_admit_only_the_granted_file() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let other = scratch.file("other.docx");
        let mut granted = GrantedPaths::default();
        assert!(!granted.allows(&report));
        assert!(granted.grant(&report));
        assert!(granted.allows(&report));
        assert!(!granted.allows(&other));
        // A save target that does not exist yet.
        let target = scratch.path("new.xlsx");
        granted.grant(&target);
        assert!(granted.allows(&target));
        std::fs::write(&target, b"saved").unwrap();
        assert!(granted.allows(&target));
    }

    #[test]
    fn grants_match_the_same_file_through_dot_segments_and_symbolic_links() {
        let scratch = Scratch::new();
        std::fs::create_dir(scratch.0.join("sub")).unwrap();
        let report = scratch.file("report.docx");
        let other = scratch.file("secret.txt");
        let mut granted = GrantedPaths::default();
        granted.grant(&report);
        assert!(granted.allows(&scratch.path("sub/../report.docx")));
        assert!(!granted.allows(&scratch.path("sub/../secret.txt")));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&report, scratch.0.join("alias.docx")).unwrap();
            std::os::unix::fs::symlink(&other, scratch.0.join("trap.docx")).unwrap();
            assert!(granted.allows(&scratch.path("alias.docx")));
            assert!(!granted.allows(&scratch.path("trap.docx")));
            // A granted link keeps working after a save replaced it with a file.
            let link = scratch.path("alias.docx");
            granted.grant(&link);
            std::fs::remove_file(&link).unwrap();
            std::fs::write(&link, b"saved").unwrap();
            assert!(granted.allows(&link));
        }
        let _ = other;
    }

    #[test]
    fn grants_refuse_relative_paths_and_unrelated_siblings() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let mut granted = GrantedPaths::default();
        assert!(!granted.grant("report.docx"));
        granted.grant(&report);
        assert!(!granted.allows("report.docx"));
        assert!(!granted.allows(&scratch.path("report.docx.bak")));
        assert!(!granted.allows(&scratch.0.to_string_lossy()));
    }

    #[test]
    fn grants_survive_a_restart_through_their_saved_list() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let mut granted = GrantedPaths::default();
        granted.grant(&report);
        let restored = GrantedPaths::new(granted.entries().to_vec());
        assert!(restored.allows(&report));
        assert!(!GrantedPaths::new(Vec::new()).allows(&report));
    }

    #[test]
    fn grants_keep_only_the_most_recent_paths() {
        let scratch = Scratch::new();
        let mut granted = GrantedPaths::default();
        let first = scratch.path("first.docx");
        granted.grant(&first);
        for index in 0..LIMIT * 2 {
            granted.grant(&scratch.path(&format!("{index}.docx")));
        }
        assert!(granted.entries().len() <= LIMIT * 2);
        assert!(!granted.allows(&first));
        assert!(granted.allows(&scratch.path(&format!("{}.docx", LIMIT * 2 - 1))));
        // Granting again moves a path to the end instead of duplicating it.
        let last = scratch.path("0.docx");
        let length = granted.entries().len();
        granted.grant(&last);
        granted.grant(&last);
        assert_eq!(granted.entries().len(), length);
        assert!(granted.allows(&last));
    }
}
