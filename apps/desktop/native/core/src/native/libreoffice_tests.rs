// SPDX-License-Identifier: Apache-2.0
// The conversions run the LibreOffice installed on the machine and are skipped without one.
use super::*;

fn fixture(path: &str) -> Vec<u8> {
    std::fs::read(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../../..")
            .join(path),
    )
    .unwrap()
}

fn meta(from: &str, to: &str, filter: Option<&str>) -> Meta {
    Meta {
        from: from.into(),
        to: to.into(),
        filter: filter.map(str::to_string),
    }
}

/// A pool in a folder of its own, so test runs never share profiles with the app.
fn test_pool(name: &str) -> (Pool, PathBuf) {
    let base =
        std::env::temp_dir().join(format!("gladoffice-lo-test-{}-{name}", std::process::id()));
    let _ = std::fs::remove_dir_all(&base);
    (Pool::new(base.clone()), base)
}

fn soffice() -> Option<PathBuf> {
    let found = installed().map(|found| found.path.clone());
    if found.is_none() {
        eprintln!("no LibreOffice installed: skipped");
    }
    found
}

/// The zip's names are stored uncompressed, so a part's path shows in the bytes.
fn is_ooxml_with(bytes: &[u8], part: &str) -> bool {
    bytes.starts_with(b"PK\x03\x04")
        && bytes
            .windows(part.len())
            .any(|window| window == part.as_bytes())
}

#[test]
fn reads_the_version_soffice_prints() {
    assert_eq!(
        parse_version("LibreOffice 26.2.5.2 620(Build:2)\n").as_deref(),
        Some("26.2.5.2")
    );
    assert_eq!(
        parse_version("LibreOffice 7.6.4.1 60(Build:1)").as_deref(),
        Some("7.6.4.1")
    );
    assert_eq!(
        parse_version("Warning: x\nLibreOffice 24.8.0.3 abc").as_deref(),
        Some("24.8.0.3")
    );
    assert_eq!(parse_version("LibreOfficeDev"), None);
    assert_eq!(parse_version(""), None);
}

#[test]
fn only_the_converters_formats_and_plain_filter_names_reach_soffice() {
    assert_eq!(
        target(&meta("doc", "docx", Some("MS Word 2007 XML"))).unwrap(),
        "docx:MS Word 2007 XML"
    );
    assert_eq!(target(&meta("xls", "xlsx", None)).unwrap(), "xlsx");
    assert!(target(&meta("exe", "docx", None)).is_err());
    assert!(target(&meta("doc", "pdf", None)).is_err());
    assert!(target(&meta("key", "key", None)).is_err());
    // a second colon would add filter options
    assert!(target(&meta("doc", "docx", Some("MS Word 2007 XML:x"))).is_err());
    assert!(target(&meta("doc", "docx", Some("a\"b"))).is_err());
}

#[test]
fn a_profile_path_becomes_a_file_url() {
    assert_eq!(file_url(Path::new("/tmp/a b/p")), "file:///tmp/a%20b/p");
    assert_eq!(file_url(Path::new(r"C:\Users\x\p")), "file:///C:/Users/x/p");
}

#[test]
fn an_installed_libreoffice_is_used_only_where_that_is_proven() {
    assert!(used_on("linux") && used_on("windows"));
    assert!(!used_on("macos"));
    // the oldest one tried on Windows; the parts count as numbers
    for version in ["26.2.5.2", "26.2.10.1", "26.8.4.1", "27.2"] {
        assert!(proven("windows", version), "{version}");
    }
    for version in ["26.2.5.1", "26.2", "25.8.9.9", "7.6.4.1", "26.x.9.9"] {
        assert!(!proven("windows", version), "{version}");
        assert!(proven("linux", version), "{version}");
    }
    if !used_on(std::env::consts::OS) {
        assert!(installed().is_none() && caps().is_null());
    }
}

#[test]
fn caps_answers_the_installed_libreoffice_or_null() {
    let caps = caps();
    match installed() {
        Some(found) => {
            assert_eq!(caps["path"], found.path.to_string_lossy().as_ref());
            assert!(caps["version"]
                .as_str()
                .unwrap()
                .chars()
                .next()
                .unwrap()
                .is_ascii_digit());
        }
        None => assert!(caps.is_null()),
    }
}

