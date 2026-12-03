// SPDX-License-Identifier: Apache-2.0
//! The git layer on real repositories in temporary folders, with real files written to disk
//! (docs/spec/git-folder.md, Acceptance).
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

/// The document's files as a save hands them over: what is on disk, for these tests.
fn saved(document: &Path) -> Files {
    if document.is_file() {
        return vec![(String::new(), std::fs::read(document).unwrap())];
    }
    let mut files = Files::new();
    let mut stack = vec![PathBuf::new()];
    while let Some(sub) = stack.pop() {
        for entry in std::fs::read_dir(document.join(&sub)).unwrap() {
            let entry = entry.unwrap();
            let name = sub.join(entry.file_name());
            if entry.file_type().unwrap().is_dir() {
                stack.push(name);
            } else {
                let name = name.components().map(|part| part.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
                files.push((name, std::fs::read(entry.path()).unwrap()));
            }
        }
    }
    files
}

fn unframe(mut bytes: &[u8]) -> Vec<(String, Vec<u8>)> {
    let mut files = Vec::new();
    let take = |length: usize, bytes: &mut &[u8]| {
        let (head, rest) = bytes.split_at(length);
        *bytes = rest;
        head.to_vec()
    };
    while !bytes.is_empty() {
        let size = u32::from_le_bytes(take(4, &mut bytes).try_into().unwrap()) as usize;
        let name = String::from_utf8(take(size, &mut bytes)).unwrap();
        let size = u32::from_le_bytes(take(4, &mut bytes).try_into().unwrap()) as usize;
        files.push((name, take(size, &mut bytes)));
    }
    files
}

fn read(document: &Path, version: &str) -> Vec<(String, Vec<u8>)> {
    unframe(&Gix.read(document, version, None).unwrap())
}

fn tree_paths(dir: &Path, id: &str) -> Vec<String> {
    let repo = gix::open(dir).unwrap();
    let tree = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap().tree_id().unwrap().detach();
    let mut out = BTreeMap::new();
    flatten(&repo, tree, "", false, &mut out).unwrap();
    out.into_keys().collect()
}

fn index_paths(dir: &Path) -> Vec<String> {
    let repo = gix::open(dir).unwrap();
    let index = repo.open_index().unwrap();
    index.entries().iter().map(|entry| entry.path(&index).to_string()).collect()
}

fn messages(document: &Path) -> Vec<String> {
    Gix.log(document, 50).unwrap().into_iter().map(|version| version.message).collect()
}

#[test]
fn turning_on_makes_a_repository_with_gitattributes_or_uses_the_one_around_it() {
    let (dir, _) = project("init");
    assert_eq!(std::fs::read_to_string(dir.join(".gitattributes")).unwrap(), GITATTRIBUTES);
    assert_eq!(messages(&dir.join(".gitattributes")), ["Start history"]);
    // a folder inside it uses that repository, and nothing is added
    let inner = dir.join("inner");
    std::fs::create_dir_all(&inner).unwrap();
    assert_eq!(std::fs::canonicalize(Gix.open_or_init(&inner).unwrap()).unwrap(), std::fs::canonicalize(&dir).unwrap());
    assert!(!inner.join(".git").exists() && !inner.join(".gitattributes").exists());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_history_folder_made_before_a_format_gets_its_gitattributes_lines_at_the_next_save() {
    let (dir, document) = project("attributes");
    // the .gitattributes an earlier version wrote: no .gladaudio lines, a line of the user's
    let old: String = GITATTRIBUTES.lines().filter(|line| !line.contains("gladaudio")).map(|line| format!("{line}\n")).collect();
    write(&dir.join(".gitattributes"), &format!("{old}*.psd binary\n"));
    Gix.commit(&dir.join(".gitattributes"), "Old settings", None).unwrap();
    Gix.commit(&document, "Save: report.gladdoc", None).unwrap();
    let text = std::fs::read_to_string(dir.join(".gitattributes")).unwrap();
    for line in GITATTRIBUTES.lines() {
        assert!(text.lines().any(|have| have == line), "{line} added");
    }
    assert!(text.contains("*.psd binary\n"), "the user's line stays");
    assert_eq!(messages(&dir.join(".gitattributes"))[0], ATTRIBUTES_UPDATED);
    // a .gitattributes GladOffice did not write is never changed
    let (other, doc2) = project("attributes-own");
    write(&other.join(".gitattributes"), "*.psd binary\n");
    Gix.commit(&doc2, "Save", None).unwrap();
    assert_eq!(std::fs::read_to_string(other.join(".gitattributes")).unwrap(), "*.psd binary\n");
    std::fs::remove_dir_all(&dir).unwrap();
    std::fs::remove_dir_all(&other).unwrap();
}

#[cfg(unix)]
#[test]
fn a_gitattributes_that_links_to_a_file_outside_is_never_updated() {
    let (dir, document) = project("attributes-link");
    let outside = temp("attributes-shared");
    let old: String = GITATTRIBUTES.lines().filter(|line| !line.contains("gladaudio")).map(|line| format!("{line}\n")).collect();
    write(&outside.join("shared"), &old);
    let _ = std::fs::remove_file(dir.join(".gitattributes"));
    std::os::unix::fs::symlink(outside.join("shared"), dir.join(".gitattributes")).unwrap();
    Gix.commit(&document, "Save: report.gladdoc", None).unwrap();
    assert_eq!(std::fs::read_to_string(outside.join("shared")).unwrap(), old, "the shared file stays");
    std::fs::remove_dir_all(&dir).unwrap();
    std::fs::remove_dir_all(&outside).unwrap();
}

#[test]
fn with_no_git_identity_a_first_commit_is_made_as_gladoffice() {
    // a clean machine: no git configuration and no identity in the environment
    let dir = temp("identity");
    gix::init(&dir).unwrap();
    let repo = gix::open_opts(&dir, gix::open::Options::isolated()).unwrap();
    let file = dir.join("a.svg");
    write(&file, "<svg/>");
    let id = commit_path(&repo, &file, "a.svg", "Start history", None).unwrap().unwrap();
    let commit = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap();
    assert_eq!(commit.committer().unwrap().name, FALLBACK_NAME);
    assert_eq!(head(&repo).map(|id| id.to_string()), Some(id), "HEAD moved, with its reflog");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_commit_holds_only_the_documents_path_and_updates_the_index() {
    let (dir, document) = project("commit");
    write(&dir.join("notes.txt"), "not ours\n");
    let id = Gix.commit(&document, "Save: report.gladdoc", None).unwrap().unwrap();
    assert_eq!(tree_paths(&dir, &id), [".gitattributes", "report.gladdoc/mimetype", "report.gladdoc/text/document.gdt"]);
    assert_eq!(index_paths(&dir), [".gitattributes", "report.gladdoc/mimetype", "report.gladdoc/text/document.gdt"]);
    assert!(gix::open(&dir).unwrap().open_index().unwrap().tree().is_none(), "no stale cached trees");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn an_unchanged_save_makes_no_commit() {
    let (dir, document) = project("unchanged");
    assert!(Gix.commit(&document, "Save", Some(&saved(&document))).unwrap().is_some());
    assert_eq!(Gix.changes(&document, &saved(&document)).unwrap(), Vec::<String>::new());
    assert!(Gix.commit(&document, "Save", Some(&saved(&document))).unwrap().is_none());
    write(&document.join("text/document.gdt"), "second\n");
    assert_eq!(Gix.changes(&document, &saved(&document)).unwrap(), ["text/document.gdt"]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_log_lists_the_versions_that_changed_the_document_newest_first() {
    let (dir, document) = project("log");
    Gix.commit(&document, "Save: one", None).unwrap();
    write(&dir.join("other.svg"), "<svg/>");
    Gix.commit(&dir.join("other.svg"), "Save: other.svg", None).unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    Gix.commit(&document, "Note\n\nSave: two", None).unwrap();
    let log = Gix.log(&document, 10).unwrap();
    assert_eq!(log.iter().map(|version| version.message.as_str()).collect::<Vec<_>>(), ["Note", "Save: one"]);
    assert!(log[0].time >= log[1].time && log[0].time > 0);
    assert_eq!(Gix.log(&document, 1).unwrap().len(), 1);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn reading_a_version_gives_the_folders_files_at_that_version() {
    let (dir, document) = project("read");
    let first = Gix.commit(&document, "one", None).unwrap().unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    Gix.commit(&document, "two", None).unwrap();
    assert_eq!(
        read(&document, &first),
        vec![
            ("mimetype".to_string(), b"application/vnd.gladoffice.document+zip".to_vec()),
            ("text/document.gdt".to_string(), b"first\n".to_vec()),
        ]
    );
    // only the entries asked for, the last version by HEAD, and the one before by ^
    let wanted = ["text/document.gdt".to_string()];
    assert_eq!(unframe(&Gix.read(&document, "HEAD", Some(&wanted)).unwrap()), vec![(wanted[0].clone(), b"second\n".to_vec())]);
    assert_eq!(unframe(&Gix.read(&document, "HEAD^", Some(&wanted)).unwrap())[0].1, b"first\n".to_vec());
    // a single file is one entry named ""
    let svg = dir.join("a.svg");
    write(&svg, "<svg/>");
    let id = Gix.commit(&svg, "svg", None).unwrap().unwrap();
    assert_eq!(read(&svg, &id), vec![(String::new(), b"<svg/>".to_vec())]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn compare_lists_the_entries_a_version_added_changed_and_removed() {
    let (dir, document) = project("compare");
    write(&document.join("media/a.png"), "png");
    Gix.commit(&document, "one", None).unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    write(&document.join("comments/c1.gdt"), "comment\n");
    std::fs::remove_file(document.join("media/a.png")).unwrap();
    let id = Gix.commit(&document, "two", None).unwrap().unwrap();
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
    let id = Gix.commit(&document, "one", None).unwrap().unwrap();
    Gix.set_note(&document, &id, "Sent to Anna").unwrap();
    assert_eq!(Gix.log(&document, 10).unwrap()[0].note.as_deref(), Some("Sent to Anna"));
    Gix.set_note(&document, &id, "Final").unwrap();
    assert_eq!(Gix.log(&document, 10).unwrap()[0].note.as_deref(), Some("Final"));
    assert!(gix::open(&dir).unwrap().try_find_reference(NOTES).unwrap().is_some(), "kept as git notes");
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
    Gix.commit(&document, "file", None).unwrap().unwrap();
    std::fs::remove_file(&document).unwrap();
    write(&document.join("document.json"), "{}\n");
    let id = Gix.commit(&document, "folder", None).unwrap().unwrap();
    assert_eq!(read(&document, &id), vec![("document.json".to_string(), b"{}\n".to_vec())]);
    assert_eq!(Gix.log(&document, 10).unwrap().len(), 2);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_staged_file_that_becomes_a_folder_leaves_a_valid_index() {
    let dir = temp("staged");
    Gix.open_or_init(&dir).unwrap();
    // `git add deck.glad` by hand: in the index, never committed
    let document = dir.join("deck.glad");
    write(&document, "zip bytes");
    let repo = gix::open(&dir).unwrap();
    let blob = repo.write_blob(b"zip bytes").unwrap().detach();
    let (mut lock, mut index) = locked_index(&repo).unwrap();
    index.dangerously_push_entry(
        Default::default(),
        blob,
        gix::index::entry::Flags::empty(),
        gix::index::entry::Mode::FILE,
        "deck.glad".as_bytes().as_bstr(),
    );
    index.sort_entries();
    index.write_to(&mut lock, Default::default()).unwrap();
    lock.commit().unwrap();
    // the user (or another program) made it a folder
    std::fs::remove_file(&document).unwrap();
    write(&document.join("document.json"), "{}\n");
    Gix.commit(&document, "folder", None).unwrap().unwrap();
    assert_eq!(index_paths(&dir), [".gitattributes", "deck.glad/document.json"]);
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
    let id = Gix.commit(&document, "Save", Some(&saved(&document))).unwrap().unwrap();
    assert!(tree_paths(&dir, &id).contains(&"report.gladdoc/.gitattributes".to_string()));
    assert_eq!(Gix.changes(&document, &saved(&document)).unwrap(), Vec::<String>::new());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn files_are_committed_as_their_raw_bytes_and_tracked_modes_stay() {
    let dir = temp("raw");
    gix::init(&dir).unwrap();
    // a repository that would turn CRLF into LF: the app keeps the bytes as they are
    let config = dir.join(".git/config");
    let mut text = std::fs::read_to_string(&config).unwrap();
    text.push_str("[core]\n\tautocrlf = true\n");
    std::fs::write(&config, text).unwrap();
    let notes = dir.join("notes.md");
    write(&notes, "one\r\ntwo\r\n");
    let id = Gix.commit(&notes, "Save", Some(&saved(&notes))).unwrap().unwrap();
    assert_eq!(read(&notes, &id)[0].1, b"one\r\ntwo\r\n".to_vec());
    assert_eq!(Gix.changes(&notes, &saved(&notes)).unwrap(), Vec::<String>::new(), "unchanged right after the save");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let script = dir.join("run.sh");
        write(&script, "echo\n");
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o755)).unwrap();
        let id = Gix.commit(&script, "Save", None).unwrap().unwrap();
        let mode = |id: &str| {
            let repo = gix::open(&dir).unwrap();
            let tree = repo.find_commit(ObjectId::from_hex(id.as_bytes()).unwrap()).unwrap().tree().unwrap();
            tree.lookup_entry_by_path("run.sh").unwrap().unwrap().mode().kind()
        };
        assert_eq!(mode(&id), EntryKind::BlobExecutable, "a new file takes the bit from disk");
        // tracked: its mode stays, whatever the disk says (core.fileMode=false, Windows)
        write(&script, "echo hi\n");
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o644)).unwrap();
        let id = Gix.commit(&script, "Save", Some(&saved(&script))).unwrap().unwrap();
        assert_eq!(mode(&id), EntryKind::BlobExecutable);
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_mode_only_change_is_a_version_in_the_log() {
    let dir = temp("mode");
    Gix.open_or_init(&dir).unwrap();
    let script = dir.join("run.sh");
    write(&script, "echo\n");
    Gix.commit(&script, "one", None).unwrap();
    // by hand: the same bytes, made executable
    let repo = gix::open(&dir).unwrap();
    let blob = blob_id(&repo, b"echo\n").unwrap();
    let mut editor = repo.edit_tree(repo.head_tree_id().unwrap().detach()).unwrap();
    editor.upsert("run.sh", EntryKind::BlobExecutable, blob).unwrap();
    let tree = editor.write().unwrap().detach();
    commit_tree(&repo, "HEAD", "chmod", tree, head(&repo)).unwrap();
    assert_eq!(messages(&script), ["chmod", "one"]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn an_index_that_cannot_be_read_is_never_replaced() {
    let (dir, document) = project("index");
    let index = dir.join(".git/index");
    std::fs::write(&index, b"not an index").unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    let head_before = head(&gix::open(&dir).unwrap());
    assert!(Gix.commit(&document, "Save", None).is_err());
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
    assert!(Gix.commit(&document, "Save", None).is_err());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_repository_that_filters_the_documents_files_is_refused_and_runs_nothing() {
    let (dir, document) = project("filters");
    // a filter that would leave a trace if it ever ran
    let config = dir.join(".git/config");
    let mut text = std::fs::read_to_string(&config).unwrap();
    let trace = dir.join("ran");
    text.push_str(&format!("[filter \"mark\"]\n\tclean = touch {}\n\tsmudge = cat\n", trace.display()));
    std::fs::write(&config, text).unwrap();
    // with no filter mentioned, history is kept
    assert!(Gix.usable(&document).is_ok());
    Gix.commit(&document, "Save", None).unwrap();
    // any mention of a filter refuses, even for other files (no pattern is matched)
    write(&dir.join(".gitattributes"), "*.psd filter=mark\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    write(&document.join("text/document.gdt"), "second\n");
    assert_eq!(Gix.commit(&document, "Save", Some(&saved(&document))).unwrap_err(), FILTERS);
    // a quoted pattern too
    write(&dir.join(".gitattributes"), "\"my report.gladdoc/**\" working-tree-encoding=UTF-16\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    // after a line that is not UTF-8 (a Latin-1 comment), as git reads it
    std::fs::write(dir.join(".gitattributes"), b"# caf\xe9\n*.gdt working-tree-encoding=UTF-16LE\n").unwrap();
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    // and so does an encoding in a package's own attributes
    write(&dir.join(".gitattributes"), "");
    write(&document.join("text/.gitattributes"), "*.gdt working-tree-encoding=UTF-16\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    assert!(!trace.exists(), "no program ran");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_linked_worktree_reads_the_shared_info_attributes() {
    let (dir, _) = project("worktree-main");
    let head = head(&gix::open(&dir).unwrap()).unwrap();
    // a linked worktree, as `git worktree add` makes it
    let tree = temp("worktree-linked");
    let admin = dir.join(".git/worktrees/linked");
    std::fs::create_dir_all(&admin).unwrap();
    std::fs::write(admin.join("HEAD"), format!("{head}\n")).unwrap();
    std::fs::write(admin.join("commondir"), "../..\n").unwrap();
    std::fs::write(admin.join("gitdir"), format!("{}\n", tree.join(".git").display())).unwrap();
    std::fs::write(tree.join(".git"), format!("gitdir: {}\n", admin.display())).unwrap();
    let document = tree.join("notes.txt");
    write(&document, "text\n");
    assert!(Gix.usable(&document).is_ok());
    // the rule is in the shared folder, not the worktree's own
    write(&dir.join(".git/info/attributes"), "*.txt working-tree-encoding=UTF-16LE\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    std::fs::remove_dir_all(&dir).unwrap();
    std::fs::remove_dir_all(&tree).unwrap();
}

#[cfg(unix)]
#[test]
fn a_document_reached_through_a_link_is_refused_and_its_target_kept() {
    let (dir, _) = project("link");
    let drawing = dir.join("drawing.svg");
    write(&drawing, "<svg/>");
    Gix.commit(&drawing, "Save: drawing.svg", None).unwrap().unwrap();
    let alias = dir.join("alias.svg");
    std::os::unix::fs::symlink(&drawing, &alias).unwrap();
    assert!(Gix.usable(&alias).unwrap_err().contains("link"));
    assert!(Gix.commit(&alias, "Save", None).is_err());
    assert!(index_paths(&dir).contains(&"drawing.svg".to_string()), "the target stays tracked");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_long_note_is_listed_short_and_a_huge_one_is_not_loaded() {
    let (dir, document) = project("long-note");
    let id = Gix.commit(&document, "one", None).unwrap().unwrap();
    Gix.set_note(&document, &id, &"a".repeat(MAX_NOTE_CHARS + 10)).unwrap();
    let listed = &Gix.log(&document, 1).unwrap()[0];
    let note = listed.note.clone().unwrap();
    assert_eq!(note.chars().count(), MAX_NOTE_CHARS + 1);
    assert!(note.ends_with('…'));
    // marked cut: the dialog never edits it from this text
    assert!(listed.note_cut);
    Gix.set_note(&document, &id, &"b".repeat(MAX_NOTE_BYTES as usize + 1)).unwrap();
    let listed = &Gix.log(&document, 1).unwrap()[0];
    assert_eq!((listed.note.as_deref(), listed.note_cut), (Some("…"), true));
    Gix.set_note(&document, &id, "short").unwrap();
    assert!(!Gix.log(&document, 1).unwrap()[0].note_cut);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_commit_holds_the_bytes_the_save_produced() {
    // the save wrote B; another program wrote C before the commit
    let (dir, _) = project("given");
    let svg = dir.join("a.svg");
    write(&svg, "<svg>C</svg>");
    let given: Files = vec![(String::new(), b"<svg>B</svg>".to_vec())];
    assert_eq!(Gix.changes(&svg, &given).unwrap(), [""]);
    let id = Gix.commit(&svg, "AI: agent (save)", Some(&given)).unwrap().unwrap();
    assert_eq!(read(&svg, &id), vec![(String::new(), b"<svg>B</svg>".to_vec())]);
    // the no-op decision is the save's bytes against HEAD, whatever the disk holds now
    assert!(Gix.commit(&svg, "again", Some(&given)).unwrap().is_none());
    // a folder's entries likewise, dot-names left out
    let document = dir.join("deck.glad");
    write(&document.join("document.json"), "{\"on\": \"disk\"}\n");
    let given: Files = vec![("document.json".into(), b"{}\r\n".to_vec()), (".x".into(), b"x".to_vec())];
    let id = Gix.commit(&document, "Save", Some(&given)).unwrap().unwrap();
    assert_eq!(read(&document, &id), vec![("document.json".to_string(), b"{}\r\n".to_vec())]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_failed_head_update_leaves_the_index_untouched_and_unlocked() {
    let (dir, document) = project("ref");
    Gix.commit(&document, "one", None).unwrap();
    let index = std::fs::read(dir.join(".git/index")).unwrap();
    // another git process holds the branch
    let head = std::fs::read_to_string(dir.join(".git/HEAD")).unwrap();
    let branch = head.trim().strip_prefix("ref: ").unwrap();
    std::fs::write(dir.join(".git").join(format!("{branch}.lock")), "").unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    assert!(Gix.commit(&document, "two", None).is_err());
    // the index was never published: no rollback, and no lock left behind
    assert_eq!(std::fs::read(dir.join(".git/index")).unwrap(), index, "the index is as it was");
    assert!(!dir.join(".git/index.lock").exists());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_document_past_the_folder_limits_is_refused_while_it_is_walked() {
    let (dir, document) = project("deep");
    let mut deep = document.join("a");
    for _ in 0..MAX_DEPTH + 1 {
        deep = deep.join("a");
    }
    std::fs::create_dir_all(&deep).unwrap();
    assert!(Gix.commit(&document, "Save", None).unwrap_err().contains("too large"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn saves_one_after_another_each_commit_their_own_bytes() {
    // two saves of one document, each committed after its write, in order
    let dir = temp("order");
    Gix.open_or_init(&dir).unwrap();
    let svg = dir.join("a.svg");
    for text in ["<svg>A</svg>", "<svg>B</svg>", "<svg>C</svg>"] {
        write(&svg, text);
        let given: Files = vec![(String::new(), text.as_bytes().to_vec())];
        Gix.commit(&svg, &format!("Save: {text}"), Some(&given)).unwrap().unwrap();
    }
    let log = Gix.log(&svg, 10).unwrap();
    let expected = ["<svg>C</svg>", "<svg>B</svg>", "<svg>A</svg>"];
    assert_eq!(log.len(), expected.len(), "every save is a version");
    for (version, text) in log.iter().zip(expected) {
        assert_eq!(version.message, format!("Save: {text}"));
        assert_eq!(read(&svg, &version.id), vec![(String::new(), text.as_bytes().to_vec())]);
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[cfg(unix)]
#[test]
fn turning_on_never_writes_through_a_dangling_gitattributes_link() {
    let dir = temp("attributes-dangling");
    let outside = temp("attributes-dangling-target");
    let target = outside.join("missing");
    std::os::unix::fs::symlink(&target, dir.join(".gitattributes")).unwrap();
    Gix.open_or_init(&dir).unwrap();
    assert!(std::fs::symlink_metadata(&target).is_err(), "the link's target is never made");
    assert!(std::fs::symlink_metadata(dir.join(".gitattributes")).unwrap().file_type().is_symlink());
    std::fs::remove_dir_all(&dir).unwrap();
    std::fs::remove_dir_all(&outside).unwrap();
}

#[test]
fn an_audio_folder_commit_stages_only_the_files_gladoffice_owns() {
    let dir = temp("audio-owned");
    Gix.open_or_init(&dir).unwrap();
    let document = dir.join("song.gladaudio");
    let media = "media/0123456789abcdef.wav";
    // the user tracked a note of their own inside the folder
    write(&document.join("notes.txt"), "the user's own\n");
    let repo = gix::open(&dir).unwrap();
    commit_path(&repo, &document.join("notes.txt"), "song.gladaudio/notes.txt", "Add notes", None).unwrap().unwrap();
    let first: Files = vec![
        ("mimetype".into(), b"application/vnd.gladoffice.audio+zip".to_vec()),
        ("project.json".into(), b"{\"a\": 1}\n".to_vec()),
        (media.into(), b"RIFF".to_vec()),
    ];
    for (name, bytes) in &first {
        std::fs::create_dir_all(document.join(name).parent().unwrap()).unwrap();
        std::fs::write(document.join(name), bytes).unwrap();
    }
    Gix.commit(&document, "Save: song.gladaudio", Some(&first)).unwrap().unwrap();
    // the next save no longer plays the sound; the note was never one of its entries
    let second: Files = vec![first[0].clone(), ("project.json".into(), b"{\"a\": 2}\n".to_vec())];
    assert_eq!(Gix.changes(&document, &second).unwrap(), [media, "project.json"]);
    let id = Gix.commit(&document, "Save: song.gladaudio", Some(&second)).unwrap().unwrap();
    let tracked = [".gitattributes", "song.gladaudio/mimetype", "song.gladaudio/notes.txt", "song.gladaudio/project.json"];
    assert_eq!(tree_paths(&dir, &id), tracked, "the note stays, the sound goes");
    assert_eq!(index_paths(&dir), tracked);
    std::fs::remove_dir_all(&dir).unwrap();
}

/// An audio project folder, made a history folder, with its owned files on disk.
fn audio_project(name: &str) -> (PathBuf, PathBuf, Files) {
    let dir = temp(name);
    Gix.open_or_init(&dir).unwrap();
    let document = dir.join("song.gladaudio");
    let files: Files = vec![
        ("mimetype".into(), b"application/vnd.gladoffice.audio+zip".to_vec()),
        ("project.json".into(), b"{\"a\": 1}\n".to_vec()),
        ("media/0123456789abcdef.wav".into(), b"RIFF".to_vec()),
    ];
    for (name, bytes) in &files {
        std::fs::create_dir_all(document.join(name).parent().unwrap()).unwrap();
        std::fs::write(document.join(name), bytes).unwrap();
    }
    (dir, document, files)
}

#[test]
fn an_audio_folder_capture_never_reads_or_stores_the_users_untracked_files() {
    let (dir, document, files) = audio_project("audio-capture");
    let notes = b"the user's own notes\n";
    write(&document.join("notes.txt"), std::str::from_utf8(notes).unwrap());
    write(&document.join("stems/drums.txt"), "a stem of the user's\n");
    write(&document.join("media/not-ours.wav"), "a sound of the user's\n");
    // a file past the folder limit (sparse: nothing is written): history starts all the same
    std::fs::File::create(document.join("take.wav")).unwrap().set_len(MAX_BYTES + 1).unwrap();
    let repo = gix::open(&dir).unwrap();
    let users = |repo: &gix::Repository| {
        [&notes[..], b"a stem of the user's\n", b"a sound of the user's\n"]
            .iter()
            .filter(|bytes| repo.has_object(blob_id(repo, bytes).unwrap()))
            .count()
    };
    // turning history on commits the disk's files
    let id = Gix.commit(&document, "Save: song.gladaudio", None).unwrap().unwrap();
    let owned = [".gitattributes", "song.gladaudio/media/0123456789abcdef.wav", "song.gladaudio/mimetype", "song.gladaudio/project.json"];
    assert_eq!(tree_paths(&dir, &id), owned);
    assert_eq!(users(&repo), 0, "no blob of a file of the user's");
    // a save's own entries: the same, should they ever name a file of the user's
    let mut given = files.clone();
    given[1].1 = b"{\"a\": 2}\n".to_vec();
    given.push(("notes.txt".into(), notes.to_vec()));
    assert_eq!(Gix.changes(&document, &given).unwrap(), ["project.json"]);
    let id = Gix.commit(&document, "Save: song.gladaudio", Some(&given)).unwrap().unwrap();
    assert_eq!(tree_paths(&dir, &id), owned);
    assert_eq!(users(&repo), 0, "no blob of a file of the user's");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restoring_an_audio_version_takes_only_the_files_gladoffice_owns() {
    let (dir, document, files) = audio_project("audio-restore");
    Gix.commit(&document, "Save: song.gladaudio", Some(&files)).unwrap().unwrap();
    // the user tracks a note of their own in the folder: a version that holds it
    write(&document.join("notes.txt"), "the user's own\n");
    let repo = gix::open(&dir).unwrap();
    let id = commit_path(&repo, &document.join("notes.txt"), "song.gladaudio/notes.txt", "Add notes", None).unwrap().unwrap();
    assert!(tree_paths(&dir, &id).contains(&"song.gladaudio/notes.txt".to_string()));
    let mut expected = files.clone();
    expected.sort();
    assert_eq!(read(&document, &id), expected, "the version's owned files, not the note");
    let wanted = ["notes.txt".to_string()];
    assert!(Gix.read(&document, &id, Some(&wanted)).unwrap().is_empty());
    let comparison = Gix.compare(&document, &id).unwrap();
    assert!(comparison.added.is_empty() && comparison.changed.is_empty() && comparison.removed.is_empty());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn an_audio_version_restores_and_compares_past_a_large_folder_of_the_users() {
    use gix::objs::{tree::Entry, Tree};
    let (dir, document, files) = audio_project("audio-references");
    let saved = Gix.commit(&document, "Save: song.gladaudio", Some(&files)).unwrap().unwrap();
    let saved = ObjectId::from_hex(saved.as_bytes()).unwrap();
    let repo = gix::open(&dir).unwrap();
    // the user tracks a references/ folder past the entry limit: every entry one shared blob
    let blob = blob_id(&repo, b"a reference of the user's\n").unwrap();
    let file = |name: String, oid: ObjectId, mode: EntryKind| Entry { mode: mode.into(), filename: name.into(), oid };
    let references = Tree {
        entries: (0..=MAX_ENTRIES).map(|index| file(format!("r{index:06}.txt"), blob, EntryKind::Blob)).collect(),
    };
    let references = repo.write_object(&references).unwrap().detach();
    // the saved tree with the references folder added inside the project
    let with = |tree: ObjectId, name: &str, oid: ObjectId| {
        let mut tree: Tree = repo.find_tree(tree).unwrap().decode().unwrap().into();
        tree.entries.retain(|entry| entry.filename != name);
        tree.entries.push(file(name.into(), oid, EntryKind::Tree));
        tree.entries.sort();
        repo.write_object(&tree).unwrap().detach()
    };
    let root = repo.find_commit(saved).unwrap().tree_id().unwrap().detach();
    let project = repo.find_tree(root).unwrap().lookup_entry_by_path("song.gladaudio").unwrap().unwrap().object_id();
    let root = with(root, "song.gladaudio", with(project, "references", references));
    let id = commit_object(&repo, "Add references", root, Some(saved)).unwrap().to_string();
    let mut expected = files.clone();
    expected.sort();
    assert_eq!(read(&document, &id), expected, "the version's owned files, not the references");
    let comparison = Gix.compare(&document, &id).unwrap();
    assert!(comparison.added.is_empty() && comparison.changed.is_empty() && comparison.removed.is_empty());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_single_file_version_compares_and_restores_without_loading_its_blob() {
    let dir = temp("single-file-blob");
    Gix.open_or_init(&dir).unwrap();
    let song = dir.join("song.wav");
    write(&song, "RIFF one");
    let first = Gix.commit(&song, "one", None).unwrap().unwrap();
    write(&song, "RIFF two");
    let second = Gix.commit(&song, "two", None).unwrap().unwrap();
    let repo = gix::open(&dir).unwrap();
    // both blobs gone from the object store: any load of them would fail
    for bytes in [&b"RIFF one"[..], b"RIFF two"] {
        let hex = blob_id(&repo, bytes).unwrap().to_string();
        std::fs::remove_file(dir.join(".git/objects").join(&hex[..2]).join(&hex[2..])).unwrap();
    }
    assert_eq!(Gix.compare(&song, &second).unwrap(), Comparison { changed: vec![String::new()], ..Comparison::default() });
    // restore picks its entries by id and mode alone, before its limit check reads a header
    for version in [&first, &second] {
        let id = ObjectId::from_hex(version.as_bytes()).unwrap();
        assert_eq!(owned_at(&repo, Some(id), "song.wav").unwrap().into_keys().collect::<Vec<_>>(), ["song.wav"]);
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_file_where_a_folder_of_the_path_was_is_never_loaded_to_resolve_the_path() {
    let dir = temp("path-through-file");
    Gix.open_or_init(&dir).unwrap();
    let takes = dir.join("takes");
    write(&takes, "a large file of the user's");
    let repo = gix::open(&dir).unwrap();
    commit_path(&repo, &takes, "takes", "Add takes", None).unwrap().unwrap();
    // the file becomes a folder holding the song
    std::fs::remove_file(&takes).unwrap();
    std::fs::create_dir(&takes).unwrap();
    let song = takes.join("song.wav");
    write(&song, "RIFF one");
    let version = Gix.commit(&song, "one", None).unwrap().unwrap();
    // the file's blob gone from the object store: a load of it while resolving would fail
    let hex = blob_id(&repo, b"a large file of the user's").unwrap().to_string();
    std::fs::remove_file(dir.join(".git/objects").join(&hex[..2]).join(&hex[2..])).unwrap();
    assert_eq!(Gix.compare(&song, &version).unwrap(), Comparison { added: vec![String::new()], ..Comparison::default() });
    let id = ObjectId::from_hex(version.as_bytes()).unwrap();
    let parent = repo.find_commit(id).unwrap().parent_ids().next().unwrap().detach();
    assert!(owned_at(&repo, Some(parent), "takes/song.wav").unwrap().is_empty());
    assert!(path_id(&repo, parent, "takes/song.wav").unwrap().is_none());
    std::fs::remove_dir_all(&dir).unwrap();
}
