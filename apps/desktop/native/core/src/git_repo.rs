// SPDX-License-Identifier: Apache-2.0
//! Which repository a document's history is in, and whether a version may be added to it now
//! (docs/spec/git-folder.md, Repositories a save leaves alone).
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use gix::ObjectId;

const ELSEWHERE: &str = "This folder's git data is kept elsewhere: GladOffice keeps no history in it.";

/// An error with its causes: gitoxide's first line often names only the step that failed.
pub fn err(error: impl std::error::Error) -> String {
    let mut text = error.to_string();
    let mut cause = error.source();
    while let Some(next) = cause {
        let line = next.to_string();
        if !text.contains(&line) {
            text = format!("{text}: {line}");
        }
        cause = next.source();
    }
    text
}

/// The repository around `start`, or None when there is none. One that is there but cannot be
/// read (damaged, or in a form gitoxide does not know) is an error: taken for none, a new
/// repository would be made inside it. A linked worktree counts only when its administrative
/// folder names this worktree's own `.git` file: a copy of a worktree's folder carries the
/// same pointer, and would move the original worktree's branch and index.
pub fn around(start: &Path) -> Result<Option<gix::Repository>, String> {
    // a `.git` that is a link (to a folder or a file) is git data kept elsewhere: a copy that
    // links the original's would move its branch
    let found = start.ancestors().find_map(|dir| std::fs::symlink_metadata(dir.join(".git")).ok());
    if found.is_some_and(|meta| meta.file_type().is_symlink()) {
        return Err(ELSEWHERE.into());
    }
    let repo = match gix::discover(start) {
        Ok(repo) => repo,
        Err(error) => {
            let there = start.ancestors().any(|dir| dir.join(".git").is_file() || dir.join(".git/objects").exists());
            return if there { Err(format!("GladOffice cannot read this folder's git data: {}", err(error))) } else { Ok(None) };
        }
    };
    // the `.git` of the worktree git opened, which may lie above one the walk stopped at
    let own = repo.workdir().map(|dir| dir.join(".git"));
    if own.as_deref().is_some_and(|own| std::fs::symlink_metadata(own).is_ok_and(|meta| meta.file_type().is_symlink())) {
        return Err(ELSEWHERE.into());
    }
    let pointer = own.filter(|pointer| pointer.is_file());
    if repo.git_dir().join("commondir").is_file() {
        // the backlink may be relative to the administrative folder (worktree.useRelativePaths)
        let named = std::fs::read_to_string(repo.git_dir().join("gitdir")).ok();
        let named = named.and_then(|named| std::fs::canonicalize(repo.git_dir().join(named.trim())).ok());
        let own = pointer.and_then(|pointer| std::fs::canonicalize(pointer).ok());
        if named.is_none() || named != own {
            return Err("This folder is a copy of another git worktree: GladOffice keeps no history in it.".into());
        }
    } else if pointer.is_some() && repo.config_snapshot().string("core.worktree").is_none() {
        // a `.git` file to a repository kept elsewhere (`git init --separate-git-dir`) names
        // no folder back, so a copy of the folder cannot be told from it; a submodule's
        // repository names its folder (`core.worktree`), which a copy is not
        return Err(ELSEWHERE.into());
    }
    // gitoxide reads only branches kept as files and says nothing of another form: a version
    // would go to a branch git never looks at
    if repo.config_snapshot().string("extensions.refStorage").is_some_and(|form| !form.eq_ignore_ascii_case(b"files")) {
        return Err("This folder's git data keeps its branches in a form GladOffice does not know (reftable), so it keeps no history in it.".into());
    }
    Ok(Some(repo))
}

/// The commit HEAD names, or None before the first one. A branch that cannot be read is an
/// error: taken for none, the next version would start a new history in its place.
pub fn tip(repo: &gix::Repository) -> Result<Option<ObjectId>, String> {
    let head = current(repo)?;
    if head.is_unborn() {
        return Ok(None);
    }
    Ok(head.try_into_peeled_id().map_err(err)?.map(|id| id.detach()))
}

fn current(repo: &gix::Repository) -> Result<gix::Head<'_>, String> {
    repo.head().map_err(|error| format!("Cannot read git's current branch of the history folder: {}", err(error)))
}

