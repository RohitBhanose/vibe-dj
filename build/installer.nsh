; "VIBE DJ Setup 1.0.0.exe" /files-only=C:\some\folder
; unpacks the app into that folder and stops: no shortcuts and nothing in the registry.
; scripts/check-installed.mjs uses it to try the real payload of the installer without changing the computer.
!macro customInit
  ${StdUtils.GetParameter} $R8 "files-only" ""
  ${if} $R8 != ""
    SetSilent silent
    InitPluginsDir
    SetCompress off
    File "/oname=$PLUGINSDIR\files-only.7z" "${APP_64}"
    !ifdef COMPRESS
      SetCompress "${COMPRESS}"
    !else
      SetCompress auto
    !endif
    CreateDirectory "$R8"
    SetOutPath "$R8"
    Nsis7z::Extract "$PLUGINSDIR\files-only.7z"
    SetOutPath "$PLUGINSDIR"
    ${if} ${FileExists} "$R8\${APP_EXECUTABLE_FILENAME}"
      SetErrorLevel 0
    ${else}
      SetErrorLevel 3
    ${endif}
    Quit
  ${endif}
!macroend
