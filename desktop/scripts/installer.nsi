; RclipGUI self-contained per-user installer. No online bootstrapper.
Unicode true
!include "MUI2.nsh"
!include "LogicLib.nsh"
!ifndef VERSION
  !error "VERSION is required"
!endif
!ifndef STAGE
  !error "STAGE is required"
!endif
!ifndef OUTPUT
  !error "OUTPUT is required"
!endif

Name "RclipGUI ${VERSION}"
OutFile "${OUTPUT}"
InstallDir "$LOCALAPPDATA\Programs\RclipGUI"
RequestExecutionLevel user
SetShellVarContext current
SetCompressor /SOLID lzma
ShowInstDetails show
ShowUninstDetails show
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "RclipGUI"
VIAddVersionKey "FileDescription" "RclipGUI offline installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "RclipGUI contributors; rclip by Yurij Mikhalevich and contributors"

!define MUI_ABORTWARNING
!define MUI_ICON "..\src-tauri\icons\icon.ico"
!define MUI_UNICON "..\src-tauri\icons\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\RclipGUI-app.exe"
!define MUI_FINISHPAGE_RUN_TEXT "RclipGUI"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"
!insertmacro MUI_LANGUAGE "English"

LangString CloseApp ${LANG_FRENCH} "Fermez RclipGUI et rclip avant de poursuivre, notamment en cas de mise à jour."
LangString CloseApp ${LANG_ENGLISH} "Close RclipGUI and rclip before continuing, especially when updating."
LangString InstallFailed ${LANG_FRENCH} "Installation incomplète. Fermez RclipGUI et relancez le programme d'installation."
LangString InstallFailed ${LANG_ENGLISH} "Installation incomplete. Close RclipGUI and run the installer again."

Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\RclipGUI"
  IfSilent +2
    MessageBox MB_OKCANCEL|MB_ICONINFORMATION "$(CloseApp)" IDOK +2
    Abort
FunctionEnd

Section "RclipGUI" SEC_APP
  SetOutPath "$INSTDIR"
  SetOverwrite on
  ClearErrors
  File /r "${STAGE}\*"
  IfErrors fail
  ; Required for the fixed WebView2 sandbox on Windows 10.
  ExecWait '"$SYSDIR\icacls.exe" "$INSTDIR\webview2" /grant "*S-1-15-2-2:(OI)(CI)(RX)" "*S-1-15-2-1:(OI)(CI)(RX)" /T /Q' $0
  IfErrors fail
  StrCmp $0 "0" 0 fail
  ClearErrors
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors fail
  CreateDirectory "$SMPROGRAMS\RclipGUI"
  CreateShortcut "$SMPROGRAMS\RclipGUI\RclipGUI.lnk" "$INSTDIR\RclipGUI-app.exe"
  CreateShortcut "$SMPROGRAMS\RclipGUI\Uninstall.lnk" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "DisplayName" "RclipGUI"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "Publisher" "RclipGUI contributors"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "DisplayIcon" "$INSTDIR\RclipGUI-app.exe"
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI" "NoRepair" 1
  Goto done
  fail:
    SetErrorLevel 1
    MessageBox MB_ICONSTOP "$(InstallFailed)" /SD IDOK
    Abort
  done:
SectionEnd

Function un.onInit
  ; Never recursively remove a user-selected arbitrary folder.
  StrCmp $INSTDIR "$LOCALAPPDATA\Programs\RclipGUI" +2
    Abort
FunctionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\RclipGUI\RclipGUI.lnk"
  Delete "$SMPROGRAMS\RclipGUI\Uninstall.lnk"
  RMDir "$SMPROGRAMS\RclipGUI"
  Delete "$INSTDIR\RclipGUI-app.exe"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\*.dll"
  RMDir /r "$INSTDIR\payload"
  RMDir /r "$INSTDIR\webview2"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\RclipGUI"
  ; Deliberately keep indexes, preferences, and portable cache in the user's profile.
SectionEnd
