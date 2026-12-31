; SPDX-License-Identifier: Apache-2.0
; The NSIS installer's hooks (electron-builder.json, nsis.include): GladOffice opens the
; formats other programs made when the user picks it, never in place of the program that has
; them (docs/spec/desktop.md, File associations). electron-builder's APP_ASSOCIATE makes the
; app the default of every type in fileAssociations and keeps nothing of the earlier default,
; so customInit keeps it as "<class>_backup" first; for each type GladOffice did not invent,
; customInstall puts that default back (none: removes ours, so the machine-wide default such
; as Office's applies) and lists GladOffice's class under the type's OpenWithProgids.
; GladOffice's own formats (.glad, .gladdoc, .gladsheet, .gladaudio, .gladmusic,
; .gladsound) stay GladOffice's.
; The installer runs customInit in .onInit, then in its install section the old version's
; uninstaller (with --updated), APP_ASSOCIATE for every type and customInstall. The
; uninstaller runs customUnInstall before APP_UNASSOCIATE, which removes only the class key.
; An update leaves the associations to the new install, so the kept defaults survive it.
; The lists below name each extension and its class (the association's name) exactly as
; electron-builder.json does (apps/desktop/scripts/file-associations.test.mjs). Every class
; name says GladOffice, so a class of the same name is never another program's.

!macro GLADOFFICE_OWN_TYPES MACRO
  !insertmacro ${MACRO} "glad" "GladOffice document"
  !insertmacro ${MACRO} "gladdoc" "GladOffice text document"
  !insertmacro ${MACRO} "gladsheet" "GladOffice spreadsheet"
  !insertmacro ${MACRO} "gladaudio" "GladOffice audio project"
  !insertmacro ${MACRO} "gladmusic" "GladOffice music score"
  !insertmacro ${MACRO} "gladsound" "GladOffice sound"
!macroend

!macro GLADOFFICE_OTHER_TYPES MACRO
  !insertmacro ${MACRO} "docx" "Word document (GladOffice)"
  !insertmacro ${MACRO} "docm" "Word macro-enabled document (GladOffice)"
  !insertmacro ${MACRO} "dotx" "Word template (GladOffice)"
  !insertmacro ${MACRO} "dotm" "Word macro-enabled template (GladOffice)"
  !insertmacro ${MACRO} "doc" "Word 97-2003 document (GladOffice)"
  !insertmacro ${MACRO} "odt" "OpenDocument text (GladOffice)"
  !insertmacro ${MACRO} "rtf" "Rich Text Format document (GladOffice)"
  !insertmacro ${MACRO} "xlsx" "Excel workbook (GladOffice)"
  !insertmacro ${MACRO} "xlsm" "Excel macro-enabled workbook (GladOffice)"
  !insertmacro ${MACRO} "xltx" "Excel template (GladOffice)"
  !insertmacro ${MACRO} "xltm" "Excel macro-enabled template (GladOffice)"
  !insertmacro ${MACRO} "xls" "Excel 97-2003 workbook (GladOffice)"
  !insertmacro ${MACRO} "xlsb" "Excel binary workbook (GladOffice)"
  !insertmacro ${MACRO} "ods" "OpenDocument spreadsheet (GladOffice)"
  !insertmacro ${MACRO} "csv" "CSV file (GladOffice)"
  !insertmacro ${MACRO} "tsv" "Tab-separated values (GladOffice)"
  !insertmacro ${MACRO} "pptx" "PowerPoint presentation (GladOffice)"
  !insertmacro ${MACRO} "pptm" "PowerPoint macro-enabled presentation (GladOffice)"
  !insertmacro ${MACRO} "ppsx" "PowerPoint show (GladOffice)"
  !insertmacro ${MACRO} "potx" "PowerPoint template (GladOffice)"
  !insertmacro ${MACRO} "potm" "PowerPoint macro-enabled template (GladOffice)"
  !insertmacro ${MACRO} "ppsm" "PowerPoint macro-enabled show (GladOffice)"
  !insertmacro ${MACRO} "pdf" "PDF document (GladOffice)"
  !insertmacro ${MACRO} "md" "Markdown (GladOffice)"
  !insertmacro ${MACRO} "markdown" "Markdown (GladOffice)"
  !insertmacro ${MACRO} "txt" "Plain text (GladOffice)"
  !insertmacro ${MACRO} "musicxml" "MusicXML score (GladOffice)"
  !insertmacro ${MACRO} "mxl" "Compressed MusicXML score (GladOffice)"
  !insertmacro ${MACRO} "mid" "MIDI sequence (GladOffice)"
  !insertmacro ${MACRO} "midi" "MIDI sequence (GladOffice)"
  !insertmacro ${MACRO} "abc" "ABC notation tune (GladOffice)"
!macroend

; Before APP_ASSOCIATE, for every type: keep the default to put back. GladOffice's own class
; as the default (left by an earlier install) gives way to the default that install kept,
; never to GladOffice's own class.
!macro GLADOFFICE_KEEP_EARLIER EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${CLASS}"
    ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
    ${If} $R0 == "${CLASS}"
      StrCpy $R0 ""
    ${EndIf}
  ${EndIf}
  WriteRegStr SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup" "$R0"
  Pop $R0
!macroend

; After APP_ASSOCIATE: the earlier default back, GladOffice under Open with.
!macro GLADOFFICE_OPEN_WITH EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${Else}
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$R0"
  ${EndIf}
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}" ""
  Pop $R0