#[test]
fn converts_legacy_and_open_formats_to_ooxml() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("formats");
    let cases = [
        (
            "packages/file-parse/tests/fixtures/legacy-sample.doc",
            "doc",
            "docx",
            "MS Word 2007 XML",
            "word/document.xml",
        ),
        (
            "e2e/fixtures/conversion-matrix/matrix.xls",
            "xls",
            "xlsx",
            "Calc MS Excel 2007 XML",
            "xl/workbook.xml",
        ),
        (
            "packages/file-parse/tests/fixtures/legacy-sample.ppt",
            "ppt",
            "pptx",
            "Impress MS PowerPoint 2007 XML",
            "ppt/presentation.xml",
        ),
        (
            "e2e/fixtures/conversion-matrix/office/images.odt",
            "odt",
            "docx",
            "MS Word 2007 XML",
            "word/document.xml",
        ),
        (
            "fixtures/generated/legacy-workbook.ods",
            "ods",
            "xlsx",
            "Calc MS Excel 2007 XML",
            "xl/workbook.xml",
        ),
    ];
    for (path, from, to, filter, part) in cases {
        let out = pool
            .convert(
                &soffice,
                &fixture(path),
                &meta(from, to, Some(filter)),
                TIMEOUT,
            )
            .unwrap();
        assert!(is_ooxml_with(&out, part), "{path} → {to}");
    }
    // the jobs' files are gone; only the reusable profile stays
    let left: Vec<String> = std::fs::read_dir(&base)
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(left, [slot_name(&pool.base, 0)]);
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn writes_legacy_formats_too() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("legacy-out");
    let xlsx = pool
        .convert(
            &soffice,
            &fixture("e2e/fixtures/conversion-matrix/matrix.xls"),
            &meta("xls", "xlsx", None),
            TIMEOUT,
        )
        .unwrap();
    let xls = pool
        .convert(
            &soffice,
            &xlsx,
            &meta("xlsx", "xls", Some("MS Excel 97")),
            TIMEOUT,
        )
        .unwrap();
    // an OLE2 compound file
    assert!(xls.starts_with(&[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]));
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn profiles_never_run_document_macros() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("macros");
    pool.convert(
        &soffice,
        &fixture("packages/file-parse/tests/fixtures/legacy-sample.doc"),
        &meta("doc", "odt", None),
        TIMEOUT,
    )
    .unwrap();
    // LibreOffice rewrites the settings file on exit; ours must survive it
    let profile = base.join(slot_name(&pool.base, 0));
    let settings = std::fs::read_to_string(profile.join("user/registrymodifications.xcu")).unwrap();
    for (path, name, value) in [
        ("Security/Scripting", "DisableMacrosExecution", "true"),
        ("Security/Scripting", "MacroSecurityLevel", "3"),
        ("Security/Scripting", "BlockUntrustedRefererLinks", "true"),
        // link updates never: Writer says it with 0, Calc with 1
        ("Office.Writer/Content/Update", "Link", "0"),
        ("Office.Calc/Content/Update", "Link", "1"),
    ] {
        let item = settings
            .lines()
            .find(|line| line.contains(path) && line.contains(&format!("\"{name}\"")))
            .unwrap_or_else(|| panic!("{path} {name}"));
        assert!(item.contains(&format!("<value>{value}</value>")), "{item}");
    }
    let _ = std::fs::remove_dir_all(&base);
}

/// An ODF text whose Basic macro, run on load, writes `marker`. The event's name `dom:load` is
/// a qualified name: without the `dom` namespace LibreOffice drops the binding and nothing runs.
fn document_with_an_open_macro(marker: &Path) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0" xmlns:ooo="http://openoffice.org/2004/office" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dom="http://www.w3.org/2001/xml-events" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
<office:scripts>
<office:script script:language="ooo:Basic"><ooo:libraries><ooo:library-embedded ooo:name="Standard"><ooo:module ooo:name="Module1"><ooo:source-code>Sub Main
Open "{}" For Output As #1
Print #1, "ran"
Close #1
End Sub
</ooo:source-code></ooo:module></ooo:library-embedded></ooo:libraries></office:script>
<office:event-listeners><script:event-listener script:language="ooo:script" script:event-name="dom:load" xlink:href="vnd.sun.star.script:Standard.Module1.Main?language=Basic&amp;location=document"/></office:event-listeners>
</office:scripts>
<office:body><office:text><text:p>Hello</text:p></office:text></office:body>
</office:document>
"#,
        marker.display()
    )
}

