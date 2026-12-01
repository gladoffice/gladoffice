// SPDX-License-Identifier: Apache-2.0
//! `GitStore` on gitoxide (docs/spec/git-folder.md, Code): pure Rust, no network.
//! A commit holds only the document's path: its tree is HEAD's with that path replaced, and
//! git's index takes the same entries for it, so other changes in the repository stay as
//! they are.
use std::collections::BTreeMap;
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

/// The repository that holds `document`, and the document's `/` path in it.
fn open(document: &Path) -> Result<(gix::Repository, String), String> {
    let start = if document.is_dir() { document } else { document.parent().unwrap_or(document) };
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

/// The document's files on disk by repository path, dot-files and dot-folders skipped as the
/// package code skips them; a single file is its own path.
fn working(repo: &gix::Repository, document: &Path, rel: &str) -> Result<BTreeMap<String, Vec<u8>>, String> {
    let mut files = BTreeMap::new();
    if document.is_dir() {
        fn walk(dir: &Path, prefix: &str, files: &mut BTreeMap<String, Vec<u8>>) -> Result<(), String> {
            for entry in std::fs::read_dir(dir).map_err(err)? {
                let entry = entry.map_err(err)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    continue;
                }
                let kind = entry.file_type().map_err(err)?;
                let path = format!("{prefix}/{name}");
                if kind.is_dir() {
                    walk(&entry.path(), &path, files)?;
                } else if kind.is_file() {
                    files.insert(path, std::fs::read(entry.path()).map_err(err)?);
                }
            }
            Ok(())
        }
        walk(document, rel, &mut files)?;
    } else if document.is_file() {
        files.insert(rel.to_owned(), std::fs::read(document).map_err(err)?);
    }
    let _ = repo;
    Ok(files)
}

fn blob_hash(repo: &gix::Repository, bytes: &[u8]) -> Result<ObjectId, String> {
    gix::objs::compute_hash(repo.object_hash(), gix::objs::Kind::Blob, bytes).map_err(err)
}

/// Every blob below `tree` by its path after `prefix`.
fn flatten(repo: &gix::Repository, tree: ObjectId, prefix: &str, out: &mut BTreeMap<String, ObjectId>) -> Result<(), String> {
    let tree = repo.find_tree(tree).map_err(err)?;
    for entry in tree.decode().map_err(err)?.entries {
        let path = format!("{prefix}/{}", entry.filename.to_str_lossy());
        if entry.mode.is_tree() {
            flatten(repo, entry.oid.to_owned(), &path, out)?;
        } else if entry.mode.is_blob() {
            out.insert(path, entry.oid.to_owned());
        }
    }
    Ok(())
}

/// The document's blobs at a commit (none when the commit does not have its path).
fn at_commit(repo: &gix::Repository, commit: Option<ObjectId>, rel: &str) -> Result<BTreeMap<String, ObjectId>, String> {
    let mut out = BTreeMap::new();
    let Some(commit) = commit else { return Ok(out) };
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    let Some(entry) = tree.lookup_entry_by_path(rel).map_err(err)? else { return Ok(out) };
    if entry.mode().is_tree() {
        flatten(repo, entry.object_id(), rel, &mut out)?;
    } else if entry.mode().is_blob() {
        out.insert(rel.to_owned(), entry.object_id());
    }
    Ok(out)
}

/// The id of the document's path at a commit, a tree or a blob, for the log.
fn path_id(repo: &gix::Repository, commit: ObjectId, rel: &str) -> Result<Option<ObjectId>, String> {
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    Ok(tree.lookup_entry_by_path(rel).map_err(err)?.map(|entry| entry.object_id()))
}

fn head(repo: &gix::Repository) -> Option<ObjectId> {
    repo.head_id().ok().map(|id| id.detach())
}