!macroend

; Deletes a key with no value and no subkey: /ifempty alone looks only at subkeys, and would
; take another program's default and Open with entries along.
!macro GLADOFFICE_DELETE_EMPTY KEY
  Push $R0
  ClearErrors
  EnumRegValue $R0 SHCTX "${KEY}" 0
  ${If} ${Errors}
    DeleteRegKey /ifempty SHCTX "${KEY}"
  ${EndIf}
  Pop $R0
!macroend

; Uninstalling, for every type: a default another program (or the user) set since the
; install stays; GladOffice's own class as the default gives way to the default kept at
; install. Then nothing of GladOffice's is left: no Open with entry, no kept value, no empty
; default that would hide the machine-wide one, and no key left empty.
!macro GLADOFFICE_CLOSE_WITH EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${CLASS}"
    ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ${EndIf}
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${Else}
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$R0"
  ${EndIf}
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  !insertmacro GLADOFFICE_DELETE_EMPTY "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  !insertmacro GLADOFFICE_DELETE_EMPTY "Software\Classes\.${EXT}"
  Pop $R0
!macroend

; Explorer's menu on a file (docs/spec/desktop.md, Quick bar and file manager menus): GladOffice ›
; Open with GladOffice and Convert with GladOffice..., on every associated format and on the
; pictures, sounds, videos and e-books the conversion table opens (menuExtensions in
; scripts/package.mjs; file-associations.test.mjs keeps the two lists equal). Under
; SystemFileAssociations, so no program's default or class changes.
!macro GLADOFFICE_MENU_TYPES MACRO
  !insertmacro ${MACRO} "docx"
  !insertmacro ${MACRO} "docm"
  !insertmacro ${MACRO} "dotx"
  !insertmacro ${MACRO} "dotm"
  !insertmacro ${MACRO} "doc"
  !insertmacro ${MACRO} "odt"
  !insertmacro ${MACRO} "rtf"
  !insertmacro ${MACRO} "xlsx"
  !insertmacro ${MACRO} "xlsm"
  !insertmacro ${MACRO} "xltx"
  !insertmacro ${MACRO} "xltm"
  !insertmacro ${MACRO} "xls"
  !insertmacro ${MACRO} "xlsb"
  !insertmacro ${MACRO} "ods"
  !insertmacro ${MACRO} "csv"
  !insertmacro ${MACRO} "tsv"
  !insertmacro ${MACRO} "pptx"
  !insertmacro ${MACRO} "pptm"
  !insertmacro ${MACRO} "ppsx"
  !insertmacro ${MACRO} "potx"
  !insertmacro ${MACRO} "potm"
  !insertmacro ${MACRO} "ppsm"
  !insertmacro ${MACRO} "pdf"
  !insertmacro ${MACRO} "glad"
  !insertmacro ${MACRO} "gladdoc"
  !insertmacro ${MACRO} "gladsheet"
  !insertmacro ${MACRO} "gladaudio"
  !insertmacro ${MACRO} "md"
  !insertmacro ${MACRO} "markdown"
  !insertmacro ${MACRO} "txt"
  !insertmacro ${MACRO} "gladmusic"
  !insertmacro ${MACRO} "gladsound"
  !insertmacro ${MACRO} "musicxml"
  !insertmacro ${MACRO} "mxl"
  !insertmacro ${MACRO} "mid"
  !insertmacro ${MACRO} "midi"
  !insertmacro ${MACRO} "abc"
  !insertmacro ${MACRO} "png"
  !insertmacro ${MACRO} "jpg"
  !insertmacro ${MACRO} "webp"
  !insertmacro ${MACRO} "jpeg"
  !insertmacro ${MACRO} "gif"
  !insertmacro ${MACRO} "avif"
  !insertmacro ${MACRO} "tif"
  !insertmacro ${MACRO} "tiff"
  !insertmacro ${MACRO} "psd"
  !insertmacro ${MACRO} "gladimage"
  !insertmacro ${MACRO} "bmp"
  !insertmacro ${MACRO} "ico"
  !insertmacro ${MACRO} "tga"
  !insertmacro ${MACRO} "heic"
  !insertmacro ${MACRO} "heif"
  !insertmacro ${MACRO} "jxl"
  !insertmacro ${MACRO} "dng"
  !insertmacro ${MACRO} "cr2"
  !insertmacro ${MACRO} "cr3"
  !insertmacro ${MACRO} "nef"
  !insertmacro ${MACRO} "arw"
  !insertmacro ${MACRO} "orf"
  !insertmacro ${MACRO} "rw2"
  !insertmacro ${MACRO} "raf"
  !insertmacro ${MACRO} "svg"
  !insertmacro ${MACRO} "ai"
  !insertmacro ${MACRO} "mp3"
  !insertmacro ${MACRO} "wav"
  !insertmacro ${MACRO} "m4a"
  !insertmacro ${MACRO} "flac"
  !insertmacro ${MACRO} "ogg"
  !insertmacro ${MACRO} "aac"
  !insertmacro ${MACRO} "opus"
  !insertmacro ${MACRO} "epub"
  !insertmacro ${MACRO} "mobi"
  !insertmacro ${MACRO} "azw3"
  !insertmacro ${MACRO} "azw"
  !insertmacro ${MACRO} "fb2"
  !insertmacro ${MACRO} "fbz"
  !insertmacro ${MACRO} "cbz"
  !insertmacro ${MACRO} "mp4"
  !insertmacro ${MACRO} "webm"
  !insertmacro ${MACRO} "mov"
  !insertmacro ${MACRO} "m4v"
