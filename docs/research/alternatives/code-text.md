<!-- SPDX-License-Identifier: Apache-2.0 -->

# Code and text: GladOffice Code & Text and the alternatives

As of 2026-11-24. GladOffice as on `motion/batch37` (Alpha). "?" = not confirmed.
Method: [README.md](README.md). GladOffice Code & Text is a light editor for text, Markdown,
data files and source code; the others are full programmer's editors.

| | GladOffice Code & Text | VS Code | Sublime Text | Notepad++ |
|---|---|---|---|---|
| Open source / licence | Yes: MIT and Apache-2.0 | Partly: Code-OSS is MIT; Microsoft's build is proprietary-licensed | No: proprietary | Yes: GPL-3.0 |
| Price | Free | Free | $99 personal licence (3 years of updates); business from $65 per seat/yr; free to evaluate | Free |
| Web version | Yes, no sign-in | vscode.dev, no sign-in for local files | No | No |
| PWA | Yes, offline after install | vscode.dev is installable (offline: ?) | n/a | n/a |
| Desktop app | Windows, Linux (macOS for Beta) | Windows, macOS, Linux | Windows, macOS, Linux | Windows only |
| Mobile app | No (phone layout on the web) | No | No | No |
| Account required | No | No (for sync and Copilot: yes) | No | No |
| Works offline | Yes after install | Yes | Yes | Yes |
| Where files live | On the device | On the device | On the device | On the device |
| Privacy: no tracking | No telemetry, analytics or ads | Telemetry collected unless `telemetry.telemetryLevel` is `off`; extensions have their own | ? | No telemetry known; update checker (security fixes in 2026) |
| Security: scripts | HTML and Markdown previews show in sandboxed frames without same-origin; nothing in an opened file runs | Workspace Trust: restricted mode for untrusted folders; extensions run with full rights | Plug-ins (Python) run with full rights | Plug-ins run with full rights |
| Main formats | Text, Markdown, HTML, CSS, JS/TS, JSON, XML, YAML, TOML, Python, shell, SQL, LaTeX, SRT/VTT, C/C++, Java, Kotlin, Go, Rust, Ruby, PHP, Swift, C#, Lua, R, Perl, batch, PowerShell, CSV/TSV and more; exports DOCX, EPUB, CSV, TSV | Any text; languages through extensions | Any text; many syntaxes | Any text; many syntaxes |
| Editing features | CodeMirror 6: syntax modes, search, line numbers, soft wrap, Markdown outline, spelling check, Markdown and CSV switch to Docs or Sheets | Full IDE features: language servers, debugging, git, terminal | Multiple cursors, Goto Anything, fast | Macros, multiple cursors, plug-ins |
| Extensions | None | Very large marketplace | Package Control | Plug-in list |
| AI features and BYOK | Assistant edits text through undoable operations; BYOK, ACP, Copy prompt, MCP | GitHub Copilot (free tier and paid); other models and own keys through Copilot settings or extensions (?) | None built in (plug-ins) | None built in |
| Languages | 21 | Many | English | 90+ (?) |
| Collaboration | None | Live Share extension | None | None |
| Notable limits | Alpha; not an IDE: no language servers, debugger, terminal or git | Telemetry by default in Microsoft's build | Paid licence for continued use | Windows only |

## Sources

- VS Code telemetry: <https://code.visualstudio.com/docs/configure/telemetry>
- Sublime Text licence and price: <https://www.sublimehq.com/store/text>, <https://www.sublimetext.com/sales_faq>
- Notepad++ 2026 security releases: <https://notepad-plus-plus.org/news/v89-released/>,
  <https://www.computerbase.de/news/apps/freier-text-editor-notepad-plus-plus-8-9-7-behebt-mehrere-sicherheitsluecken-und-fehler.98381/>
- GladOffice: `docs/spec/editors/code-text.md`, `docs/spec/viewers.md` (More formats),
  `docs/spec/architecture.md` (Outside content).