/// Opens a new document with an open macro as a person would (no `--convert-to`) with
/// `profile`, and tells whether its macro ran within `wait`. Each run has a document of its
/// own: a killed LibreOffice leaves the document's lock file behind, and another profile then
/// cannot open it, which would pass for a macro that never ran.
fn open_runs_macro(soffice: &Path, profile: &Path, wait: Duration) -> bool {
    let marker = profile.with_extension("ran");
    let document = profile.with_extension("fodt");
    std::fs::write(&document, document_with_an_open_macro(&marker)).unwrap();
    let mut command = Command::new(soffice);
    command
        .arg(format!("-env:UserInstallation={}", file_url(profile)))
        .args([
            "--headless",
            "--invisible",
            "--nologo",
            "--norestore",
            "--nolockcheck",
        ])
        .arg(&document)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_window(&mut command);
    own_group(&mut command);
    let mut child = command.spawn().unwrap();
    let start = Instant::now();
    while !marker.exists() && start.elapsed() < wait {
        // an open document keeps LibreOffice running: one that quit never opened it
        assert!(
            child.try_wait().unwrap().is_none(),
            "LibreOffice quit without opening the document"
        );
        std::thread::sleep(Duration::from_millis(50));
    }
    kill_tree(&mut child);
    marker.exists()
}

// What stops a document's macro is our profile: the same open runs it with a profile at the
// lowest security level, the seeded one does not (desktop#19 of the 2026-12-16 test-gap audit).
// The control bounds the negative's wait: it runs the macro on this machine, so the seeded
// profile gets three times as long, and five seconds more.
#[test]
fn the_seeded_profile_stops_an_open_macro_that_runs_without_it() {
    let Some(soffice) = soffice() else { return };
    let (_, base) = test_pool("macro-open");
    // the settings without the content broker's list: with it LibreOffice converts, but opens
    // no document as a person would, which would pass for a macro that was stopped
    let ours = base.join("profile-ours");
    std::fs::create_dir_all(ours.join("user")).unwrap();
    std::fs::write(
        ours.join("user/registrymodifications.xcu"),
        PROFILE_SETTINGS,
    )
    .unwrap();
    let low = base.join("profile-low");
    std::fs::create_dir_all(low.join("user")).unwrap();
    std::fs::write(
        low.join("user/registrymodifications.xcu"),
        r#"<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>0</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>false</value></prop></item>
</oor:items>
"#,
    )
    .unwrap();
    let start = Instant::now();
    assert!(
        open_runs_macro(&soffice, &low, TIMEOUT),
        "the macro did not run at the lowest security level either, so nothing is proved"
    );
    let control = start.elapsed();
    assert!(
        !open_runs_macro(&soffice, &ours, control * 3 + Duration::from_secs(5)),
        "the document's macro ran with the seeded profile"
    );
    let _ = std::fs::remove_dir_all(&base);
}

// The outcome beside the seeded settings above. LibreOffice 26.2's `--convert-to` runs no
// document macro whatever the profile says (a profile at the lowest security level does not
// either, checked 2026-12-18 with the macro the test above runs), so this guards against a
// conversion path that would run it; the test above proves the profile.
#[test]
fn a_documents_open_macro_never_runs_in_a_conversion() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("macro-run");
    let marker = base.join("macro-ran.txt");
    let converted = pool
        .convert(
            &soffice,
            document_with_an_open_macro(&marker).as_bytes(),
            // flat ODF XML: LibreOffice finds it by its content
            &meta("odt", "docx", None),
            TIMEOUT,
        )
        .unwrap();
    assert!(is_ooxml_with(&converted, "word/document.xml"));
    assert!(!marker.exists(), "the document's macro ran");
    let _ = std::fs::remove_dir_all(&base);
}

