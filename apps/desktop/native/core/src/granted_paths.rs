// SPDX-License-Identifier: Apache-2.0
//! Paths the user handed to the app (dialogs, launch arguments, OS open events).
//! The native file commands touch nothing else. Dependency-free so it also runs
//! under `rustc --test`.
use std::path::{Path, PathBuf};

/// How many recently granted paths are kept; older ones need a dialog again.
pub const LIMIT: usize = 1000;

/// The mark of a granted folder's entry in the saved list.
const FOLDER: &str = "folder:";
/// The mark of the path that folder was given as (a link, a mapped drive): `holds` knows it by
/// that name, and it grants nothing.
const GIVEN: &str = "folder-given:";

#[derive(Default, Debug)]
pub struct GrantedPaths {
    /// Oldest first. Each grant stores the path as given, the file it resolves to and the
    /// path in its resolved folder.
    entries: Vec<String>,
}

/// The file a path names: symbolic links and dot segments resolved. A file that
/// does not exist yet (a new save target) resolves through its parent directory.
fn resolve(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    std::fs::canonicalize(path).ok().or_else(|| resolve_folder(path))
}

/// The path with its folder resolved and its own name kept, a link not followed.
fn resolve_folder(path: &Path) -> Option<PathBuf> {
    if !path.is_absolute() {
        return None;
    }
    // after Windows' `\\?\` a name may hold a `/` or a drive, which joining would read as more
    // folders: names the system never resolved (an 8.3 short one for `.envrc`)
    let name = path.file_name().filter(|name| Path::new(name).components().count() == 1)?;
    Some(std::fs::canonicalize(path.parent()?).ok()?.join(name))
}

/// The path a command checks and then uses, from one resolution (desktop-file-access.md,
/// Checked, then used): a link by what it leads to now, never by its own name (a granted file
/// that became a link names its target, and a link that leads nowhere names nothing); anything
/// else by its own name in its resolved folder. Windows resolves the whole path, as before: an
/// 8.3 short name there resolves to the long one, and the command then holds the resolved
/// folder (`folder.rs`).
fn resolve_once(given: &Path) -> Option<PathBuf> {
    let link = std::fs::symlink_metadata(given).is_ok_and(|meta| meta.file_type().is_symlink());
    if link {
        std::fs::canonicalize(given).ok()
    } else if cfg!(windows) {
        resolve(given)
    } else {
        resolve_folder(given)
    }
}

/// Whether `path` is one of `dirs` or inside one, as given or resolved (symbolic links and
/// dot segments), the folders compared as given and resolved too. Letter case counts only
/// where file names are case-sensitive by default (not on Windows or macOS).
pub fn inside(path: &str, dirs: &[PathBuf]) -> bool {
    let given = Path::new(path);
    std::iter::once(given.to_path_buf()).chain(resolve(given)).any(|form| under(&form, dirs))
}

/// `inside` for a path already resolved, which is not resolved again.
pub fn under(path: &Path, dirs: &[PathBuf]) -> bool {
    dirs.iter()
        .flat_map(|dir| std::iter::once(dir.clone()).chain(std::fs::canonicalize(dir).ok()))
        .any(|root| starts_with(path, &root, FOLD))
}

/// Whether `path` is `dir` or inside it, both resolved (symbolic links and dot segments): a
/// path reached through a link inside `dir` that leads out of it is not.
pub fn inside_resolved(path: &str, dir: &Path) -> bool {
    match (resolve(Path::new(path)), std::fs::canonicalize(dir)) {
        (Some(path), Ok(dir)) => starts_with(&path, &dir, FOLD),
        _ => false,
    }
}

/// Where file names are case-insensitive by default; a volume may still be case-sensitive.
const FOLD: bool = cfg!(any(windows, target_os = "macos"));

