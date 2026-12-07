!macro customInstall
  Exec '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "$INSTDIR\resources\install-zh-ocr.ps1"'
!macroend

; Safe in-place cleanup for updates on any drive (C:/D:/E:).
; Avoids electron-builder's default cross-drive Rename ($INSTDIR -> C:\Temp\$PLUGINSDIR\old-install)
; which fails with error code 2 on non-C: drives, and preserves $INSTDIR\data (offline cache & logs).
!macro customRemoveFiles
  SetOutPath $TEMP
  ${if} ${isUpdated}
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
    RMDir /r "$INSTDIR\swiftshader"
    Delete "$INSTDIR\*.exe"
    Delete "$INSTDIR\*.dll"
    Delete "$INSTDIR\*.pak"
    Delete "$INSTDIR\*.bin"
    Delete "$INSTDIR\*.dat"
    Delete "$INSTDIR\*.json"
    Delete "$INSTDIR\*.txt"
    Delete "$INSTDIR\*.html"
    Delete "$INSTDIR\*.ico"
    ClearErrors
  ${else}
    RMDir /r "$INSTDIR"
    ClearErrors
  ${endif}
!macroend

; Gracefully recover when upgrading from older versions (<= v1.10.0) installed on D:/E: drives
; whose previous uninstaller exits with code 2 due to cross-drive Rename.
!macro customUnInstallCheck
  ${if} $R0 != 0
    DetailPrint "Previous uninstaller returned $R0; performing safe in-place cleanup while preserving data."
    ClearErrors
    RMDir /r "$INSTDIR\resources"
    RMDir /r "$INSTDIR\locales"
    RMDir /r "$INSTDIR\swiftshader"
    Delete "$INSTDIR\*.dll"
    Delete "$INSTDIR\*.pak"
    Delete "$INSTDIR\*.bin"
    Delete "$INSTDIR\*.dat"
    Delete "$INSTDIR\HexWing.exe"
    ClearErrors
  ${endif}
!macroend

!macro customUnInstallCheckCurrentUser
  !insertmacro customUnInstallCheck
!macroend
