; SPDX-License-Identifier: Apache-2.0
; The NSIS installer's hooks (electron-builder.json, nsis.include): GladOffice opens the
; formats other programs made when the user picks it, never in place of the program that has
; them (docs/spec/desktop.md, File associations). electron-builder's APP_ASSOCIATE makes the
; app the default of every type in fileAssociations and keeps nothing of the earlier default,
; so customInit keeps it as "<class>_backup" first; for each type GladOffice did not invent,
; customInstall puts that default back (none: removes ours, so the machine-wide default such
; as Office's applies) and lists GladOffice's class under the type's OpenWithProgids.
; GladOffice's own formats (.glad, .gladdoc, .gladsheet, .gladaudio, .gladmusic) stay
; GladOffice's.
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
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}"
  Pop $R0
!macroend

!macro customInit
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_EARLIER
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_KEEP_EARLIER
!macroend

!macro customInstall
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH
  ; Explorer reads the changed associations now, not at the next sign-in
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH
    !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_CLOSE_WITH
    System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  ${EndIf}
!macroend