/// A workbook whose drawing holds a picture linked to `url`. LibreOffice loads such a picture
/// (and a `.doc`'s) without asking `BlockUntrustedRefererLinks`.
fn workbook_with_a_linked_picture(url: &str) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.spreadsheet">
<office:body><office:spreadsheet><table:table table:name="Sheet1"><table:table-row><table:table-cell><text:p>Hello</text:p><draw:frame svg:width="3cm" svg:height="3cm"><draw:image xlink:href="{url}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/></draw:frame></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body>
</office:document>
"#
    )
}

#[test]
fn a_documents_linked_picture_is_never_fetched() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("linked-picture");
    let server = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = server.local_addr().unwrap().port();
    let requests = std::sync::Arc::new(AtomicUsize::new(0));
    let seen = requests.clone();
    // each connection is counted and closed at once, so a LibreOffice that asks fails fast
    std::thread::spawn(move || {
        for _ in server.incoming() {
            seen.fetch_add(1, Ordering::SeqCst);
        }
    });
    // http and https go through LibreOffice's own client, the others through the desktop's (GIO)
    for scheme in ["http", "https", "webdav", "ftp", "smb"] {
        let url = format!("{scheme}://127.0.0.1:{port}/share/picture.png");
        let converted = pool
            .convert(
                &soffice,
                workbook_with_a_linked_picture(&url).as_bytes(),
                &meta("ods", "xlsx", None),
                TIMEOUT,
            )
            .unwrap();
        assert!(is_ooxml_with(&converted, "xl/workbook.xml"));
        assert_eq!(requests.load(Ordering::SeqCst), 0, "{url} was asked for");
    }
    let _ = std::fs::remove_dir_all(&base);
}

/// Whether `path` was opened while `run` ran.
#[cfg(target_os = "linux")]
fn opened_during(path: &Path, run: impl FnOnce()) -> bool {
    use std::os::fd::FromRawFd;
    let name = std::ffi::CString::new(path.to_str().unwrap()).unwrap();
    // SAFETY: the descriptor is a new one that only `events` owns; `name` ends in a zero
    let mut events = unsafe {
        let fd = libc::inotify_init1(libc::IN_NONBLOCK);
        assert!(fd >= 0 && libc::inotify_add_watch(fd, name.as_ptr(), libc::IN_OPEN) >= 0);
        std::fs::File::from_raw_fd(fd)
    };
    run();
    events.read(&mut [0; 4096]).is_ok()
}

// Also what keeps a Windows share (`file://server/`, `\\server\`) from being asked for, which
// only Windows would do: LibreOffice is given no file outside the pool's folder.
#[cfg(target_os = "linux")]
#[test]
fn a_documents_linked_picture_elsewhere_on_this_computer_is_never_opened() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("linked-file");
    let (_, outside) = test_pool("outside");
    std::fs::create_dir_all(&outside).unwrap();
    let picture = outside.join("picture.png");
    std::fs::write(&picture, fixture("apps/web/public/apple-touch-icon.png")).unwrap();
    assert!(opened_during(&picture, || drop(std::fs::File::open(
        &picture
    ))));
    let opened = opened_during(&picture, || {
        let converted = pool
            .convert(
                &soffice,
                workbook_with_a_linked_picture(&file_url(&picture)).as_bytes(),
                &meta("ods", "xlsx", None),
                TIMEOUT,
            )
            .unwrap();
        assert!(is_ooxml_with(&converted, "xl/workbook.xml"));
    });
    assert!(!opened, "the picture was opened");
    for path in [&base, &outside] {
        let _ = std::fs::remove_dir_all(path);
    }
}

fn zipped(parts: &[(&str, &[u8])]) -> Vec<u8> {
    let mut zip = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, bytes) in parts {
        zip.start_file(*name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(bytes).unwrap();
    }
    zip.finish().unwrap().into_inner()
}

/// Names the first `headers` headers that say `content.xmk` `content.xml`: the local ones first.
fn renamed(mut zip: Vec<u8>, headers: usize) -> Vec<u8> {
    let at: Vec<usize> = (0..zip.len() - 11)
        .filter(|at| zip[*at..].starts_with(b"content.xmk"))
        .take(headers)
        .collect();
    assert_eq!(at.len(), headers);
    at.iter().for_each(|at| zip[at + 10] = b'l');
    zip
}