!macroend

; An empty SubCommands makes the verb a cascading menu of the verbs under its own shell key.
; $R1 and $R2 hold the entries' words in the user's display language: GLADOFFICE_MENU_WORDS,
; which scripts/package.mjs (windowsHooks) adds to the copy of this file the build includes.
!macro GLADOFFICE_MENU EXT
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice" "MUIVerb" "GladOffice"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice" "Icon" "$appExe"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice" "SubCommands" ""
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice\shell\open" "MUIVerb" "$R1"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice\shell\open\command" "" '"$appExe" "%1"'
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice\shell\convert" "MUIVerb" "$R2"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice\shell\convert\command" "" '"$appExe" --quickbar "%1"'
!macroend

!macro GLADOFFICE_NO_MENU EXT
  DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\GladOffice"
  !insertmacro GLADOFFICE_DELETE_EMPTY "Software\Classes\SystemFileAssociations\.${EXT}\shell"
  !insertmacro GLADOFFICE_DELETE_EMPTY "Software\Classes\SystemFileAssociations\.${EXT}"
!macroend

!macro customInit
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_EARLIER
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_KEEP_EARLIER
!macroend

!macro customInstall
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  !insertmacro GLADOFFICE_MENU_WORDS
  !insertmacro GLADOFFICE_MENU_TYPES GLADOFFICE_MENU
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  ; Explorer reads the changed associations now, not at the next sign-in
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ; electron-builder opens the app after every install that shows its window (runAfterFinish,
  ; which a first install wants); an update installed as the user closed the app ends here
  ; (but not one the user had opened again meanwhile, which the installer closed)
  ${If} ${isUpdated}
  ${AndIfNot} ${isForceRun}
  ${AndIf} $gladofficeClosed == ""
    !insertmacro quitSuccess
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH
    !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_CLOSE_WITH
    !insertmacro GLADOFFICE_MENU_TYPES GLADOFFICE_NO_MENU
    ; the installer's copy of itself and electron-updater's downloads
    RMDir /r "$LOCALAPPDATA\gladoffice-updater"
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
!macroend

