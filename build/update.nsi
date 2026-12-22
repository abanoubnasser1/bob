; Bob & Noga - small update .exe (built by scripts/make-update.js, not by electron-builder).
; Finds the installed app, closes it, swaps the app files (src / assets / package.json ...) and starts it again.
; Settings, keys and passwords live in %APPDATA%\BobNoga and are never touched.
; Defines passed in by make-update.js: VERSION, STAGE (folder with the new files), OUTFILE, ICON, FULL (1 = node_modules too)
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel user
Name "Bob & Noga ${VERSION}"
Caption "Bob & Noga - تحديث ${VERSION}"
OutFile "${OUTFILE}"
Icon "${ICON}"
SilentInstall silent
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Bob & Noga"
VIAddVersionKey "FileDescription" "Bob & Noga update ${VERSION}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Bob & Noga"

!define EXE "Bob & Noga.exe"
!define UNINST "Software\Microsoft\Windows\CurrentVersion\Uninstall"

Var dir
Var key
Var i

Section
  ; 1. where is it installed? (the installer records it under Uninstall; the folder can be changed at install time)
  StrCpy $i 0
  find_loop:
    EnumRegKey $key HKCU "${UNINST}" $i
    StrCmp $key "" find_default
    IntOp $i $i + 1
    ReadRegStr $0 HKCU "${UNINST}\$key" "DisplayName"
    StrCmp $0 "Bob & Noga" 0 find_loop
    ReadRegStr $dir HKCU "${UNINST}\$key" "InstallLocation"
    IfFileExists "$dir\${EXE}" found
    Goto find_loop
  find_default:
    StrCpy $key ""
    StrCpy $dir "$LOCALAPPDATA\Programs\Bob & Noga"
    IfFileExists "$dir\${EXE}" found
    StrCpy $dir "$LOCALAPPDATA\Programs\bob"
    IfFileExists "$dir\${EXE}" found
    MessageBox MB_ICONEXCLAMATION|MB_OK "مش لاقي بوب / نوجا متسطبين على الجهاز ده.$\r$\nسطّب الأول بملف Bob-Noga-Setup وبعدين شغّل التحديث."
    Abort
  found:

  ; 2. close it (and wait until Windows lets go of the files)
  nsExec::Exec 'taskkill /F /T /IM "${EXE}"'
  Pop $0
  Sleep 1500

  ; 3. swap the app files. Old src/assets go first so deleted files don't linger.
  ClearErrors
  RMDir /r "$dir\resources\app\src"
  RMDir /r "$dir\resources\app\assets"
  !if ${FULL} == 1
    RMDir /r "$dir\resources\app\node_modules"
  !endif
  SetOverwrite on
  SetOutPath "$dir\resources\app"
  File /r "${STAGE}\*.*"
  IfErrors 0 copied
    MessageBox MB_ICONSTOP|MB_OK "حصلت مشكلة وأنا بنسخ الملفات. اقفل البرنامج من جنب الساعة وجرّب التحديث تاني."
    Abort
  copied:

  ; 4. the version shown in "Apps & features"
  StrCmp $key "" +2
    WriteRegStr HKCU "${UNINST}\$key" "DisplayVersion" "${VERSION}"

  ; 5. start it again
  SetOutPath "$dir"
  Exec '"$dir\${EXE}"'
  MessageBox MB_ICONINFORMATION|MB_OK "تمام ✓ اتحدّث للنسخة ${VERSION}"
SectionEnd