#[test]
fn a_document_libreoffice_opens_files_for_itself_never_reaches_it() {
    let (pool, base) = test_pool("opens-itself");
    let refused = |from: &str, to: &str, bytes: &[u8]| {
        // no LibreOffice is needed: the document is looked at before anything starts
        let error = pool
            .convert(
                Path::new("/nonexistent/soffice"),
                bytes,
                &meta(from, to, None),
                TIMEOUT,
            )
            .unwrap_err();
        if !error.contains("may name files") {
            assert!(error.contains("could not be started"), "{error}");
            return false;
        }
        true
    };
    let field = br#"{\rtf1 {\field{\*\fldinst { \'49NCLUDEPICTURE "file://server/a/b.png" }}}}"#;
    // LibreOffice goes by the content, and an RTF may be named .doc
    assert!(refused("rtf", "docx", field) && refused("doc", "docx", field));
    let film = br#"<draw:frame><draw:plugin xlink:href="file://server/a/b.mp4"/></draw:frame>"#;
    assert!(refused("odp", "pptx", &zipped(&[("content.xml", film)])));
    assert!(refused("odp", "pptx", film));
    let wide: Vec<u8> = film.iter().flat_map(|byte| [*byte, 0]).collect();
    assert!(refused("odp", "pptx", &zipped(&[("content.xml", &wide)])));
    let slide = zipped(&[(
        "ppt/slides/slide1.xml",
        br#"<p:nvPr><a:videoFile r:link="rId1"/></p:nvPr>"#,
    )]);
    assert!(refused("pptx", "odp", &slide));
    let embedded = zipped(&[("word/embeddings/deck.pptx", &slide)]);
    assert!(refused("docx", "odt", &embedded));
    assert!(refused("odp", "pptx", b"PK\x03\x04 cut short"));
    // a part the central directory leaves out, or lists twice, may be the one LibreOffice reads
    let plain: &[u8] = b"<office:body/>";
    let two = zipped(&[("content.xml", film), ("content.xmk", plain)]);
    assert!(refused("odp", "pptx", &renamed(two, 2)));
    let one = zipped(&[("content.xml", plain)]);
    let mut hidden = zipped(&[("content.xml", film)]);
    hidden.truncate(hidden.windows(4).position(|w| w == b"PK\x01\x02").unwrap());
    let end = one.len() - 22;
    let mut listed = hidden.clone();
    listed.extend(&one[..end]);
    let directory = one.windows(4).position(|w| w == b"PK\x01\x02").unwrap();
    listed[hidden.len() + directory + 42..][..4]
        .copy_from_slice(&(hidden.len() as u32).to_le_bytes());
    let mut record = one[end..].to_vec();
    record[16..20].copy_from_slice(&((hidden.len() + directory) as u32).to_le_bytes());
    listed.extend(record);
    assert!(refused("odp", "pptx", &listed));
    // and one whose local header has another name than the directory gives
    assert!(refused(
        "odp",
        "pptx",
        &renamed(zipped(&[("content.xmk", plain)]), 1)
    ));

    // two times for one part are no reason, nor do they hide one
    let mut late = zipped(&[("content.xml", plain)]);
    late[10] ^= 1;
    assert!(!refused("odp", "pptx", &late));
    let mut late = renamed(zipped(&[("content.xmk", plain)]), 1);
    late[10] ^= 1;
    assert!(refused("odp", "pptx", &late));

    // an SVG's linked picture, however the SVG is packed
    let svg: &[u8] = br#"<svg><image xlink:href="file://server/a/b.png"/></svg>"#;
    assert!(refused("docx", "odt", &zipped(&[("word/media/a.svg", svg)])));
    let packed = zipped(&[("Pictures/a.png", b"\x1f\x8b\x08 an SVG")]);
    assert!(refused("odt", "docx", &packed));
    assert!(refused("odt", "docx", b"<office:binary-data>PHN2Zy4+"));
    assert!(refused("rtf", "docx", br"{\rtf1 {\pict\pngblip 3c7376673e}}"));
    // and what hides a name from this look
    let entity = br#"<!DOCTYPE d [<!ENTITY p "&#60;draw:plug&#105;n/>">]><d>&p;</d>"#;
    assert!(refused("odp", "pptx", &zipped(&[("content.xml", entity)])));
    let utf7 = br#"<?xml version="1.0" encoding="UTF-7"?><d>+ADw-draw:plug+AGk-n/+AD4-</d>"#;
    assert!(refused("odp", "pptx", &zipped(&[("content.xml", utf7)])));
    let utf8 = br#"<?xml version="1.0" encoding="UTF-8"?><d/>"#;
    assert!(!refused("odp", "pptx", &zipped(&[("content.xml", utf8)])));

    assert!(!refused("rtf", "docx", br"{\rtf1 Hello\par}"));
    for (path, from, to) in [
        (
            "packages/file-parse/tests/fixtures/legacy-sample.doc",
            "doc",
            "docx",
        ),
        (
            "packages/file-parse/tests/fixtures/legacy-sample.ppt",
            "ppt",
            "pptx",
        ),
        ("fixtures/generated/legacy-workbook.ods", "ods", "xlsx"),
        ("fixtures/generated/chart-deck.pptx", "pptx", "odp"),
    ] {
        assert!(!refused(from, to, &fixture(path)), "{path}");
    }
    let _ = std::fs::remove_dir_all(&base);
}

