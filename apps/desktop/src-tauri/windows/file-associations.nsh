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
; tauri.conf.json does (apps/desktop/scripts/file-associations.test.mjs). Every class name
; says GladOffice, so a class of the same name is never another program's.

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

; Before APP_ASSOCIATE, for every type: an earlier install (an update in place, or one
; before these hooks) left GladOffice's class as the default, which APP_ASSOCIATE would
; keep as the earlier one; put back the default that install kept (never GladOffice's own
; class), so the original default is kept again.
!macro GLADOFFICE_KEEP_EARLIER EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${CLASS}"
    ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
    ${If} $R0 == "${CLASS}"
      StrCpy $R0 ""
    ${EndIf}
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

; Before APP_UNASSOCIATE, for every type: a default another program (or the user) set
; since the install is the one APP_UNASSOCIATE writes back; GladOffice's own class as the
; default gives way to the default kept at install.
!macro GLADOFFICE_KEEP_CURRENT EXT CLASS
  Push $R0
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 != "${CLASS}"
    WriteRegStr SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup" "$R0"
  ${EndIf}
  Pop $R0
!macroend

; After APP_UNASSOCIATE: nothing of GladOffice's left, no empty default that would hide
; the machine-wide one, no default naming the class APP_UNASSOCIATE removed, and no key
; left empty.
!macro GLADOFFICE_CLOSE_WITH EXT CLASS
  Push $R0
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${CLASS}"
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}\OpenWithProgids"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}" "${CLASS}_backup"
  ReadRegStr $R0 SHCTX "Software\Classes\.${EXT}" ""
  ${If} $R0 == "${CLASS}"
    StrCpy $R0 ""
  ${EndIf}
  ${If} $R0 == ""
    DeleteRegValue SHCTX "Software\Classes\.${EXT}" ""
  ${EndIf}
  DeleteRegKey /ifempty SHCTX "Software\Classes\.${EXT}"
  Pop $R0
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_EARLIER
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_KEEP_EARLIER
!macroend

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_OPEN_WITH
  ; Explorer reads the changed associations now, not at the next sign-in
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_KEEP_CURRENT
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_KEEP_CURRENT
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  !insertmacro GLADOFFICE_OTHER_TYPES GLADOFFICE_CLOSE_WITH
  !insertmacro GLADOFFICE_OWN_TYPES GLADOFFICE_CLOSE_WITH
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
