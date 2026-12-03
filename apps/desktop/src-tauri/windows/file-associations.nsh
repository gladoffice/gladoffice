; SPDX-License-Identifier: Apache-2.0
; The NSIS installer's hooks (bundle.windows.nsis.installerHooks): GladOffice opens the
; formats other programs made when the user picks it, never in place of the program that
; has them (docs/spec/desktop.md, File associations). Tauri's APP_ASSOCIATE makes the app
; the default of every type in bundle.fileAssociations and keeps the earlier default as
; "<class>_backup"; for each type GladOffice did not invent, put that default back (none:
; remove ours, so the machine-wide default such as Office's applies) and list GladOffice's
; class under the type's OpenWithProgids. GladOffice's own formats (.glad, .gladdoc,
; .gladsheet, .gladaudio, .gladmusic) stay GladOffice's.
; Tauri's installer runs NSIS_HOOK_PREINSTALL before APP_ASSOCIATE, NSIS_HOOK_POSTINSTALL
; after it, NSIS_HOOK_PREUNINSTALL before APP_UNASSOCIATE (which writes "<class>_backup"
; back as the default) and NSIS_HOOK_POSTUNINSTALL after it.
; The lists below name each extension and its class (the association's name) exactly as
; tauri.conf.json does (apps/desktop/scripts/file-associations.test.mjs).

!macro GLADOFFICE_OWN_TYPES MACRO
  !insertmacro ${MACRO} "glad" "GladOffice document"
  !insertmacro ${MACRO} "gladdoc" "GladOffice text document"
  !insertmacro ${MACRO} "gladsheet" "GladOffice spreadsheet"
  !insertmacro ${MACRO} "gladaudio" "GladOffice audio project"
  !insertmacro ${MACRO} "gladmusic" "GladOffice music score"
!macroend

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

; Before APP_ASSOCIATE: an install before these hooks left GladOffice's class as the
; default, which APP_ASSOCIATE would keep as the earlier one; put back the default that
; install kept, so the original default is kept again.
!macro GLADOFFICE_KEEP_EARLIER EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${CLASS}"
    ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "" "$R0"
  ${EndIf}
  Pop $R0
!macroend

; After APP_ASSOCIATE: the earlier default back, GladOffice under Open with.
!macro GLADOFFICE_OPEN_WITH EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ; two installs before these hooks kept GladOffice's own class as the earlier default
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

; Before APP_UNASSOCIATE: a default another program (or the user) set since the install is
; the one APP_UNASSOCIATE writes back; GladOffice's own class as the default gives way to
; the default kept at install.
!macro GLADOFFICE_KEEP_CURRENT EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 != "${CLASS}"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup" "$R0"
  ${EndIf}
  Pop $R0
!macroend

; After APP_UNASSOCIATE: nothing of GladOffice's left, no empty default that would hide
; the machine-wide one, and no key left empty.
!macro GLADOFFICE_CLOSE_WITH EXT CLASS
  Push $R0
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${EndIf}
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}"
  Pop $R0
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_EARLIER
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH
  ; Explorer reads the changed associations now, not at the next sign-in
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_CURRENT
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_CLOSE_WITH
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