// What LibreOffice gives Windows's OLE, which opens a link's address itself: refused on Windows.
#[test]
fn a_document_with_an_ole_object_never_reaches_windows_ole() {
    let share = r#"<d:object xlink:type="simple" d:x=">" xlink:href="file://///server/a/b.ods"/>"#;
    for document in [
        share.as_bytes(),
        br#"<draw:object xlink:href = "./Object 1"/>"#,
        br#"<draw:object-ole xlink:href="./Object 1"/>"#,
        br"{\rtf1 {\object\objautlink{\*\objdata 01050000}}}",
        br#"<o:OLEObject Type="Link" r:id="rId2"/>"#,
        &compound(&["/ObjectPool", "/ObjectPool/_1"], "/ObjectPool/_1/\u{1}Ole", b"", None),
        &compound(&["/MBD1"], "/MBD1/CONTENTS", b"", Some("/MBD1")),
        &compound(&[], "/PowerPoint Document", b"\x01\x00\xC3\x0F\x18\0\0\0", None),
        &zipped(&[("Object 1", &compound(&[], "/\u{1}Ole", b"", None))]),
    ] {
        let text = String::from_utf8_lossy(document);
        assert!(may_open_files_itself(document, true, 3), "{text}");
        assert!(!may_open_files_itself(document, false, 3), "{text}");
    }
    // a chart or formula of the document's own
    let own = br#"<draw:object xlink:href="./Object 1" xlink:type="simple"/><text:a xlink:href="https://example.com/">an object</text:a>"#;
    assert!(!may_open_files_itself(own, true, 3));
    // the stream in every binary document's root
    let plain = compound(&["/Macros"], "/\u{1}Ole", b"", None);
    assert!(!may_open_files_itself(&plain, true, 3));
    for path in [
        "packages/file-parse/tests/fixtures/legacy-sample.doc",
        "packages/file-parse/tests/fixtures/legacy-sample.ppt",
        "e2e/fixtures/conversion-matrix/matrix.xls",
        "fixtures/generated/styled-workbook.xls",
    ] {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../..");
        let bytes = std::fs::read(root.join(path)).unwrap();
        assert!(!may_open_files_itself(&bytes, true, 3), "{path}");
    }
}

/// A binary document with these storages and one stream; `class` gives a storage an OLE class.
fn compound(storages: &[&str], stream: &str, bytes: &[u8], class: Option<&str>) -> Vec<u8> {
    let mut file = cfb::CompoundFile::create(std::io::Cursor::new(Vec::new())).unwrap();
    for storage in storages {
        file.create_storage(storage).unwrap();
    }
    file.create_stream(stream).unwrap().write_all(bytes).unwrap();
    if let Some(storage) = class {
        let class = "00020820-0000-0000-c000-000000000046".parse().unwrap();
        file.set_storage_clsid(storage, class).unwrap();
    }
    file.into_inner().into_inner()
}

