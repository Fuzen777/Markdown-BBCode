!macro NSIS_HOOK_PREUNINSTALL
  IfFileExists "$INSTDIR\Markdown BBCode.exe" 0 +2
    nsExec::Exec '"$INSTDIR\Markdown BBCode.exe" --remove-handlers'
!macroend
