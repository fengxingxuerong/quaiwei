; QuAiWei Windows 安装包（NSIS 3 / MUI2）
; 由 scripts/make-installer.mjs 调用：
;   makensis /DPAYLOAD_DIR=<裁剪后的 QuAiWei-win32-x64 目录> /DAPP_VERSION=0.9.105 /DOUTFILE=<输出版exe> installer.nsi
; 特点：按当前用户安装（无需管理员/UAC），带开始菜单与桌面快捷方式、卸载器、控制面板「应用和功能」条目。

Unicode True

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "LogicLib.nsh"

!ifndef APP_VERSION
  !define APP_VERSION "0.0.0"
!endif
!ifndef PAYLOAD_DIR
  !error "PAYLOAD_DIR 未定义：请通过 /DPAYLOAD_DIR=<目录> 传入裁剪后的产物目录"
!endif
!ifndef OUTFILE
  !define OUTFILE "..\electron-dist\QuAiWei-Setup.exe"
!endif
!ifndef ICON_FILE
  !define ICON_FILE "icon.ico"
!endif

!define APP_NAME "趣AI味 QuAiWei"
!define APP_EXE "QuAiWei.exe"
!define APP_PUBLISHER "飞行雪绒"
!define APP_REG_KEY "Software\QuAiWei"
!define APP_UNINST_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\QuAiWei"

; v0.9.108：安装包 exe 的版本资源（文件属性 / 任务管理器 / 安全提示更正规）
VIProductVersion "${APP_VERSION}.0"
VIFileVersion "${APP_VERSION}.0"
VIAddVersionKey /LANG=2052 "ProductName" "${APP_NAME}"
VIAddVersionKey /LANG=2052 "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey /LANG=2052 "CompanyName" "${APP_PUBLISHER}"
VIAddVersionKey /LANG=2052 "LegalCopyright" "Copyright © 2026 ${APP_PUBLISHER}"
VIAddVersionKey /LANG=2052 "FileVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "ProductVersion" "${APP_VERSION}"
VIAddVersionKey /LANG=2052 "OriginalFilename" "QuAiWei-Setup-v${APP_VERSION}.exe"

Name "${APP_NAME}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\QuAiWei"
InstallDirRegKey HKCU "${APP_REG_KEY}" "InstallDir"
RequestExecutionLevel user
ShowInstDetails show
ShowUninstDetails show
SetCompressor /SOLID lzma
SetCompressorDictSize 64

!define MUI_ABORTWARNING
!define MUI_ICON "${ICON_FILE}"
!define MUI_UNICON "${ICON_FILE}"

!define MUI_WELCOMEPAGE_TITLE "安装 ${APP_NAME}"
!define MUI_WELCOMEPAGE_TEXT "将把 趣AI味 QuAiWei v${APP_VERSION} 安装到你的电脑。$\r$\n$\r$\n默认本地离线可用，不需要 API Key，也不会上传你的文本。$\r$\n$\r$\n安装位置默认在当前用户目录，不需要管理员权限。点击「下一步」继续。"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "立即运行 趣AI味 QuAiWei"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Section "趣AI味 QuAiWei（必需）" SecMain
  SectionIn RO

  ; 升级安装时先结束正在运行的旧实例，避免 QuAiWei.exe 被占用导致覆盖失败
  nsExec::ExecToLog 'taskkill /IM "${APP_EXE}" /F /T'
  Pop $0
  Sleep 300

  SetOutPath "$INSTDIR"
  File /r "${PAYLOAD_DIR}\*.*"

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\QuAiWei"
  CreateShortcut "$SMPROGRAMS\QuAiWei\趣AI味 QuAiWei.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0
  CreateShortcut "$SMPROGRAMS\QuAiWei\卸载 QuAiWei.lnk" "$INSTDIR\Uninstall.exe" "" "$INSTDIR\Uninstall.exe" 0
  CreateShortcut "$DESKTOP\趣AI味 QuAiWei.lnk" "$INSTDIR\${APP_EXE}" "" "$INSTDIR\${APP_EXE}" 0

  WriteRegStr HKCU "${APP_REG_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${APP_REG_KEY}" "Version" "${APP_VERSION}"

  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "Publisher" "${APP_PUBLISHER}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${APP_UNINST_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${APP_UNINST_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${APP_UNINST_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${APP_UNINST_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${APP_UNINST_KEY}" "EstimatedSize" $0
SectionEnd

Section "Uninstall"
  nsExec::ExecToLog 'taskkill /IM "${APP_EXE}" /F /T'
  Pop $0
  Sleep 300

  Delete "$DESKTOP\趣AI味 QuAiWei.lnk"
  Delete "$SMPROGRAMS\QuAiWei\趣AI味 QuAiWei.lnk"
  Delete "$SMPROGRAMS\QuAiWei\卸载 QuAiWei.lnk"
  RMDir "$SMPROGRAMS\QuAiWei"

  DeleteRegKey HKCU "${APP_UNINST_KEY}"
  DeleteRegKey HKCU "${APP_REG_KEY}"

  RMDir /r "$INSTDIR"
SectionEnd