#[test]
fn the_folder_libreoffice_may_open_is_never_a_network_share() {
    assert_eq!(
        plain_path(Path::new(r"\\?\C:\Accounts\Zoë\Temp")),
        Path::new(r"C:\Accounts\Zoë\Temp")
    );
    // a redirected temporary folder, as a path and as a drive letter's resolved one
    for share in [r"\\?\UNC\server\share\Temp", r"\\server\share\Temp"] {
        assert_eq!(plain_path(Path::new(share)), Path::new(share));
        assert!(!on_a_drive(Path::new(share)));
    }
    assert_eq!(
        own_files(Path::new("/run/user/1000/gladoffice-libreoffice")),
        "file:///run/user/1000/gladoffice-libreoffice"
    );
    // cut where LibreOffice may spell the path differently: an escape, a short 8.3 name
    assert_eq!(
        own_files(Path::new(r"C:\Accounts\Zoë\Temp\g")),
        "file:///C:/Accounts/Zo"
    );
    assert_eq!(
        own_files(Path::new(r"C:\Accounts\RUNNER~1\Temp\g")),
        "file:///C:/Accounts/RUNNER"
    );
}

#[test]
fn a_document_libreoffice_cannot_read_never_answers_empty_bytes() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("garbage");
    let answer = pool.convert(
        &soffice,
        b"not a spreadsheet at all",
        &meta("xls", "xlsx", None),
        TIMEOUT,
    );
    // LibreOffice may read stray bytes as text; otherwise it writes no file, which is an error
    match answer {
        Ok(bytes) => assert!(bytes.starts_with(b"PK")),
        Err(error) => assert!(error.contains("could not convert"), "{error}"),
    }
    let _ = std::fs::remove_dir_all(&base);
}

#[cfg(unix)]
#[test]
fn a_pool_folder_another_user_could_reach_is_refused() {
    use std::os::unix::fs::PermissionsExt;
    // no LibreOffice is needed: the folder is checked before anything starts
    let convert = |pool: &Pool| {
        pool.convert(
            Path::new("/nonexistent/soffice"),
            b"x",
            &meta("doc", "docx", None),
            Duration::from_secs(1),
        )
        .unwrap_err()
    };
    let (pool, base) = test_pool("open");
    std::fs::create_dir_all(&base).unwrap();
    std::fs::set_permissions(&base, std::fs::Permissions::from_mode(0o777)).unwrap();
    assert!(convert(&pool).contains("not private"));
    assert_eq!(std::fs::read_dir(&base).unwrap().count(), 0);

    // a link to a private folder, as another user could plant in /tmp
    let (_, target) = test_pool("target");
    private_dir(&target).unwrap();
    let (linked, link) = test_pool("link");
    std::os::unix::fs::symlink(&target, &link).unwrap();
    assert!(convert(&linked).contains("not private"));
    assert_eq!(std::fs::read_dir(&target).unwrap().count(), 0);

    // the user's own private folder is used: the call gets as far as starting LibreOffice
    std::fs::set_permissions(&base, std::fs::Permissions::from_mode(0o700)).unwrap();
    assert!(convert(&pool).contains("could not be started"));
    for path in [&base, &target] {
        let _ = std::fs::remove_dir_all(path);
    }
    let _ = std::fs::remove_file(&link);
}

#[test]
fn an_existing_profile_gets_the_current_seed() {
    let (pool, base) = test_pool("seed");
    // a slot an older build seeded and named as this one would: Calc's link update 0 is
    // "always", so linked sheets were read during conversion
    let older = base.join("profile-0/user");
    std::fs::create_dir_all(&older).unwrap();
    let calc_never = "Calc/Content/Update\"><prop oor:name=\"Link\" oor:op=\"fuse\"><value>1";
    assert!(PROFILE_SETTINGS.contains(calc_never));
    let stale = PROFILE_SETTINGS.replace(calc_never, &calc_never.replace("1", "0"));
    std::fs::write(older.join("registrymodifications.xcu"), stale).unwrap();
    // an older build still running holds its slot's lock: that slot stays
    let running = base.join("profile-1");
    std::fs::create_dir_all(&running).unwrap();
    std::fs::write(running.join(".lock"), "").unwrap();
    let profile = pool.take_profile().unwrap();
    let settings = std::fs::read_to_string(profile.join("user/registrymodifications.xcu")).unwrap();
    assert_eq!(settings, profile_settings(&pool.base));
    // the older slot is removed when this run makes its first one; this seed's stay
    assert!(!base.join("profile-0").exists());
    assert!(running.exists());
    let kept = pool.take_profile().unwrap();
    assert!(profile.exists() && kept.exists());
    let _ = std::fs::remove_dir_all(&base);
}

