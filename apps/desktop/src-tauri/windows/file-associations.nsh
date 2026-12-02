; SPDX-License-Identifier: Apache-2.0
; The NSIS installer's hooks (bundle.windows.nsis.installerHooks): GladOffice opens the
; formats other programs made when the user picks it, never in place of the program that
; has them (docs/spec/desktop.md, File associations). Tauri's APP_ASSOCIATE makes the app
; the default of every type in bundle.fileAssociations and keeps the earlier default as
; "<class>_backup"; for each type GladOffice did not invent, put that default back (none:
; remove ours, so the machine-wide default such as Office's applies) and list GladOffice's
; class under the type's OpenWithProgids. GladOffice's own formats (.glad, .gladdoc,
; .gladsheet, .gladmusic) stay GladOffice's.
; The list below names each extension and its class (the association's name) exactly as
; tauri.conf.json does (apps/desktop/scripts/file-associations.test.mjs).

!macro GLADOFFICE_OTHER_TYPES MACRO
  !insertmacro ${MACRO} "docx" "Word document"
  !insertmacro ${MACRO} "docm" "Word macro-enabled document"
  !insertmacro ${MACRO} "dotx" "Word template"
  !insertmacro ${MACRO} "dotm" "Word macro-enabled template"
  !insertmacro ${MACRO} "doc" "Word 97-2003 document"
  !insertmacro ${MACRO} "odt" "OpenDocument text"
  !insertmacro ${MACRO} "rtf" "Rich Text Format document"
  !insertmacro ${MACRO} "xlsx" "Excel workbook"
  !insertmacro ${MACRO} "xlsm" "Excel macro-enabled workbook"
  !insertmacro ${MACRO} "xltx" "Excel template"
  !insertmacro ${MACRO} "xltm" "Excel macro-enabled template"
  !insertmacro ${MACRO} "xls" "Excel 97-2003 workbook"
  !insertmacro ${MACRO} "xlsb" "Excel binary workbook"
  !insertmacro ${MACRO} "ods" "OpenDocument spreadsheet"
  !insertmacro ${MACRO} "csv" "CSV file"
  !insertmacro ${MACRO} "tsv" "Tab-separated values"
  !insertmacro ${MACRO} "pptx" "PowerPoint presentation"
  !insertmacro ${MACRO} "pptm" "PowerPoint macro-enabled presentation"
  !insertmacro ${MACRO} "ppsx" "PowerPoint show"
  !insertmacro ${MACRO} "potx" "PowerPoint template"
  !insertmacro ${MACRO} "pdf" "PDF document"
  !insertmacro ${MACRO} "md" "Markdown"
  !insertmacro ${MACRO} "markdown" "Markdown"
  !insertmacro ${MACRO} "txt" "Plain text"
  !insertmacro ${MACRO} "musicxml" "MusicXML score"
  !insertmacro ${MACRO} "mxl" "Compressed MusicXML score"
  !insertmacro ${MACRO} "mid" "MIDI sequence"
  !insertmacro ${MACRO} "midi" "MIDI sequence"
  !insertmacro ${MACRO} "abc" "ABC notation tune"
!macroend

; After APP_ASSOCIATE: the earlier default back, GladOffice under Open with.
!macro GLADOFFICE_OPEN_WITH EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ; an install before this hook kept GladOffice's own class as the default
  ${If} $R0 == "${CLASS}"
    StrCpy $R0 ""
  ${EndIf}
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${Else}
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$R0"
  ${EndIf}
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}" ""
  Pop $R0
!macroend

; After APP_UNASSOCIATE: nothing of GladOffice's left, and no empty default that would
; hide the machine-wide one.
!macro GLADOFFICE_CLOSE_WITH EXT CLASS
  Push $R0
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${EndIf}
  Pop $R0
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH
  ; Explorer reads the changed associations now, not at the next sign-in
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
