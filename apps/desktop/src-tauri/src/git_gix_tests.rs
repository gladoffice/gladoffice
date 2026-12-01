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
    flatten(&repo, tree, "", &mut out).unwrap();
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
fn an_unchanged_document_makes_no_commit() {
    let (dir, document) = project("unchanged");
    assert!(Gix.commit(&document, "Save", None).unwrap().is_some());
    assert_eq!(Gix.changes(&document).unwrap(), Vec::<String>::new());
    assert!(Gix.commit(&document, "Save", None).unwrap().is_none());
    write(&document.join("text/document.gdt"), "second\n");
    assert_eq!(Gix.changes(&document).unwrap(), ["text/document.gdt"]);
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
    // the app converts it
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
    let id = Gix.commit(&document, "Save", None).unwrap().unwrap();
    assert!(tree_paths(&dir, &id).contains(&"report.gladdoc/.gitattributes".to_string()));
    assert_eq!(Gix.changes(&document).unwrap(), Vec::<String>::new());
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
    let id = Gix.commit(&notes, "Save", None).unwrap().unwrap();
    assert_eq!(read(&notes, &id)[0].1, b"one\r\ntwo\r\n".to_vec());
    assert_eq!(Gix.changes(&notes).unwrap(), Vec::<String>::new(), "unchanged right after the save");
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
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o644)).unwrap();
        write(&script, "echo hi\n");
        std::fs::set_permissions(&script, std::fs::Permissions::from_mode(0o644)).unwrap();
        let id = Gix.commit(&script, "Save", None).unwrap().unwrap();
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
    assert_eq!(Gix.commit(&document, "Save", None).unwrap_err(), FILTERS);
    // a quoted pattern too
    write(&dir.join(".gitattributes"), "\"my report.gladdoc/**\" working-tree-encoding=UTF-16\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    // and so does an encoding in a package's own attributes
    write(&dir.join(".gitattributes"), "");
    write(&document.join("text/.gitattributes"), "*.gdt working-tree-encoding=UTF-16\n");
    assert_eq!(Gix.usable(&document).unwrap_err(), FILTERS);
    assert!(!trace.exists(), "no program ran");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_commit_holds_the_bytes_the_save_produced() {
    // the save wrote B; another program wrote C before the commit read the disk
    let (dir, _) = project("given");
    let svg = dir.join("a.svg");
    write(&svg, "<svg>C</svg>");
    let given: Files = vec![(String::new(), b"<svg>B</svg>".to_vec())];
    let id = Gix.commit(&svg, "AI: agent (save)", Some(&given)).unwrap().unwrap();
    assert_eq!(read(&svg, &id), vec![(String::new(), b"<svg>B</svg>".to_vec())]);
    // a folder's entries likewise, dot-names left out
    let document = dir.join("deck.glad");
    write(&document.join("document.json"), "{\"on\": \"disk\"}\n");
    let given: Files = vec![("document.json".into(), b"{}\n".to_vec()), (".x".into(), b"x".to_vec())];
    let id = Gix.commit(&document, "Save", Some(&given)).unwrap().unwrap();
    assert_eq!(read(&document, &id), vec![("document.json".to_string(), b"{}\n".to_vec())]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_failed_head_update_puts_back_the_index_the_user_had() {
    let (dir, document) = project("ref");
    Gix.commit(&document, "one", None).unwrap();
    let index = std::fs::read(dir.join(".git/index")).unwrap();
    // another git process holds the branch
    let head = std::fs::read_to_string(dir.join(".git/HEAD")).unwrap();
    let branch = head.trim().strip_prefix("ref: ").unwrap();
    std::fs::write(dir.join(".git").join(format!("{branch}.lock")), "").unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    assert!(Gix.commit(&document, "two", None).is_err());
    assert_eq!(std::fs::read(dir.join(".git/index")).unwrap(), index, "the index is as it was");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_keeps_what_is_on_disk_then_writes_the_version_and_keeps_dot_files() {
    let (dir, document) = project("restore");
    let first = Gix.commit(&document, "Save: one", None).unwrap().unwrap();
    write(&document.join("text/document.gdt"), "second\n");
    write(&document.join("media/a.png"), "png");
    Gix.commit(&document, "Save: two", None).unwrap();
    // another app changed the document and nothing kept that yet; a dot-file of the user's
    write(&document.join("text/document.gdt"), "third, only on disk\n");
    write(&document.join(".notes"), "mine\n");
    write(&document.join("media/.DS_Store"), "x");
    Gix.restore(&document, &first, "Save: report.gladdoc", "Restore to then version").unwrap();
    // on disk: the version, and the dot-files where they were
    assert_eq!(std::fs::read_to_string(document.join("text/document.gdt")).unwrap(), "first\n");
    assert!(!document.join("media/a.png").exists());
    assert_eq!(std::fs::read_to_string(document.join(".notes")).unwrap(), "mine\n");
    assert_eq!(std::fs::read_to_string(document.join("media/.DS_Store")).unwrap(), "x");
    // in history: what was on disk, then the restore
    let log = Gix.log(&document, 10).unwrap();
    assert_eq!(
        log.iter().map(|version| version.message.as_str()).collect::<Vec<_>>(),
        ["Restore to then version", "Save: report.gladdoc", "Save: two", "Save: one"]
    );
    let kept = unframe(&Gix.read(&document, &log[1].id, Some(&["text/document.gdt".into()])).unwrap());
    assert_eq!(kept[0].1, b"third, only on disk\n".to_vec(), "the bytes only the disk had are a version");
    assert_eq!(Gix.changes(&document).unwrap(), Vec::<String>::new());
    // what was replaced is kept in its backup, never deleted
    let backups: Vec<PathBuf> =
        std::fs::read_dir(dir.join(".gladoffice-backup")).unwrap().map(|entry| entry.unwrap().path().join("report.gladdoc")).collect();
    assert_eq!(backups.len(), 1);
    assert_eq!(std::fs::read_to_string(backups[0].join("text/document.gdt")).unwrap(), "third, only on disk\n");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_refuses_a_folder_holding_a_link_or_an_unsafe_name() {
    let (dir, document) = project("restore-link");
    let first = Gix.commit(&document, "one", None).unwrap().unwrap();
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink("/etc/hostname", document.join("media-source")).unwrap();
        let error = Gix.restore(&document, &first, "Save", "Restore").unwrap_err();
        assert!(error.contains("media-source"), "{error}");
        assert!(std::fs::symlink_metadata(document.join("media-source")).is_ok(), "the link stays");
        std::fs::remove_file(document.join("media-source")).unwrap();
    }
    // entry names that would leave the folder on some system are never written
    for name in ["a\\b", "c:d", "..", "CON.txt", "x.", "a|b"] {
        assert!(safe_path(name).is_err(), "{name}");
    }
    assert_eq!(safe_path("text/document.gdt").unwrap(), PathBuf::from("text").join("document.gdt"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_of_a_mode_only_version_is_a_version() {
    let dir = temp("restore-mode");
    Gix.open_or_init(&dir).unwrap();
    let script = dir.join("run.sh");
    write(&script, "echo\n");
    let plain = Gix.commit(&script, "plain", None).unwrap().unwrap();
    let repo = gix::open(&dir).unwrap();
    let blob = blob_id(&repo, b"echo\n").unwrap();
    let mut editor = repo.edit_tree(repo.head_tree_id().unwrap().detach()).unwrap();
    editor.upsert("run.sh", EntryKind::BlobExecutable, blob).unwrap();
    let tree = editor.write().unwrap().detach();
    commit_tree(&repo, "HEAD", "chmod", tree, head(&repo)).unwrap();
    // the index follows HEAD, as a commit in git would leave it
    let (mut lock, mut index) = locked_index(&repo).unwrap();
    index.remove_entries(|_, path, _| path.to_str_lossy() == "run.sh");
    index.dangerously_push_entry(Default::default(), blob, gix::index::entry::Flags::empty(), gix::index::entry::Mode::FILE_EXECUTABLE, "run.sh".as_bytes().as_bstr());
    index.sort_entries();
    index.write_to(&mut lock, Default::default()).unwrap();
    lock.commit().unwrap();
    assert_eq!(Gix.restore(&script, &plain, "Save", "Restore").unwrap(), None);
    assert_eq!(messages(&script), ["Restore", "chmod", "plain"]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn restore_of_a_single_file_and_of_a_file_that_became_a_folder() {
    let dir = temp("restore-file");
    Gix.open_or_init(&dir).unwrap();
    let document = dir.join("deck.glad");
    write(&document, "zip one");
    let zip = Gix.commit(&document, "file", None).unwrap().unwrap();
    std::fs::remove_file(&document).unwrap();
    write(&document.join("document.json"), "{}\n");
    write(&document.join(".gitattributes"), "* -text\n");
    Gix.commit(&document, "folder", None).unwrap();
    // back to the ZIP file: never while the folder holds a dot-file of the user's
    let error = Gix.restore(&document, &zip, "Save: deck.glad", "Restore").unwrap_err();
    assert!(error.contains("dot"), "{error}");
    assert!(document.join(".gitattributes").is_file() && document.join("document.json").is_file());
    std::fs::remove_file(document.join(".gitattributes")).unwrap();
    Gix.restore(&document, &zip, "Save: deck.glad", "Restore").unwrap();
    assert_eq!(std::fs::read(&document).unwrap(), b"zip one");
    let svg = dir.join("a.svg");
    write(&svg, "<svg>1</svg>");
    let one = Gix.commit(&svg, "one", None).unwrap().unwrap();
    write(&svg, "<svg>2</svg>");
    Gix.commit(&svg, "two", None).unwrap();
    Gix.restore(&svg, &one, "Save: a.svg", "Restore").unwrap();
    assert_eq!(std::fs::read(&svg).unwrap(), b"<svg>1</svg>");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_path_taken_while_the_document_is_aside_is_never_written_over() {
    let dir = temp("taken");
    let document = dir.join("a.svg");
    let aside = crate::package_folders::backup_path(&document).unwrap();
    write(&aside, "A");
    // another writer put B where the document was
    write(&document, "B");
    let error = put_back(&aside, &document).unwrap_err();
    assert_eq!(std::fs::read(&document).unwrap(), b"B");
    assert!(error.contains(&aside.display().to_string()), "{error}");
    assert_eq!(std::fs::read(&aside).unwrap(), b"A");
    // a folder likewise
    let staged = dir.join(".a.svg.gladoffice-restore-1");
    std::fs::create_dir_all(&staged).unwrap();
    assert!(crate::package_folders::take_place(&staged, &document).is_err());
    assert_eq!(std::fs::read(&document).unwrap(), b"B");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_digest_is_gits_blob_id() {
    // `printf hello | git hash-object --stdin`, and the lines "a\t<id of A>\nb\t<id of B>\n"
    let dir = temp("digest");
    gix::init(&dir).unwrap();
    let repo = gix::open(&dir).unwrap();
    let file = dir.join("hello");
    write(&file, "hello");
    assert_eq!(file_digest(&file).unwrap(), "b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0");
    let blobs: BTreeMap<String, Blob> = [("doc/b", "B"), ("doc/a", "A")]
        .into_iter()
        .map(|(path, text)| (path.to_string(), (blob_id(&repo, text.as_bytes()).unwrap(), EntryKind::Blob)))
        .collect();
    assert_eq!(digest(&repo, "doc", &blobs).unwrap(), "f36623b644ecfe6ffaedeb208006666e844de857");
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