#[test]
fn concurrent_conversions_each_get_their_own_profile() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("concurrent");
    let doc = fixture("packages/file-parse/tests/fixtures/legacy-sample.doc");
    std::thread::scope(|scope| {
        let runs: Vec<_> = (0..3)
            .map(|_| {
                scope.spawn(|| pool.convert(&soffice, &doc, &meta("doc", "docx", None), TIMEOUT))
            })
            .collect();
        for run in runs {
            assert!(is_ooxml_with(
                &run.join().unwrap().unwrap(),
                "word/document.xml"
            ));
        }
    });
    assert_eq!(pool.idle.lock().unwrap().len(), 3);
    let _ = std::fs::remove_dir_all(&base);
}

/// The numbers in docs/spec/native-compute.md (LibreOffice):
/// `cargo test --lib native::libreoffice::tests::measure -- --ignored --nocapture`.
#[test]
#[ignore]
fn measure() {
    let Some(soffice) = soffice() else { return };
    let cases = [
        (
            "packages/file-parse/tests/fixtures/legacy-sample.doc",
            "doc",
            "docx",
        ),
        ("e2e/fixtures/conversion-matrix/matrix.xls", "xls", "xlsx"),
        (
            "packages/file-parse/tests/fixtures/legacy-sample.ppt",
            "ppt",
            "pptx",
        ),
    ];
    for (path, from, to) in cases {
        let bytes = fixture(path);
        let (pool, base) = test_pool(&format!("measure-{from}"));
        let mut times = Vec::new();
        for _ in 0..4 {
            let start = Instant::now();
            pool.convert(&soffice, &bytes, &meta(from, to, None), TIMEOUT)
                .unwrap();
            times.push(start.elapsed().as_millis());
        }
        // the first run makes the profile; the other three reuse it
        println!(
            "{path} {from}→{to}: new profile {} ms, warm {:?} ms",
            times[0],
            &times[1..]
        );
        let _ = std::fs::remove_dir_all(&base);
    }
}

#[cfg(target_os = "linux")]
fn processes_mentioning(text: &str) -> usize {
    std::fs::read_dir("/proc")
        .unwrap()
        .filter_map(|entry| std::fs::read(entry.ok()?.path().join("cmdline")).ok())
        .filter(|cmdline| String::from_utf8_lossy(cmdline).contains(text))
        .count()
}

#[test]
fn a_conversion_past_its_time_is_killed_and_cleaned_up() {
    let Some(soffice) = soffice() else { return };
    let (pool, base) = test_pool("timeout");
    let doc = fixture("packages/file-parse/tests/fixtures/legacy-sample.doc");
    let error = pool
        .convert(
            &soffice,
            &doc,
            &meta("doc", "docx", None),
            Duration::from_millis(300),
        )
        .unwrap_err();
    assert!(error.contains("did not finish"), "{error}");
    #[cfg(target_os = "linux")]
    {
        // soffice.bin, the launcher's child, went with the launcher
        std::thread::sleep(Duration::from_millis(200));
        assert_eq!(processes_mentioning(&base.to_string_lossy()), 0);
    }
    // the job folder and the possibly half-written profile are gone
    assert_eq!(std::fs::read_dir(&base).unwrap().count(), 0);
    assert!(pool.idle.lock().unwrap().is_empty());
    // the next call starts a fresh profile and works
    let out = pool
        .convert(&soffice, &doc, &meta("doc", "docx", None), TIMEOUT)
        .unwrap();
    assert!(is_ooxml_with(&out, "word/document.xml"));
    let _ = std::fs::remove_dir_all(&base);
}
