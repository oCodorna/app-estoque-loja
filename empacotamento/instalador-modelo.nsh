; Arquivo à parte porque uma macro não pode definir outra. O programa já está na pasta: do modelo, só falta o desinstalador.
!macroundef installApplicationFiles
!macro installApplicationFiles
  SetOutPath $INSTDIR
  File "/oname=${UNINSTALL_FILENAME}" "${UNINSTALLER_OUT_FILE}"
!macroend