/// A name below the document: `""` for the document itself.
fn below(rel: &str, path: &str) -> String {
    path.strip_prefix(rel).map(|rest| rest.trim_start_matches('/').to_owned()).unwrap_or_default()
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

/// Git's index takes the document's entries as committed; other entries stay as they are.
fn update_index(repo: &gix::Repository, rel: &str, files: &BTreeMap<String, ObjectId>) -> Result<(), String> {
    let mut index = match repo.open_index() {
        Ok(index) => index,
        Err(_) => gix::index::File::from_state(gix::index::State::new(repo.object_hash()), repo.index_path()),
    };
    let folder = format!("{rel}/");
    index.remove_entries(|_, path, _| path == rel.as_bytes() || path.starts_with(folder.as_bytes()));
    for (path, id) in files {
        index.dangerously_push_entry(
            Default::default(),
            *id,
            gix::index::entry::Flags::empty(),
            gix::index::entry::Mode::FILE,
            path.as_bytes().as_bstr(),
        );
    }
    index.sort_entries();
    index.write(Default::default()).map_err(err)
}

fn commit_path(repo: &gix::Repository, document: &Path, rel: &str, message: &str) -> Result<Option<String>, String> {
    let files = working(repo, document, rel)?;
    let parent = head(repo);
    let before = at_commit(repo, parent, rel)?;
    let mut after = BTreeMap::new();
    for (path, bytes) in &files {
        let id = blob_hash(repo, bytes)?;
        if before.get(path) != Some(&id) {
            repo.write_blob(bytes).map_err(err)?;
        }
        after.insert(path.clone(), id);
    }
    if after == before {
        return Ok(None);
    }
    let base = match parent {
        Some(parent) => repo.find_commit(parent).map_err(err)?.tree_id().map_err(err)?.detach(),
        None => repo.empty_tree().id,
    };
    let mut editor = repo.edit_tree(base).map_err(err)?;
    editor.remove(rel).map_err(err)?;
    for (path, id) in &after {
        editor.upsert(path.as_str(), EntryKind::Blob, *id).map_err(err)?;
    }
    let tree = editor.write().map_err(err)?.detach();
    let id = commit_tree(repo, "HEAD", message, tree, parent)?;
    update_index(repo, rel, &after)?;
    Ok(Some(id.to_string()))
}

/// The notes by commit id, from `refs/notes/commits` (flat or fanned out names).
fn notes(repo: &gix::Repository) -> Result<BTreeMap<String, String>, String> {
    let mut out = BTreeMap::new();
    let Some(mut reference) = repo.try_find_reference(NOTES).map_err(err)? else { return Ok(out) };
    let commit = reference.peel_to_id().map_err(err)?.detach();
    let tree = repo.find_commit(commit).map_err(err)?.tree_id().map_err(err)?.detach();
    let mut blobs = BTreeMap::new();
    flatten(repo, tree, "", &mut blobs)?;
    for (path, id) in blobs {
        let text = repo.find_blob(id).map_err(err)?.data.to_str_lossy().trim_end().to_owned();
        out.insert(path.replace('/', ""), text);
    }
    Ok(out)
}

fn parse_id(repo: &gix::Repository, version: &str) -> Result<ObjectId, String> {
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
        let before = at_commit(&repo, head(&repo), &rel)?;
        let files = working(&repo, document, &rel)?;
        let mut changed = Vec::new();
        for (path, bytes) in &files {
            if before.get(path) != Some(&blob_hash(&repo, bytes)?) {
                changed.push(below(&rel, path));
            }
        }
        changed.extend(before.keys().filter(|path| !files.contains_key(*path)).map(|path| below(&rel, path)));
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
        let notes = notes(&repo)?;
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
                note: notes.get(&id).cloned(),
                id,
            });
            if versions.len() >= limit {
                break;
            }
        }
        Ok(versions)
    }

    fn read(&self, document: &Path, version: &str) -> Result<Files, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        at_commit(&repo, Some(id), &rel)?
            .into_iter()
            .map(|(path, blob)| Ok((below(&rel, &path), repo.find_blob(blob).map_err(err)?.data.clone())))
            .collect()
    }

    fn compare(&self, document: &Path, version: &str) -> Result<Comparison, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let parent = repo.find_commit(id).map_err(err)?.parent_ids().next().map(|id| id.detach());
        let (after, before) = (at_commit(&repo, Some(id), &rel)?, at_commit(&repo, parent, &rel)?);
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
        let repo = gix::open(&dir).unwrap();
        let tree = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap().tree().unwrap();
        assert!(tree.lookup_entry_by_path("report.gladdoc/text/document.gdt").unwrap().is_some());
        assert!(tree.lookup_entry_by_path("notes.txt").unwrap().is_none(), "another file is never committed");
        let index = repo.open_index().unwrap();
        let paths: Vec<String> = index.entries().iter().map(|entry| entry.path(&index).to_string()).collect();
        assert_eq!(paths, [".gitattributes", "report.gladdoc/mimetype", "report.gladdoc/text/document.gdt"]);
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
        let files = Gix.read(&document, &first).unwrap();
        assert_eq!(
            files,
            vec![
                ("mimetype".to_string(), b"application/vnd.gladoffice.document+zip".to_vec()),
                ("text/document.gdt".to_string(), b"first\n".to_vec()),
            ]
        );
        // a single file is one entry named ""
        let svg = dir.join("a.svg");
        write(&svg, "<svg/>");
        let id = Gix.commit(&svg, "svg").unwrap().unwrap();
        assert_eq!(Gix.read(&svg, &id).unwrap(), vec![(String::new(), b"<svg/>".to_vec())]);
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
        assert_eq!(Gix.read(&document, &id).unwrap(), vec![("document.json".to_string(), b"{}\n".to_vec())]);
        assert_eq!(Gix.log(&document, 10).unwrap().len(), 2);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
