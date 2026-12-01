// SPDX-License-Identifier: Apache-2.0
//! `GitStore` on gitoxide (docs/spec/git-folder.md, Code): pure Rust, no network.
//! A commit holds only the document's path: its tree is HEAD's with that document's entries
//! changed one by one (entries the package code never writes, dot-files and dot-folders, stay
//! as they are), each file in git's form (its clean conversion: `core.autocrlf`,
//! `.gitattributes`) and mode, and git's index takes the same entries under its lock, so other
//! changes in the repository stay as they are.
use std::collections::{BTreeMap, BTreeSet};
use std::io::Read;
use std::path::{Path, PathBuf};

use gix::bstr::ByteSlice;
use gix::objs::tree::EntryKind;
use gix::ObjectId;

use crate::git_folder::{Comparison, Files, GitStore, Version};

/// Who commits when git's configuration names nobody.
const FALLBACK_NAME: &str = "GladOffice";
const NOTES: &str = "refs/notes/commits";
/// How many commits the log reads at most to find a document's versions.
const WALK_LIMIT: usize = 20_000;
/// The limits a package is read within (docs/spec/quality.md, Malformed files): a version
/// larger than this is refused before it is loaded.
const MAX_ENTRIES: usize = 20_000;
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;

/// The `.gitattributes` of a new repository: the lines of the format pages (docs/format).
pub const GITATTRIBUTES: &str = "\
**/*.glad/media/** binary
**/*.glad/*.json text eol=lf
**/*.glad/pages/*.json text eol=lf
**/*.glad/mimetype -text
**/*.glad/kind -text
**/*.gladdoc/** text=auto eol=lf
**/*.gladsheet/** text=auto eol=lf
";

pub struct Gix;

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

/// A blob's id and its tree entry kind (a file, or an executable one).
type Blob = (ObjectId, EntryKind);

/// The repository that holds `document`, found from the document's folder (never from inside
/// a package folder), and the document's `/` path in it.
fn open(document: &Path) -> Result<(gix::Repository, String), String> {
    let start = document.parent().ok_or("The document has no folder.")?;
    let repo = gix::discover(start).map_err(err)?;
    let rel = relative(&repo, document)?;
    Ok((repo, rel))
}

fn relative(repo: &gix::Repository, path: &Path) -> Result<String, String> {
    let root = repo.workdir().ok_or("The history folder has no working folder.")?;
    let root = std::fs::canonicalize(root).map_err(err)?;
    // a document not written yet resolves through its folder
    let full = std::fs::canonicalize(path).or_else(|_| {
        let parent = path.parent().ok_or("No folder")?;
        std::fs::canonicalize(parent)
            .map(|parent| parent.join(path.file_name().unwrap_or_default()))
            .map_err(err)
    })?;
    let rel = full.strip_prefix(&root).map_err(|_| "The document is outside its history folder.".to_string())?;
    let parts: Vec<String> = rel.components().map(|part| part.as_os_str().to_string_lossy().into_owned()).collect();
    if parts.is_empty() {
        return Err("The document is the history folder itself.".into());
    }
    Ok(parts.join("/"))
}

/// A name below the document: `""` for the document itself.
fn below(rel: &str, path: &str) -> String {
    path.strip_prefix(rel).map(|rest| rest.trim_start_matches('/').to_owned()).unwrap_or_default()
}

/// An entry the package code never reads or writes: a dot-file or anything in a dot-folder.
fn hidden(rel: &str, path: &str) -> bool {
    below(rel, path).split('/').any(|part| part.starts_with('.'))
}

/// The document's files on disk: repository path, file and whether it is executable;
/// dot-files and dot-folders skipped as the package code skips them. Refused past the limits.
fn working_files(document: &Path, rel: &str) -> Result<Vec<(String, PathBuf, bool)>, String> {
    fn executable(meta: &std::fs::Metadata) -> bool {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            meta.permissions().mode() & 0o111 != 0
        }
        #[cfg(not(unix))]
        {
            let _ = meta;
            false
        }
    }
    let mut files = Vec::new();
    let mut total = 0u64;
    let mut add = |path: String, file: PathBuf, meta: std::fs::Metadata| -> Result<(), String> {
        total += meta.len();
        if files.len() >= MAX_ENTRIES || total > MAX_BYTES {
            return Err("The document is too large to keep its history.".into());
        }
        files.push((path, file, executable(&meta)));
        Ok(())
    };
    if document.is_dir() {
        let mut stack = vec![(document.to_path_buf(), rel.to_owned())];
        while let Some((dir, prefix)) = stack.pop() {
            for entry in std::fs::read_dir(&dir).map_err(err)? {
                let entry = entry.map_err(err)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    continue;
                }
                let kind = entry.file_type().map_err(err)?;
                let path = format!("{prefix}/{name}");
                if kind.is_dir() {
                    stack.push((entry.path(), path));
                } else if kind.is_file() {
                    add(path, entry.path(), entry.metadata().map_err(err)?)?;
                }
            }
        }
    } else if document.is_file() {
        add(rel.to_owned(), document.to_path_buf(), std::fs::metadata(document).map_err(err)?)?;
    }
    Ok(files)
}

/// Git's form of the files (`convert_to_git`), hashed one at a time; `write` stores the blobs
/// whose ids `before` does not have. Only one file's bytes are in memory at once.
fn scan(
    repo: &gix::Repository,
    document: &Path,
    rel: &str,
    before: &BTreeMap<String, Blob>,
    write: bool,
) -> Result<BTreeMap<String, Blob>, String> {
    let files = working_files(document, rel)?;
    let (mut pipeline, index) = repo.filter_pipeline(None).map_err(err)?;
    let mut after = BTreeMap::new();
    for (path, file, executable) in files {
        let mut bytes = Vec::new();
        {
            let source = std::fs::File::open(&file).map_err(err)?;
            let outcome = pipeline.convert_to_git(source, Path::new(&path), &index).map_err(err)?;
            match outcome {
                gix::filter::plumbing::pipeline::convert::ToGitOutcome::Unchanged(mut read) => {
                    read.read_to_end(&mut bytes).map_err(err)?;
                }
                gix::filter::plumbing::pipeline::convert::ToGitOutcome::Process(mut read) => {
                    read.read_to_end(&mut bytes).map_err(err)?;
                }
                gix::filter::plumbing::pipeline::convert::ToGitOutcome::Buffer(buffer) => bytes.extend_from_slice(buffer),
            }
        }
        let id = gix::objs::compute_hash(repo.object_hash(), gix::objs::Kind::Blob, &bytes).map_err(err)?;
        let kind = if executable { EntryKind::BlobExecutable } else { EntryKind::Blob };
        if write && before.get(&path).map(|blob| blob.0) != Some(id) {
            repo.write_blob(&bytes).map_err(err)?;
        }
        after.insert(path, (id, kind));
    }
    Ok(after)
}

/// Every blob below `tree` by its path after `prefix`.
fn flatten(repo: &gix::Repository, tree: ObjectId, prefix: &str, out: &mut BTreeMap<String, Blob>) -> Result<(), String> {
    let tree = repo.find_tree(tree).map_err(err)?;
    for entry in tree.decode().map_err(err)?.entries {
        let path =
            if prefix.is_empty() { entry.filename.to_str_lossy().into_owned() } else { format!("{prefix}/{}", entry.filename.to_str_lossy()) };
        if entry.mode.is_tree() {
            flatten(repo, entry.oid.to_owned(), &path, out)?;
        } else if entry.mode.is_blob() {
            out.insert(path, (entry.oid.to_owned(), entry.mode.kind()));
        }
    }
    Ok(())
}

/// The document's blobs at a commit (none when the commit does not have its path).
fn at_commit(repo: &gix::Repository, commit: Option<ObjectId>, rel: &str) -> Result<BTreeMap<String, Blob>, String> {
    let mut out = BTreeMap::new();
    let Some(commit) = commit else { return Ok(out) };
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    let Some(entry) = tree.lookup_entry_by_path(rel).map_err(err)? else { return Ok(out) };
    if entry.mode().is_tree() {
        flatten(repo, entry.object_id(), rel, &mut out)?;
    } else if entry.mode().is_blob() {
        out.insert(rel.to_owned(), (entry.object_id(), entry.mode().kind()));
    }
    Ok(out)
}

/// The document's entries the package code writes (not dot-files or dot-folders).
fn visible(rel: &str, blobs: BTreeMap<String, Blob>) -> BTreeMap<String, Blob> {
    blobs.into_iter().filter(|(path, _)| !hidden(rel, path)).collect()
}

/// The id of the document's path at a commit, a tree or a blob, for the log.
fn path_id(repo: &gix::Repository, commit: ObjectId, rel: &str) -> Result<Option<ObjectId>, String> {
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    Ok(tree.lookup_entry_by_path(rel).map_err(err)?.map(|entry| entry.object_id()))
}

fn head(repo: &gix::Repository) -> Option<ObjectId> {
    repo.head_id().ok().map(|id| id.detach())
}

fn now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or_default();
    format!("{secs} +0000")
}

/// Commit `tree` on `reference` with the configured identity, or GladOffice's.
fn commit_tree(repo: &gix::Repository, reference: &str, message: &str, tree: ObjectId, parent: Option<ObjectId>) -> Result<ObjectId, String> {
    let time = now();
    let fallback = gix::actor::SignatureRef { name: FALLBACK_NAME.into(), email: "".into(), time: &time };
    let author = repo.author().and_then(Result::ok).unwrap_or(fallback);
    let committer = repo.committer().and_then(Result::ok).unwrap_or(fallback);
    repo.commit_as(committer, author, reference, message, tree, parent)
        .map(|id| id.detach())
        .map_err(err)
}

/// Git's index, read under its lock: an index that is missing starts empty; one that cannot
/// be read is an error, never replaced.
fn locked_index(repo: &gix::Repository) -> Result<(gix::lock::File, gix::index::File), String> {
    let path = repo.index_path();
    let lock = gix::lock::File::acquire_to_update_resource(
        &path,
        gix::lock::acquire::Fail::AfterDurationWithBackoff(std::time::Duration::from_secs(2)),
        None,
        0,
    )
    .map_err(|error| format!("The history folder is busy (git's index is locked): {error}"))?;
    let index = if path.exists() {
        gix::index::File::at(&path, repo.object_hash(), false, Default::default())
            .map_err(|error| format!("Cannot read git's index of the history folder: {error}"))?
    } else {
        gix::index::File::from_state(gix::index::State::new(repo.object_hash()), path)
    };
    Ok((lock, index))
}

fn commit_path(repo: &gix::Repository, document: &Path, rel: &str, message: &str) -> Result<Option<String>, String> {
    // the index lock first: no other writer of the index between our read and our write
    let (mut lock, mut index) = locked_index(repo)?;
    let parent = head(repo);
    let all = at_commit(repo, parent, rel)?;
    let before = visible(rel, all);
    let after = scan(repo, document, rel, &before, true)?;
    if after == before {
        return Ok(None);
    }
    let removed: Vec<&String> = before.keys().filter(|path| !after.contains_key(*path)).collect();
    let changed: Vec<(&String, &Blob)> = after.iter().filter(|(path, blob)| before.get(*path) != Some(blob)).collect();
    let base = match parent {
        Some(parent) => repo.find_commit(parent).map_err(err)?.tree_id().map_err(err)?.detach(),
        None => repo.empty_tree().id,
    };
    let mut editor = repo.edit_tree(base).map_err(err)?;
    for path in &removed {
        editor.remove(path.as_str()).map_err(err)?;
    }
    for (path, (id, kind)) in &changed {
        editor.upsert(path.as_str(), *kind, *id).map_err(err)?;
    }
    let tree = editor.write().map_err(err)?.detach();
    // the same entries in the index; its cached trees no longer match, so they go
    let gone: BTreeSet<&[u8]> =
        removed.iter().map(|path| path.as_bytes()).chain(changed.iter().map(|(path, _)| path.as_bytes())).collect();
    index.remove_entries(|_, path, _| gone.contains(&path.as_bytes()));
    for (path, (id, kind)) in &changed {
        let mode = if *kind == EntryKind::BlobExecutable {
            gix::index::entry::Mode::FILE_EXECUTABLE
        } else {
            gix::index::entry::Mode::FILE
        };
        index.dangerously_push_entry(Default::default(), *id, gix::index::entry::Flags::empty(), mode, path.as_bytes().as_bstr());
    }
    index.sort_entries();
    index.remove_tree();
    let id = commit_tree(repo, "HEAD", message, tree, parent)?;
    index.write_to(&mut lock, Default::default()).map_err(err)?;
    lock.commit().map_err(|error| error.error.to_string())?;
    Ok(Some(id.to_string()))
}

/// A commit's note, from `refs/notes/commits` (flat or fanned out names); none when absent.
fn note_of(repo: &gix::Repository, notes_tree: Option<&gix::Tree<'_>>, id: &str) -> Result<Option<String>, String> {
    let Some(tree) = notes_tree else { return Ok(None) };
    let entry = match tree.lookup_entry_by_path(id).map_err(err)? {
        Some(entry) => Some(entry),
        None => tree.lookup_entry_by_path(format!("{}/{}", &id[..2], &id[2..])).map_err(err)?,
    };
    let Some(entry) = entry else { return Ok(None) };
    Ok(Some(repo.find_blob(entry.object_id()).map_err(err)?.data.to_str_lossy().trim_end().to_owned()))
}

fn notes_tree(repo: &gix::Repository) -> Result<Option<gix::Tree<'_>>, String> {
    let Some(mut reference) = repo.try_find_reference(NOTES).map_err(err)? else { return Ok(None) };
    let commit = reference.peel_to_id().map_err(err)?.detach();
    Ok(Some(repo.find_commit(commit).map_err(err)?.tree().map_err(err)?))
}

/// A version by its id, `HEAD` for the last one, and `<id>^` for the one before it.
fn parse_id(repo: &gix::Repository, version: &str) -> Result<ObjectId, String> {
    if let Some(child) = version.strip_suffix('^') {
        let child = parse_id(repo, child)?;
        let parent = repo.find_commit(child).map_err(err)?.parent_ids().next().map(|id| id.detach());
        return parent.ok_or_else(|| "That version is the first one.".into());
    }
    if version == "HEAD" {
        return head(repo).ok_or_else(|| "The history has no version yet.".into());
    }
    let id = ObjectId::from_hex(version.as_bytes()).map_err(err)?;
    repo.find_commit(id).map_err(err)?;
    Ok(id)
}

impl GitStore for Gix {
    fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String> {
        if let Ok(repo) = gix::discover(folder) {
            return repo.workdir().map(Path::to_path_buf).ok_or_else(|| "That folder's history has no working folder.".into());
        }
        let repo = gix::init(folder).map_err(err)?;
        let attributes = folder.join(".gitattributes");
        if !attributes.exists() {
            std::fs::write(&attributes, GITATTRIBUTES).map_err(err)?;
        }
        commit_path(&repo, &attributes, ".gitattributes", "Start history")?;
        Ok(folder.to_path_buf())
    }

    fn changes(&self, document: &Path) -> Result<Vec<String>, String> {
        let (repo, rel) = open(document)?;
        let before = visible(&rel, at_commit(&repo, head(&repo), &rel)?);
        let after = scan(&repo, document, &rel, &before, false)?;
        let mut changed: Vec<String> =
            after.iter().filter(|(path, blob)| before.get(*path) != Some(blob)).map(|(path, _)| below(&rel, path)).collect();
        changed.extend(before.keys().filter(|path| !after.contains_key(*path)).map(|path| below(&rel, path)));
        changed.sort();
        Ok(changed)
    }

    fn commit(&self, document: &Path, message: &str) -> Result<Option<String>, String> {
        let (repo, rel) = open(document)?;
        commit_path(&repo, document, &rel, message)
    }

    fn log(&self, document: &Path, limit: usize) -> Result<Vec<Version>, String> {
        let (repo, rel) = open(document)?;
        let Some(tip) = head(&repo) else { return Ok(Vec::new()) };
        let notes = notes_tree(&repo)?;
        let mut versions = Vec::new();
        for info in repo.rev_walk([tip]).all().map_err(err)?.take(WALK_LIMIT) {
            let info = info.map_err(err)?;
            let own = path_id(&repo, info.id, &rel)?;
            let commit = repo.find_commit(info.id).map_err(err)?;
            let parent = commit.parent_ids().next().map(|id| id.detach());
            let before = match parent {
                Some(parent) => path_id(&repo, parent, &rel)?,
                None => None,
            };
            if own.is_none() || own == before {
                continue;
            }
            let id = info.id.to_string();
            versions.push(Version {
                time: commit.time().map_err(err)?.seconds * 1000,
                message: commit.message_raw_sloppy().to_str_lossy().lines().next().unwrap_or_default().to_owned(),
                // only the notes of the versions listed are read
                note: note_of(&repo, notes.as_ref(), &id)?,
                id,
            });
            if versions.len() >= limit {
                break;
            }
        }
        Ok(versions)
    }

    fn read(&self, document: &Path, version: &str, entries: Option<&[String]>) -> Result<Files, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let wanted: Option<BTreeSet<&str>> = entries.map(|names| names.iter().map(String::as_str).collect());
        let blobs: Vec<(String, ObjectId)> = at_commit(&repo, Some(id), &rel)?
            .into_iter()
            .map(|(path, (blob, _))| (below(&rel, &path), blob))
            .filter(|(name, _)| !hidden_name(name) && wanted.as_ref().is_none_or(|wanted| wanted.contains(name.as_str())))
            .collect();
        // the limits before anything is loaded: sizes from the object headers
        if blobs.len() > MAX_ENTRIES {
            return Err("This version is too large to open.".into());
        }
        let mut total = 0u64;
        for (_, blob) in &blobs {
            total += repo.find_header(*blob).map_err(err)?.size();
            if total > MAX_BYTES {
                return Err("This version is too large to open.".into());
            }
        }
        blobs.into_iter().map(|(name, blob)| Ok((name, repo.find_blob(blob).map_err(err)?.data.clone()))).collect()
    }

    fn compare(&self, document: &Path, version: &str) -> Result<Comparison, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let parent = repo.find_commit(id).map_err(err)?.parent_ids().next().map(|id| id.detach());
        let after = visible(&rel, at_commit(&repo, Some(id), &rel)?);
        let before = visible(&rel, at_commit(&repo, parent, &rel)?);
        let mut comparison = Comparison::default();
        for (path, blob) in &after {
            match before.get(path) {
                None => comparison.added.push(below(&rel, path)),
                Some(old) if old != blob => comparison.changed.push(below(&rel, path)),
                _ => {}
            }
        }
        comparison.removed = before.keys().filter(|path| !after.contains_key(*path)).map(|path| below(&rel, path)).collect();
        Ok(comparison)
    }

    fn set_note(&self, document: &Path, version: &str, note: &str) -> Result<(), String> {
        let (repo, _) = open(document)?;
        let id = parse_id(&repo, version)?.to_string();
        let parent = match repo.try_find_reference(NOTES).map_err(err)? {
            Some(mut reference) => Some(reference.peel_to_id().map_err(err)?.detach()),
            None => None,
        };
        let base = match parent {
            Some(parent) => repo.find_commit(parent).map_err(err)?.tree_id().map_err(err)?.detach(),
            None => repo.empty_tree().id,
        };
        let mut editor = repo.edit_tree(base).map_err(err)?;
        // git may have fanned the name out (`ab/cdef…`); either spelling goes
        editor.remove(id.as_str()).map_err(err)?;
        editor.remove(format!("{}/{}", &id[..2], &id[2..])).map_err(err)?;
        if !note.is_empty() {
            let blob = repo.write_blob(format!("{note}\n")).map_err(err)?.detach();
            editor.upsert(id.as_str(), EntryKind::Blob, blob).map_err(err)?;
        }
        let tree = editor.write().map_err(err)?.detach();
        commit_tree(&repo, NOTES, "Notes added by GladOffice", tree, parent)?;
        Ok(())
    }
}

/// A name below the document that the package code never reads (a dot-file or dot-folder).
fn hidden_name(name: &str) -> bool {
    name.split('/').any(|part| part.starts_with('.'))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("gladoffice-git-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write(path: &Path, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    /// A project with a package folder, made a history folder.
    fn project(name: &str) -> (PathBuf, PathBuf) {
        let dir = temp(name);
        let document = dir.join("report.gladdoc");
        write(&document.join("mimetype"), "application/vnd.gladoffice.document+zip");
        write(&document.join("text/document.gdt"), "first\n");
        Gix.open_or_init(&dir).unwrap();
        (dir, document)
    }

    fn tree_paths(dir: &Path, id: &str) -> Vec<String> {
        let repo = gix::open(dir).unwrap();
        let tree = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap().tree_id().unwrap().detach();
        let mut out = BTreeMap::new();
        flatten(&repo, tree, "", &mut out).unwrap();
        out.into_keys().collect()
    }

    #[test]
    fn turning_on_makes_a_repository_with_gitattributes_or_uses_the_one_around_it() {
        let (dir, _) = project("init");
        assert_eq!(std::fs::read_to_string(dir.join(".gitattributes")).unwrap(), GITATTRIBUTES);
        let log = Gix.log(&dir.join(".gitattributes"), 10).unwrap();
        assert_eq!(log.iter().map(|version| version.message.as_str()).collect::<Vec<_>>(), ["Start history"]);
        // a folder inside it uses that repository, and nothing is added
        let inner = dir.join("inner");
        std::fs::create_dir_all(&inner).unwrap();
        assert_eq!(std::fs::canonicalize(Gix.open_or_init(&inner).unwrap()).unwrap(), std::fs::canonicalize(&dir).unwrap());
        assert!(!inner.join(".git").exists() && !inner.join(".gitattributes").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_commit_holds_only_the_documents_path_and_updates_the_index() {
        let (dir, document) = project("commit");
        write(&dir.join("notes.txt"), "not ours\n");
        let id = Gix.commit(&document, "Save: report.gladdoc").unwrap().unwrap();
        assert_eq!(tree_paths(&dir, &id), [".gitattributes", "report.gladdoc/mimetype", "report.gladdoc/text/document.gdt"]);
        let repo = gix::open(&dir).unwrap();
        let index = repo.open_index().unwrap();
        let paths: Vec<String> = index.entries().iter().map(|entry| entry.path(&index).to_string()).collect();
        assert_eq!(paths, [".gitattributes", "report.gladdoc/mimetype", "report.gladdoc/text/document.gdt"]);
        assert!(index.tree().is_none(), "no stale cached trees");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_unchanged_document_makes_no_commit() {
        let (dir, document) = project("unchanged");
        assert!(Gix.commit(&document, "Save").unwrap().is_some());
        assert_eq!(Gix.changes(&document).unwrap(), Vec::<String>::new());
        assert!(Gix.commit(&document, "Save").unwrap().is_none());
        write(&document.join("text/document.gdt"), "second\n");
        assert_eq!(Gix.changes(&document).unwrap(), ["text/document.gdt"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_log_lists_the_versions_that_changed_the_document_newest_first() {
        let (dir, document) = project("log");
        Gix.commit(&document, "Save: one").unwrap();
        write(&dir.join("other.svg"), "<svg/>");
        Gix.commit(&dir.join("other.svg"), "Save: other.svg").unwrap();
        write(&document.join("text/document.gdt"), "second\n");
        Gix.commit(&document, "Note\n\nSave: two").unwrap();
        let log = Gix.log(&document, 10).unwrap();
        assert_eq!(log.iter().map(|version| version.message.as_str()).collect::<Vec<_>>(), ["Note", "Save: one"]);
        assert!(log[0].time >= log[1].time && log[0].time > 0);
        assert_eq!(Gix.log(&document, 1).unwrap().len(), 1);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn reading_a_version_gives_the_folders_files_at_that_version() {
        let (dir, document) = project("read");
        let first = Gix.commit(&document, "one").unwrap().unwrap();
        write(&document.join("text/document.gdt"), "second\n");
        Gix.commit(&document, "two").unwrap();
        let files = Gix.read(&document, &first, None).unwrap();
        assert_eq!(
            files,
            vec![
                ("mimetype".to_string(), b"application/vnd.gladoffice.document+zip".to_vec()),
                ("text/document.gdt".to_string(), b"first\n".to_vec()),
            ]
        );
        // only the entries asked for, the last version by HEAD, and the one before by ^
        let wanted = ["text/document.gdt".to_string()];
        assert_eq!(Gix.read(&document, "HEAD", Some(&wanted)).unwrap(), vec![(wanted[0].clone(), b"second\n".to_vec())]);
        assert_eq!(Gix.read(&document, "HEAD^", Some(&wanted)).unwrap()[0].1, b"first\n".to_vec());
        // a single file is one entry named ""
        let svg = dir.join("a.svg");
        write(&svg, "<svg/>");
        let id = Gix.commit(&svg, "svg").unwrap().unwrap();
        assert_eq!(Gix.read(&svg, &id, None).unwrap(), vec![(String::new(), b"<svg/>".to_vec())]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn compare_lists_the_entries_a_version_added_changed_and_removed() {
        let (dir, document) = project("compare");
        write(&document.join("media/a.png"), "png");
        Gix.commit(&document, "one").unwrap();
        write(&document.join("text/document.gdt"), "second\n");
        write(&document.join("comments/c1.gdt"), "comment\n");
        std::fs::remove_file(document.join("media/a.png")).unwrap();
        let id = Gix.commit(&document, "two").unwrap().unwrap();
        assert_eq!(
            Gix.compare(&document, &id).unwrap(),
            Comparison {
                added: vec!["comments/c1.gdt".into()],
                changed: vec!["text/document.gdt".into()],
                removed: vec!["media/a.png".into()],
            }
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn notes_are_git_notes_set_changed_and_removed() {
        let (dir, document) = project("notes");
        let id = Gix.commit(&document, "one").unwrap().unwrap();
        Gix.set_note(&document, &id, "Sent to Anna").unwrap();
        assert_eq!(Gix.log(&document, 10).unwrap()[0].note.as_deref(), Some("Sent to Anna"));
        Gix.set_note(&document, &id, "Final").unwrap();
        assert_eq!(Gix.log(&document, 10).unwrap()[0].note.as_deref(), Some("Final"));
        let repo = gix::open(&dir).unwrap();
        assert!(repo.try_find_reference(NOTES).unwrap().is_some(), "kept as git notes");
        Gix.set_note(&document, &id, "").unwrap();
        assert_eq!(Gix.log(&document, 10).unwrap()[0].note, None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_document_that_turns_from_file_to_folder_is_committed_as_a_folder() {
        let dir = temp("form");
        Gix.open_or_init(&dir).unwrap();
        let document = dir.join("deck.glad");
        write(&document, "zip bytes");
        Gix.commit(&document, "file").unwrap().unwrap();
        std::fs::remove_file(&document).unwrap();
        write(&document.join("document.json"), "{}\n");
        let id = Gix.commit(&document, "folder").unwrap().unwrap();
        assert_eq!(Gix.read(&document, &id, None).unwrap(), vec![("document.json".to_string(), b"{}\n".to_vec())]);
        assert_eq!(Gix.log(&document, 10).unwrap().len(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tracked_dot_files_in_a_package_are_kept_by_its_saves() {
        let (dir, document) = project("dots");
        write(&document.join(".gitattributes"), "* -text\n");
        // committed by the user, outside the app
        let repo = gix::open(&dir).unwrap();
        let blob = repo.write_blob(b"* -text\n").unwrap().detach();
        let mut editor = repo.edit_tree(repo.head_tree_id().unwrap().detach()).unwrap();
        editor.upsert("report.gladdoc/.gitattributes", EntryKind::Blob, blob).unwrap();
        let tree = editor.write().unwrap().detach();
        commit_tree(&repo, "HEAD", "by hand", tree, head(&repo)).unwrap();
        write(&document.join("text/document.gdt"), "second\n");
        let id = Gix.commit(&document, "Save").unwrap().unwrap();
        assert!(tree_paths(&dir, &id).contains(&"report.gladdoc/.gitattributes".to_string()));
        assert_eq!(Gix.changes(&document).unwrap(), Vec::<String>::new());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn files_are_committed_in_gits_form_and_mode() {
        let dir = temp("clean");
        gix::init(&dir).unwrap();
        // an existing repository that turns CRLF into LF on commit
        let config = dir.join(".git/config");
        let mut text = std::fs::read_to_string(&config).unwrap();
        text.push_str("[core]\n\tautocrlf = true\n");
        std::fs::write(&config, text).unwrap();
        let notes = dir.join("notes.md");
        write(&notes, "one\r\ntwo\r\n");
        let id = Gix.commit(&notes, "Save").unwrap().unwrap();
        assert_eq!(Gix.read(&notes, &id, None).unwrap()[0].1, b"one\ntwo\n".to_vec());
        assert_eq!(Gix.changes(&notes).unwrap(), Vec::<String>::new(), "clean right after the save");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let script = dir.join("run.sh");
            write(&script, "echo\n");
            std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
            let id = Gix.commit(&script, "Save").unwrap().unwrap();
            let repo = gix::open(&dir).unwrap();
            let tree = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap().tree().unwrap();
            assert_eq!(tree.lookup_entry_by_path("run.sh").unwrap().unwrap().mode().kind(), EntryKind::BlobExecutable);
        }
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn an_index_that_cannot_be_read_is_never_replaced() {
        let (dir, document) = project("index");
        let index = dir.join(".git/index");
        std::fs::write(&index, b"not an index").unwrap();
        write(&document.join("text/document.gdt"), "second\n");
        let head_before = head(&gix::open(&dir).unwrap());
        assert!(Gix.commit(&document, "Save").is_err());
        assert_eq!(std::fs::read(&index).unwrap(), b"not an index");
        assert_eq!(head(&gix::open(&dir).unwrap()), head_before, "no commit either");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_document_is_never_its_own_history_folder() {
        let dir = temp("own");
        let document = dir.join("report.gladdoc");
        write(&document.join("mimetype"), "x");
        // a repository inside the package is not the document's history
        gix::init(&document).unwrap();
        assert!(Gix.commit(&document, "Save").is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
