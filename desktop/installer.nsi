; 陶笛谱坊 安装程序（NSIS 3 / Unicode）
; 采用“直接用 Nsis7z 解压到安装目录”的方式，绕开 electron-builder 默认模板中
; 先解到临时目录再 CopyFiles 的步骤（在部分 Windows 11 版本上会失败）。
Unicode true
!include "MUI2.nsh"

!ifndef PROJECT_DIR
  !define PROJECT_DIR "X:"
!endif
!ifndef APP_ARCHIVE
  !define APP_ARCHIVE "Y:\installer-app64.7z"
!endif
!ifndef PLUGIN_DIR
  !define PLUGIN_DIR "Y:\electron-builder-cache\nsis-resources-3.4.1\nsis-resources-3.4.1-2jx2y\plugins\x86-unicode"
!endif
!ifndef OUT_FILE
  !define OUT_FILE "Y:\custom_installer.exe"
!endif

!define APP_NAME "陶笛谱坊"
!define APP_EXE "Taodipufang.exe"
!define APP_VERSION "1.0.0"
!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\陶笛谱坊"
!define SETTINGS_KEY "Software\陶笛谱坊"

!addplugindir /x86-unicode "${PLUGIN_DIR}"

Name "${APP_NAME} ${APP_VERSION}"
Caption "${APP_NAME} ${APP_VERSION} 安装"
BrandingText "陶笛谱坊 · 简谱 → 十二孔陶笛谱"
OutFile "${OUT_FILE}"
; 安装目录末级用 ASCII 名；快捷方式、显示名和窗口仍是「陶笛谱坊」。
InstallDir "$LOCALAPPDATA\Programs\Taodipufang"
InstallDirRegKey HKCU "${SETTINGS_KEY}" "InstallDir"
RequestExecutionLevel user
ShowInstDetails show
ShowUnInstDetails show
VIProductVersion "1.0.0.0"
VIAddVersionKey "ProductName" "${APP_NAME}"
VIAddVersionKey "FileDescription" "${APP_NAME} 安装程序"
VIAddVersionKey "FileVersion" "${APP_VERSION}"
VIAddVersionKey "LegalCopyright" "陶笛谱坊"

!define MUI_ICON "${PROJECT_DIR}\desktop\assets\icon.ico"
!define MUI_UNICON "${PROJECT_DIR}\desktop\assets\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "启动陶笛谱坊"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"

Function .onInit
  SetShellVarContext current
FunctionEnd

Section "安装 ${APP_NAME}" SecInstall
  ; 升级/重装时如果旧版还在运行，先关闭它再覆盖 app.asar；否则 Windows 会锁住文件，造成半更新。
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 install_app_running install_no_running
install_app_running:
  MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "陶笛谱坊正在运行。$\r$\n点击「确定」自动关闭它并继续安装（已自动保存的草稿不会丢失）；点击「取消」退出安装。" /SD IDOK IDOK install_close_app IDCANCEL install_cancel
install_cancel:
  Abort "安装已取消"
install_close_app:
  nsProcess::_CloseProcess "${APP_EXE}"
  Pop $R0
  Sleep 900
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 install_force_close install_no_running
install_force_close:
  nsProcess::_KillProcess "${APP_EXE}"
  Pop $R0
  Sleep 700
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 install_still_running install_no_running
install_still_running:
  MessageBox MB_ICONSTOP "无法关闭正在运行的陶笛谱坊，请手动关闭后再运行安装程序。" /SD IDOK
  Abort "请先关闭陶笛谱坊"
install_no_running:

  SetShellVarContext current
  InitPluginsDir
  SetOutPath "$INSTDIR"
  SetCompress off
  File /oname=$PLUGINSDIR\app.7z "${APP_ARCHIVE}"
  SetCompress auto

  ; Nsis7z 直接解压到当前输出目录（$INSTDIR），不再经 7z-out 临时目录做二次搬运。
  Nsis7z::Extract "$PLUGINSDIR\app.7z"

  ; 成功检查：主程序没解出来就明确报错，不再静默当作安装完成。
  IfFileExists "$INSTDIR\${APP_EXE}" files_ok
    MessageBox MB_ICONSTOP "安装失败：程序文件没有写入 $INSTDIR。$\r$\n$\r$\n请确认磁盘空间足够，关闭正在运行的陶笛谱坊后重试；也可以先解压免安装完整版 zip 使用。" /SD IDOK
    Abort "文件写入失败"
files_ok:

  WriteUninstaller "$INSTDIR\Uninstall.exe"
  WriteRegStr HKCU "${SETTINGS_KEY}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${APP_NAME}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "陶笛谱坊"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${APP_EXE}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1

  CreateDirectory "$SMPROGRAMS\陶笛谱坊"
  CreateShortCut "$SMPROGRAMS\陶笛谱坊\陶笛谱坊.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortCut "$SMPROGRAMS\陶笛谱坊\卸载 陶笛谱坊.lnk" "$INSTDIR\Uninstall.exe"
  CreateShortCut "$DESKTOP\陶笛谱坊.lnk" "$INSTDIR\${APP_EXE}"

  ; 刷新资源管理器图标/关联
  System::Call 'shell32::SHChangeNotify(i 0x8000000, i 0, p 0, p 0)'
SectionEnd

Section "Uninstall"
  ; 卸载前关闭正在运行的陶笛谱坊，确保程序文件可以完整删除。
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 un_app_running un_no_running
un_app_running:
  MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "陶笛谱坊正在运行。$\r$\n点击「确定」自动关闭它并继续卸载；点击「取消」退出卸载。" /SD IDOK IDOK un_close_app IDCANCEL un_cancel
un_cancel:
  Abort "卸载已取消"
un_close_app:
  nsProcess::_CloseProcess "${APP_EXE}"
  Pop $R0
  Sleep 900
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 un_force_close un_no_running
un_force_close:
  nsProcess::_KillProcess "${APP_EXE}"
  Pop $R0
  Sleep 700
  nsProcess::_FindProcess "${APP_EXE}"
  Pop $R0
  StrCmp $R0 0 un_still_running un_no_running
un_still_running:
  MessageBox MB_ICONSTOP "无法关闭正在运行的陶笛谱坊，请手动关闭后再卸载。" /SD IDOK
  Abort "请先关闭陶笛谱坊"
un_no_running:

  SetShellVarContext current
  Delete "$DESKTOP\陶笛谱坊.lnk"
  RMDir /r "$SMPROGRAMS\陶笛谱坊"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  DeleteRegKey HKCU "${SETTINGS_KEY}"
  ; 保留 %APPDATA%\JianpuOcarina 用户数据；需要彻底清理时由用户自行删除。
  RMDir /r "$INSTDIR"
SectionEnd
