; Clean up the runtime history backup only when the user explicitly asks the
; uninstaller to delete application data. Normal upgrades keep the backup.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $DeleteAppDataCheckboxState = 1
    RMDir /r "$LOCALAPPDATA\uselessToolsBackup"
  ${EndIf}
!macroend
