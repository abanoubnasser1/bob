; Extra uninstall steps for Bob & Noga. The app makes its own shortcuts (named after the assistant you picked)
; and writes their paths to %APPDATA%\BobNoga\shortcuts.txt (UTF-16). Only those are deleted here, so a
; "Bob.lnk" that something else made (e.g. Bob running from the project folder) is never touched.
; Also removes the "start with Windows" entry. Settings in %APPDATA%\BobNoga are kept (they hold your
; keys/passwords - delete that folder yourself if you want them gone).
!macro customUnInstall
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
!macroend
