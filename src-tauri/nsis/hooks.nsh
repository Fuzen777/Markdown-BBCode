!macro NSIS_HOOK_PREUNINSTALL
  ${IfNot} $UpdateMode = 1
    IfFileExists "$INSTDIR\Markdown BBCode.exe" 0 +2
      nsExec::Exec '"$INSTDIR\Markdown BBCode.exe" --remove-handlers'
  ${EndIf}
!macroend