/// Whether `path` is `dir` or inside it. With `fold`, a path whose start differs from `dir`
/// only in letter case counts only when that start is `dir` itself on disk: a case-sensitive
/// volume may hold `report.gladdoc` beside a granted `Report.gladdoc`.
fn starts_with(path: &Path, dir: &Path, fold: bool) -> bool {
    if path.starts_with(dir) {
        return true;
    }
    if !fold {
        return false;
    }
    let lower = |path: &Path| -> Vec<String> {
        path.components().map(|part| part.as_os_str().to_string_lossy().to_lowercase()).collect()
    };
    let (parts, dir_parts) = (lower(path), lower(dir));
    parts.len() >= dir_parts.len()
        && parts[..dir_parts.len()] == dir_parts[..]
        && same_entry(&path.components().take(dir_parts.len()).collect::<PathBuf>(), dir)
}

/// A `.git/hooks` or shell file below a granted project folder would let a page script run
/// code; the app reads and writes no dot-files there (desktop-file-access.md, Granted paths).
fn hidden_below(path: &Path, folder: &Path) -> bool {
    path.components()
        .skip(folder.components().count())
        .any(|part| part.as_os_str().to_string_lossy().starts_with('.'))
}

/// Whether two paths name the same file or folder on disk.
fn same_entry(a: &Path, b: &Path) -> bool {
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        matches!(
            (std::fs::metadata(a), std::fs::metadata(b)),
            (Ok(a), Ok(b)) if a.dev() == b.dev() && a.ino() == b.ino()
        )
    }
    // Windows resolves a name to the case it has on disk
    #[cfg(not(unix))]
    {
        matches!((std::fs::canonicalize(a), std::fs::canonicalize(b)), (Ok(a), Ok(b)) if a == b)
    }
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
        // the file it names now, and the path itself in its resolved folder: a link that a save
        // replaced with a file stays granted
        for form in [resolve(given), resolve_folder(given)] {
            if let Some(form) = form.and_then(|p| p.into_os_string().into_string().ok()) {
                if !forms.contains(&form) {
                    forms.push(form);
                }
            }
        }
        self.entries.retain(|entry| !forms.contains(entry));
        self.entries.extend(forms);
        self.trim();
        self.entries != before
    }

    /// Record a package folder the user chose (docs/spec/gladdoc.md, Folder form): what is
    /// inside it, resolved, may be read and written too. Returns whether the list changed.
    pub fn grant_folder(&mut self, path: &str) -> bool {
        let Some(resolved) = resolve(Path::new(path)).and_then(|p| p.into_os_string().into_string().ok()) else {
            return false;
        };
        let entries = [format!("{GIVEN}{path}"), format!("{FOLDER}{resolved}")];
        let before = self.entries.clone();
        self.entries.retain(|existing| !entries.contains(existing));
        self.entries.extend(entries);
        self.trim();
        self.entries != before
    }

    /// Whether the native commands may read or write this path, compared as it resolves now:
    /// a path whose folder link has since been pointed elsewhere names another file.
    pub fn allows(&self, path: &str) -> bool {
        self.granted(path).is_some()
    }

    /// The path as it resolved when it was allowed, for the command to use instead of the
    /// path as given (desktop-file-access.md, Checked, then used).
    pub fn granted(&self, path: &str) -> Option<PathBuf> {
        let given = Path::new(path);
        if !given.is_absolute() {
            return None;
        }
        let form = resolve_once(given)?;
        (self.in_folder(&form) || form.to_str().is_some_and(|text| self.contains(text))).then_some(form)
    }

    /// Whether this exact path was granted, as a file or as a package folder itself (not
    /// what is inside it), compared as text: no file system call.
    pub fn holds(&self, path: &str) -> bool {
        self.contains(path) || [FOLDER, GIVEN].iter().any(|mark| self.contains(&format!("{mark}{path}")))
    }

    /// The path as it resolved when it was allowed inside a granted folder (or as one).
    pub fn granted_in_folder(&self, path: &str) -> Option<PathBuf> {
        let given = Path::new(path);
        if !given.is_absolute() {
            return None;
        }
        let resolved = resolve_once(given)?;
        self.in_folder(&resolved).then_some(resolved)
    }

    /// An entry inside a granted folder by its own name in its resolved folder, so a link is
    /// the link itself, never what it leads to; never a granted folder itself.
    pub fn entry_in_folder(&self, path: &str) -> Option<PathBuf> {
        let entry = resolve_folder(Path::new(path))?;
        // Windows: judged on the whole resolved path too, as before (an 8.3 short name may
        // drop a hidden name's dot); what is removed is still the entry itself
        let judged = if cfg!(windows) { vec![resolve_once(Path::new(path))?, entry.clone()] } else { vec![entry.clone()] };
        judged.iter().all(|form| self.in_folder(form) && !self.is_folder(form)).then_some(entry)
    }

    /// A granted folder itself, letter case as `in_folder` compares it.
    fn is_folder(&self, path: &Path) -> bool {
        let depth = path.components().count();
        self.entries
            .iter()
            .filter_map(|entry| entry.strip_prefix(FOLDER))
            .map(Path::new)
            .any(|folder| folder.components().count() == depth && starts_with(path, folder, FOLD))
    }

    /// A resolved path inside a granted folder: a link inside it that leads out is not, and a
    /// link that leads nowhere is nothing (never its own name in its folder).
    fn in_folder(&self, resolved: &Path) -> bool {
        self.entries
            .iter()
            .filter_map(|entry| entry.strip_prefix(FOLDER))
            .map(Path::new)
            .any(|folder| starts_with(resolved, folder, FOLD) && !hidden_below(resolved, folder))
    }

    fn contains(&self, path: &str) -> bool {
        self.entries.iter().any(|entry| entry == path)
    }

    fn trim(&mut self) {
        // Three entries per grant at most.
        let excess = self.entries.len().saturating_sub(LIMIT * 3);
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
    fn holds_matches_an_exact_grant_or_a_granted_folder_itself() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let folder = scratch.0.join("Book.gladsheet");
        std::fs::create_dir(&folder).unwrap();
        let folder = std::fs::canonicalize(&folder).unwrap().to_string_lossy().into_owned();
        let mut granted = GrantedPaths::default();
        assert!(!granted.holds(&report));
        granted.grant(&report);
        granted.grant_folder(&folder);
        assert!(granted.holds(&report));
        assert!(granted.holds(&folder));
        // compared as text: what is inside the folder, or the file written another way, is not held
        assert!(!granted.holds(&format!("{folder}/body.gdt")));
        assert!(!granted.holds(&format!("{report}/../report.docx")));
        #[cfg(unix)]
        {
            // a folder granted through a link is known by that name, which grants nothing itself
            let linked = scratch.0.join("Linked.gladdoc");
            std::os::unix::fs::symlink(&folder, &linked).unwrap();
            let linked = linked.to_string_lossy().into_owned();
            assert!(!granted.holds(&linked));
            assert!(granted.grant_folder(&linked) && granted.holds(&linked));
            std::fs::remove_file(&linked).unwrap();
            std::fs::create_dir(&linked).unwrap();
            assert!(!granted.allows(&format!("{linked}/body.gdt")));
        }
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
    fn the_apps_private_folders_are_inside_through_links_and_dot_segments() {
        let scratch = Scratch::new();
        let private = scratch.0.join("config");
        std::fs::create_dir(&private).unwrap();
        std::fs::write(private.join("local-agents.json"), b"{}").unwrap();
        std::fs::create_dir(scratch.0.join("other")).unwrap();
        let dirs = [private.clone()];
        assert!(inside(&private.join("local-agents.json").to_string_lossy(), &dirs));
        assert!(inside(&private.join("new.json").to_string_lossy(), &dirs), "a file not written yet");
        assert!(inside(&private.to_string_lossy(), &dirs));
        assert!(inside(&scratch.path("other/../config/local-agents.json"), &dirs));
        assert!(!inside(&scratch.file("report.docx"), &dirs));
        assert!(!inside(&scratch.path("config-old.json"), &dirs), "a sibling with the same start");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(private.join("local-agents.json"), scratch.0.join("agents.txt")).unwrap();
            assert!(inside(&scratch.path("agents.txt"), &dirs));
            std::os::unix::fs::symlink(&private, scratch.0.join("folder")).unwrap();
            assert!(inside(&scratch.path("folder/local-agents.json"), &dirs));
            // the folder named through a link is compared resolved
            assert!(inside(&private.join("local-agents.json").to_string_lossy(), &[scratch.0.join("folder")]));
        }
        if cfg!(any(windows, target_os = "macos")) {
            assert!(inside(&private.join("LOCAL-AGENTS.JSON").to_string_lossy().to_uppercase(), &dirs));
        }
    }

    #[test]
    fn a_granted_folder_admits_what_is_inside_it_but_not_links_out_or_siblings() {
        let scratch = Scratch::new();
        let folder = scratch.0.join("Report.gladdoc");
        std::fs::create_dir(&folder).unwrap();
        std::fs::create_dir(folder.join("media")).unwrap();
        let secret = scratch.file("secret.txt");
        let mut granted = GrantedPaths::default();
        assert!(granted.grant_folder(&folder.to_string_lossy()));
        assert!(granted.allows(&folder.to_string_lossy()));
        assert!(granted.allows(&folder.join("media/new.png").to_string_lossy()), "a file not written yet");
        assert!(granted.allows(&folder.join("media/../body.gdt").to_string_lossy()));
        assert!(!granted.allows(&secret));
        assert!(!granted.allows(&folder.join("../secret.txt").to_string_lossy()));
        assert!(!granted.allows(&scratch.path("Report.gladdoc-old")));
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&secret, folder.join("trap.txt")).unwrap();
            assert!(!granted.allows(&folder.join("trap.txt").to_string_lossy()));
        }
        let restored = GrantedPaths::new(granted.entries().to_vec());
        assert!(restored.allows(&folder.join("body.gdt").to_string_lossy()));
        assert!(restored.entry_in_folder(&folder.to_string_lossy()).is_none(), "the folder itself");
        assert!(restored.entry_in_folder(&folder.join("media").to_string_lossy()).is_some());
        assert!(restored.granted_in_folder(&folder.join("media").to_string_lossy()).is_some());
        // a file granted alone is not a folder's inside
        let report = scratch.file("report.docx");
        granted.grant(&report);
        assert!(granted.granted_in_folder(&report).is_none());
    }

    #[test]
    fn a_granted_folder_does_not_admit_hidden_names_below_it() {
        let scratch = Scratch::new();
        let folder = scratch.0.join(".work").join("Projects");
        std::fs::create_dir_all(folder.join(".git/hooks")).unwrap();
        std::fs::create_dir_all(folder.join("site/.vscode")).unwrap();
        let mut granted = GrantedPaths::default();
        assert!(granted.grant_folder(&folder.to_string_lossy()));
        // a hidden name above the folder is the user's own pick
        assert!(granted.allows(&folder.to_string_lossy()));
        assert!(granted.allows(&folder.join("site/index.html").to_string_lossy()));
        assert!(granted.allows(&folder.join("site/a.b.png").to_string_lossy()));
        for hidden in [".git/hooks/pre-commit", ".git", ".envrc", "site/.vscode/x.json", "site/../.envrc"] {
            let path = folder.join(hidden).to_string_lossy().into_owned();
            assert!(!granted.allows(&path) && granted.granted_in_folder(&path).is_none(), "{hidden}");
        }
    }

    /// `site/ENVRC~1` after `\\?\` is one name no file has, so it would be judged as written,
    /// not as the `.envrc` it opens once the two are joined to the resolved folder.
    #[cfg(windows)]
    #[test]
    fn a_verbatim_path_with_a_slash_is_not_granted() {
        let scratch = Scratch::new();
        std::fs::create_dir(scratch.0.join("site")).unwrap();
        let folder = std::fs::canonicalize(&scratch.0).unwrap().to_string_lossy().into_owned();
        assert!(folder.starts_with(r"\\?\"), "{folder}");
        let mut granted = GrantedPaths::default();
        granted.grant_folder(&folder);
        assert!(granted.allows(&format!(r"{folder}\site\new.txt")));
        for path in [format!(r"{folder}\site/ENVRC~1"), format!("{folder}/site"), format!(r"{folder}\C:new.txt")] {
            assert!(!granted.allows(&path), "{path}");
            assert!(granted.granted_in_folder(&path).is_none() && granted.entry_in_folder(&path).is_none(), "{path}");
        }
    }

    #[cfg(unix)]
    #[test]
    fn a_file_grant_does_not_follow_a_folder_link_that_now_leads_elsewhere() {
        let scratch = Scratch::new();
        for project in ["a", "b"] {
            std::fs::create_dir(scratch.0.join(project)).unwrap();
            std::fs::write(scratch.0.join(project).join("report.docx"), b"x").unwrap();
        }
        let current = scratch.0.join("current");
        std::os::unix::fs::symlink(scratch.0.join("a"), &current).unwrap();
        let report = scratch.path("current/report.docx");
        let mut granted = GrantedPaths::default();
        granted.grant(&report);
        assert!(granted.allows(&report));
        std::fs::remove_file(&current).unwrap();
        std::os::unix::fs::symlink(scratch.0.join("b"), &current).unwrap();
        assert!(!granted.allows(&report), "the same path now names project b's report");
        assert!(!granted.allows(&scratch.path("b/report.docx")));
        assert!(granted.allows(&scratch.path("a/report.docx")));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_grant_does_not_follow_the_file_once_it_became_a_link_elsewhere() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let secret = scratch.file("secret.txt");
        let mut granted = GrantedPaths::default();
        granted.grant(&report);
        std::fs::remove_file(&report).unwrap();
        std::os::unix::fs::symlink(&secret, &report).unwrap();
        assert!(!granted.allows(&report), "the granted name now leads to an ungranted file");
        // a link to a granted file still counts
        std::fs::remove_file(&report).unwrap();
        let moved = scratch.file("moved.docx");
        granted.grant(&moved);
        std::os::unix::fs::symlink(&moved, &report).unwrap();
        assert!(granted.allows(&report));
    }

    #[cfg(unix)]
    #[test]
    fn a_file_grant_does_not_match_once_the_file_became_a_link_that_leads_nowhere() {
        let scratch = Scratch::new();
        let report = scratch.file("report.docx");
        let mut granted = GrantedPaths::default();
        granted.grant(&report);
        std::fs::remove_file(&report).unwrap();
        std::os::unix::fs::symlink(scratch.0.join("missing.docx"), &report).unwrap();
        assert!(!granted.allows(&report), "a save would replace the user's link");
    }

    #[cfg(unix)]
    #[test]
    fn a_folder_grant_does_not_match_a_link_inside_it_that_leads_nowhere() {
        let scratch = Scratch::new();
        let mut granted = GrantedPaths::default();
        granted.grant_folder(&scratch.0.to_string_lossy());
        let report = scratch.path("report.docx");
        std::os::unix::fs::symlink(scratch.0.join("missing.docx"), &report).unwrap();
        assert!(!granted.allows(&report), "a save would replace the user's link");
        // a file in the folder still counts
        assert!(granted.allows(&scratch.file("notes.txt")));
    }

    #[test]
    fn a_folder_grant_folds_letter_case_only_for_the_same_folder_on_disk() {
        // a case-sensitive volume holds `Report.gladdoc` and `report.gladdoc` side by side
        let scratch = Scratch::new();
        let granted = scratch.0.join("Report.gladdoc");
        let sibling = scratch.0.join("report.gladdoc");
        std::fs::create_dir(&granted).unwrap();
        assert!(starts_with(&granted.join("body.gdt"), &granted, true));
        // a case-insensitive volume (Windows and macOS by default) cannot hold the sibling:
        // there both names are the granted folder itself
        if std::fs::create_dir(&sibling).is_ok() {
            assert!(!starts_with(&sibling.join("body.gdt"), &granted, true));
            assert!(!starts_with(&sibling.join("body.gdt"), &granted, false));
        } else {
            assert!(starts_with(&sibling.join("body.gdt"), &granted, true));
        }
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
        for index in 0..LIMIT * 3 {
            granted.grant(&scratch.path(&format!("{index}.docx")));
        }
        assert!(granted.entries().len() <= LIMIT * 3);
        assert!(!granted.allows(&first));
        assert!(granted.allows(&scratch.path(&format!("{}.docx", LIMIT * 3 - 1))));
        // Granting again moves a path to the end instead of duplicating it.
        let last = scratch.path("0.docx");
        let length = granted.entries().len();
        granted.grant(&last);
        granted.grant(&last);
        assert_eq!(granted.entries().len(), length);
        assert!(granted.allows(&last));
    }
}
