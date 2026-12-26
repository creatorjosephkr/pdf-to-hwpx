!ifndef MUI_HEADERIMAGE_UNSTRETCH
  !define MUI_HEADERIMAGE_UNSTRETCH
!endif
!ifndef MUI_WELCOMEFINISHPAGE_BITMAP_NOSTRETCH
  !define MUI_WELCOMEFINISHPAGE_BITMAP_NOSTRETCH
!endif
!ifndef MUI_UNWELCOMEFINISHPAGE_BITMAP_NOSTRETCH
  !define MUI_UNWELCOMEFINISHPAGE_BITMAP_NOSTRETCH
!endif

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr SHCTX "${UNINSTKEY}" "DisplayName" "한글담"

  ; Remove default English shortcuts across both current and all-user contexts
  SetShellVarContext current
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  Delete "$DESKTOP\Hangeuldam.lnk"
  Delete "$DESKTOP\${MAINBINARYNAME}.lnk"
  Delete "$DESKTOP\PDF 얼개.lnk"
  Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Delete "$SMPROGRAMS\Hangeuldam.lnk"
  Delete "$SMPROGRAMS\${MAINBINARYNAME}.lnk"
  Delete "$SMPROGRAMS\PDF 얼개.lnk"
  RMDir /r "$SMPROGRAMS\${PRODUCTNAME}"
  RMDir /r "$SMPROGRAMS\Hangeuldam"

  CreateShortCut "$DESKTOP\한글담.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0
  CreateShortCut "$SMPROGRAMS\한글담.lnk" "$INSTDIR\${MAINBINARYNAME}.exe" "" "$INSTDIR\${MAINBINARYNAME}.exe" 0

  SetShellVarContext all
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  Delete "$DESKTOP\Hangeuldam.lnk"
  Delete "$DESKTOP\${MAINBINARYNAME}.lnk"
  Delete "$DESKTOP\PDF 얼개.lnk"
  Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Delete "$SMPROGRAMS\Hangeuldam.lnk"
  Delete "$SMPROGRAMS\${MAINBINARYNAME}.lnk"
  Delete "$SMPROGRAMS\PDF 얼개.lnk"
  RMDir /r "$SMPROGRAMS\${PRODUCTNAME}"
  RMDir /r "$SMPROGRAMS\Hangeuldam"
  SetShellVarContext current
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  SetShellVarContext current
  Delete "$DESKTOP\한글담.lnk"
  Delete "$SMPROGRAMS\한글담.lnk"
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Delete "$DESKTOP\Hangeuldam.lnk"
  Delete "$SMPROGRAMS\Hangeuldam.lnk"
  Delete "$DESKTOP\PDF 얼개.lnk"
  Delete "$SMPROGRAMS\PDF 얼개.lnk"
  SetShellVarContext all
  Delete "$DESKTOP\한글담.lnk"
  Delete "$SMPROGRAMS\한글담.lnk"
  Delete "$DESKTOP\${PRODUCTNAME}.lnk"
  Delete "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  Delete "$DESKTOP\Hangeuldam.lnk"
  Delete "$SMPROGRAMS\Hangeuldam.lnk"
  Delete "$DESKTOP\PDF 얼개.lnk"
  Delete "$SMPROGRAMS\PDF 얼개.lnk"
  SetShellVarContext current
!macroend