; Whether GladOffice runs from this folder, waiting up to HALVES half seconds for it to end: $R0
; is "open" or "closed". Windows opens no running program's file for writing, which also holds
; without PowerShell and for a folder name with an apostrophe, unlike electron-builder's search.
!macro GLADOFFICE_WAIT_CLOSED HALVES
  StrCpy $R1 0
  ${Do}
    StrCpy $R0 "closed"
    ; opening a missing file for writing would make it
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ClearErrors
      FileOpen $R2 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" a
      ${If} ${Errors}
        StrCpy $R0 "open"
      ${Else}
        FileClose $R2
      ${EndIf}
    ${EndIf}
    ${If} $R0 == "closed"
    ${OrIf} $R1 >= ${HALVES}
      ${ExitDo}
    ${EndIf}
    Sleep 500
    IntOp $R1 $R1 + 1
  ${Loop}
!macroend

; In place of electron-builder's own check, which ends the running app's processes, unsaved work
; and all (docs/spec/desktop-electron.md, Updates, An installer over the open app). The installer
; and the uninstaller run it before they touch a file: GladOffice is asked to close as the user
; closes it, so it asks about unsaved changes, and one that stays open stops them. 15 seconds:
; an app with nothing to ask may finish a git version for 10 (close-guard.ts). A silent run shows
; no box (/SD) and ends with exit code 1.
!macro customCheckAppRunning
  Var /GLOBAL gladofficeClosed
  StrCpy $gladofficeClosed ""
  !ifndef BUILD_UNINSTALLER
    ${If} ${isUpdated}
      ; the app starts its update as it quits, and may still be ending
      !insertmacro GLADOFFICE_WAIT_CLOSED 30
    ${Else}
      !insertmacro GLADOFFICE_WAIT_CLOSED 0
    ${EndIf}
  !else
    !insertmacro GLADOFFICE_WAIT_CLOSED 0
  !endif
  ${If} $R0 == "open"
    ${IfNot} ${isUpdated}
    ${AndIf} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
      SetErrorLevel 1
      Quit
    ${EndIf}
    StrCpy $gladofficeClosed "1"
    ${Do}
      Exec '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --close-for-installer'
      !insertmacro GLADOFFICE_WAIT_CLOSED 30
      ${If} $R0 == "closed"
        ${ExitDo}
      ${EndIf}
      ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDCANCEL`
        SetErrorLevel 1
        Quit
      ${EndIf}
    ${Loop}
  ${EndIf}
!macroend

; electron-builder's own check of the old version's uninstaller, whose box shows in a silent run
; too, where nobody answers it: the app opened again in the moment before the files are replaced.
!macro customUnInstallCheck
  ${If} ${Errors}
    DetailPrint "The old version's uninstaller did not start."
  ${ElseIf} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend
