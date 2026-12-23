; The installer in Bob's colours, and a last page that also offers the website.
; The pictures come from scripts/make-installer-art.py.
!include "WinMessages.nsh"
!define MUI_BGCOLOR "1D1A2E"
!define MUI_TEXTCOLOR "F4EFE6"
!define MUI_INSTFILESPAGE_COLORS "FFCB47 1D1A2E"
!define MUI_DIRECTORYPAGE_BGCOLOR "2A2640"
!define MUI_DIRECTORYPAGE_TEXTCOLOR "F4EFE6"

; Windows reads a single "&" in this small line as a shortcut key, so write it again with "&&".
!ifndef BUILD_UNINSTALLER
  !define MUI_CUSTOMFUNCTION_GUIINIT ShowBrandingText
  Function ShowBrandingText
    Push $0
    GetDlgItem $0 $HWNDPARENT 1028
    SendMessage $0 ${WM_SETTEXT} 0 "STR:Bob && Noga ${VERSION} "
    GetDlgItem $0 $HWNDPARENT 1256
    SendMessage $0 ${WM_SETTEXT} 0 "STR:Bob && Noga ${VERSION} "
    Pop $0
  FunctionEnd
!endif

!macro customFinishPage
  Function StartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd
  Function OpenWebsite
    ExecShell "open" "https://abanoubnasser.com/"
  FunctionEnd
  !define MUI_FINISHPAGE_TITLE "They're moving in"
  !define MUI_FINISHPAGE_TEXT "Next, pick Bob or Noga and tell them your name.$\r$\n$\r$\nI'm Abanoub Nasser, and I made them. There are more free tools on my website, along with my design work."
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Start Bob && Noga"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !define MUI_FINISHPAGE_SHOWREADME
  !define MUI_FINISHPAGE_SHOWREADME_TEXT "Visit abanoubnasser.com"
  !define MUI_FINISHPAGE_SHOWREADME_FUNCTION "OpenWebsite"
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW FinishShow
  !insertmacro MUI_PAGE_FINISH
  ; Themed check boxes ignore the text colour and would be black on dark, so switch their theme off.
  Function FinishShow
    System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.Run, w " ", w " ")'
    System::Call 'uxtheme::SetWindowTheme(p $mui.FinishPage.ShowReadme, w " ", w " ")'
  FunctionEnd
!macroend

; Close a running Bob before touching his files. electron-builder's own check can miss him: its fallback goes
; through cmd, where the "&" in the program's name cuts the command in two. taskkill is called directly here.
!macro customCheckAppRunning
  ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
  ${if} $R0 == 0
    ${if} ${isUpdated}
      ; he's closing by himself, give him a moment
      StrCpy $R1 0
      ${do}
        ${ifThen} $R0 != 0 ${|} ${exitDo} ${|}
        Sleep 500
        IntOp $R1 $R1 + 1
        ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
      ${loopUntil} $R1 >= 10
    ${else}
      MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK +2
      Quit
    ${endIf}
    StrCpy $R1 0
    ${do}
      ${ifThen} $R0 != 0 ${|} ${exitDo} ${|}
      nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
      Pop $R0
      Sleep 500
      IntOp $R1 $R1 + 1
      ${nsProcess::FindProcess} "${APP_EXECUTABLE_FILENAME}" $R0
    ${loopUntil} $R1 >= 10
    ${if} $R0 == 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDOK
      SetErrorLevel 2
      Quit
    ${endIf}
  ${endIf}
!macroend

; Extra uninstall steps for Bob & Noga. The app makes its own shortcuts (named after the assistant you picked)
; and writes their paths to %APPDATA%\BobNoga\shortcuts.txt (UTF-16). Only those are deleted here, so a
; "Bob.lnk" that something else made (e.g. Bob running from the project folder) is never touched.
; Also removes the "start with Windows" entry. Settings in %APPDATA%\BobNoga are kept (they hold your
; keys/passwords - delete that folder yourself if you want them gone).
; Installing a new version runs the old uninstaller with --updated: nothing of this then.
!macro customUnInstall
  ${ifNot} ${isUpdated}
  ClearErrors
  FileOpen $0 "$APPDATA\BobNoga\shortcuts.txt" r
  IfErrors bobnoga_done
  bobnoga_loop:
    ClearErrors
    FileReadUTF16LE $0 $1
    IfErrors bobnoga_close
    ; drop the line break at the end
    StrCpy $2 $1 1 -1
    StrCmp $2 "$\n" 0 +2
    StrCpy $1 $1 -1
    StrCpy $2 $1 1 -1
    StrCmp $2 "$\r" 0 +2
    StrCpy $1 $1 -1
    StrCmp $1 "" bobnoga_loop
    ; only .lnk files
    StrCpy $2 $1 4 -4
    StrCmp $2 ".lnk" 0 bobnoga_loop
    Delete "$1"
    Goto bobnoga_loop
  bobnoga_close:
    FileClose $0
    Delete "$APPDATA\BobNoga\shortcuts.txt"
  bobnoga_done:
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "BobNoga"
  ${endIf}
!macroend