/// Those of `paths` (files) git ignores, by its own rules: one it tracks (the index has it)
/// stays tracked whatever they say.
pub fn ignored<'a>(
    repo: &gix::Repository,
    index: &gix::index::State,
    paths: impl IntoIterator<Item = &'a str>,
) -> Result<BTreeSet<String>, String> {
    let cannot = |error: String| format!("Cannot read git's ignore rules of the history folder: {error}");
    let mut repo = repo.clone();
    // git reads a relative path from the working folder, gitoxide from the app's current one
    let rules = repo.config_snapshot().string("core.excludesFile").map(|rules| rules.to_string());
    let rules = rules.filter(|rules| !rules.is_empty() && !rules.starts_with(['~', '%']) && Path::new(rules).is_relative());
    if let Some(rules) = rules.and_then(|rules| repo.workdir().map(|root| root.join(rules))) {
        let mut config = repo.config_snapshot_mut();
        config.set_raw_value("core.excludesFile", rules.to_string_lossy().as_ref()).map_err(|error| cannot(err(error)))?;
        config.commit().map_err(|error| cannot(err(error)))?;
    }
    let mut rules = repo.excludes(index, None, Default::default()).map_err(|error| cannot(err(error)))?;
    let mut ignored = BTreeSet::new();
    for path in paths {
        let file = Some(gix::index::entry::Mode::FILE);
        if index.entry_by_path(path.into()).is_none()
            && rules.at_path(Path::new(path), file).map_err(|error| cannot(format!("{path}: {}", err(error))))?.is_excluded()
        {
            ignored.insert(path.to_owned());
        }
    }
    Ok(ignored)
}

/// Refused when git ignores one of the document's own files: a version without it would restore
/// a broken document. The shell knows this reason by its words (`gitIgnores`, git-folder/shell.ts).
pub fn not_ignored<'a>(
    repo: &gix::Repository,
    index: &gix::index::State,
    paths: impl IntoIterator<Item = &'a str>,
) -> Result<(), String> {
    match ignored(repo, index, paths)?.first() {
        Some(path) => Err(format!("git ignores {path}, so GladOffice keeps no history of the document.")),
        None => Ok(()),
    }
}

/// A folder of ours in the temporary folder, gone when dropped.
pub struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// The repository `folder` would become, before anything is made in it: an empty one elsewhere
/// with `folder` as its working folder, so git's own rules (the user's global file, the
/// `.gitignore`s already there) answer as they will.
pub fn future(folder: &Path) -> Result<(gix::Repository, Scratch), String> {
    static NEXT: AtomicUsize = AtomicUsize::new(0);
    let time = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
    let name = format!("gladoffice-git-check-{}-{}-{time}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed));
    let dir = std::env::temp_dir().join(name);
    // never one that is there: another user could have put it in a shared temporary folder
    let cannot = |error: String| format!("GladOffice cannot use the system's temporary folder to check git's settings: {error}");
    std::fs::create_dir(&dir).map_err(|error| cannot(err(error)))?;
    let scratch = Scratch(dir);
    let mut repo = gix::init(&scratch.0).map_err(|error| cannot(err(error)))?;
    repo.set_workdir(folder.to_path_buf()).map_err(err)?;
    Ok((repo, scratch))
}

/// Refused while a version would come in the way of git's own work, or be lost with it. Asked
/// with the index lock held: a merge that started while the save waited has written its state.
pub fn ready(repo: &gix::Repository, index: &gix::index::State, rel: &str) -> Result<(), String> {
    // a merge (rebase, cherry-pick…) under way is git's to finish: a save's single-parent
    // commit would mark its conflicts resolved
    if repo.state().is_some() {
        return Err("The history folder is in the middle of a git merge or rebase: finish it in git first.".into());
    }
    // no branch would hold the version: the next checkout or submodule update drops it
    if current(repo)?.is_detached() {
        return Err("The history folder is on no branch in git (a detached HEAD), where a version would get lost: switch to a branch in git first.".into());
    }
    // a submodule that is not checked out, or a folder the sparse index keeps folded, would be
    // replaced by the few files the save has
    let folders = rel.match_indices('/').map(|(at, _)| &rel[..at]);
    let submodule = |folder: &&str| {
        index.entry_by_path((*folder).into()).is_some_and(|entry| entry.mode == gix::index::entry::Mode::COMMIT)
    };
    if let Some(name) = folders.clone().find(submodule) {
        return Err(format!("{name} is a git submodule that is not checked out: check it out in git first."));
    }
    let folded = |folder: &&str| index.entry_by_path(format!("{folder}/").as_str().into()).is_some();
    if let Some(name) = folders.chain([rel]).find(folded) {
        return Err(format!("{name} is left out of this checkout (git's sparse-checkout): add it in git first."));
    }
    Ok(())
}
