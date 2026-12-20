; Kubiro Windows installer additions (electron-builder picks this file up from buildResources: electron/).
;
; When Kubiro is already installed and the installer is started by hand (downloaded and run again), the first page
; asks one thing: update (recommended) or uninstall.
;   - Update: the install mode ("only for me" / "all users") and folder of the existing installation are kept
;     without asking, and Kubiro starts by itself at the end (no "Run Kubiro" finish page), the same as an update
;     from inside the app. (The installer has no folder page: a fresh install goes to the standard folder, an
;     update keeps the folder of the existing installation.)
;   - Uninstall: the existing uninstaller is started and this installer closes.
; A fresh install keeps the normal pages. Silent runs (the in-app updater) never show any page.

!include nsDialogs.nsh
!include LogicLib.nsh

!macro customWelcomePage
  Var kubiroExisting      ; "1" when Kubiro is already installed for this user or for all users
  Var kubiroUpdate        ; "1" when the user chose to update the existing installation
  Var kubiroRoot          ; HKCU or HKLM of the existing installation
  Var kubiroOldVersion
  Var kubiroOldFolder
  Var kubiroRadioUpdate
  Var kubiroRadioRemove

  Page custom kubiroExistingPre kubiroExistingLeave

  Function kubiroExistingPre
    StrCpy $kubiroUpdate "0"
    StrCpy $kubiroExisting "0"
    ${If} $hasPerUserInstallation == "1"
      StrCpy $kubiroExisting "1"
      StrCpy $kubiroRoot "HKCU"
      StrCpy $kubiroOldFolder $perUserInstallationFolder
      ReadRegStr $kubiroOldVersion HKCU "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${ElseIf} $hasPerMachineInstallation == "1"
      StrCpy $kubiroExisting "1"
      StrCpy $kubiroRoot "HKLM"
      StrCpy $kubiroOldFolder $perMachineInstallationFolder
      ReadRegStr $kubiroOldVersion HKLM "${UNINSTALL_REGISTRY_KEY}" DisplayVersion
    ${EndIf}

    ${If} $kubiroExisting != "1"
      Abort ; fresh install: the normal pages follow
    ${EndIf}
    ${If} ${isUpdated}
      StrCpy $kubiroUpdate "1"
      Abort
    ${EndIf}
    ${If} ${UAC_IsInnerInstance}
      ; the elevated copy that updates an installation for all users: the choice was made before elevating
      StrCpy $kubiroUpdate "1"
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Kubiro is already installed" "Update it, or remove it from this computer."
    nsDialogs::Create 1018
    Pop $0
    ${If} $kubiroOldVersion == ""
      StrCpy $kubiroOldVersion "an earlier version"
    ${EndIf}
    ${NSD_CreateLabel} 0u 0u 300u 28u "Kubiro $kubiroOldVersion is installed in$\r$\n$kubiroOldFolder"
    Pop $0
    ${NSD_CreateRadioButton} 10u 40u 290u 14u "Update to Kubiro ${VERSION} (recommended)"
    Pop $kubiroRadioUpdate
    ${NSD_CreateLabel} 22u 55u 280u 20u "Your settings and files are kept. Kubiro starts by itself when it is done."
    Pop $0
    ${NSD_CreateRadioButton} 10u 82u 290u 14u "Uninstall Kubiro"
    Pop $kubiroRadioRemove
    ${NSD_CreateLabel} 22u 97u 280u 20u "Removes the app from this computer. Your models and files are not touched."
    Pop $0
    ${NSD_Check} $kubiroRadioUpdate
    nsDialogs::Show
  FunctionEnd

  Function kubiroExistingLeave
    ${NSD_GetState} $kubiroRadioRemove $0
    ${If} $0 == ${BST_CHECKED}
      ${If} $kubiroRoot == "HKLM"
        ReadRegStr $1 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
      ${Else}
        ReadRegStr $1 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
      ${EndIf}
      ${If} $1 == ""
        MessageBox MB_ICONSTOP|MB_OK "The uninstaller of the installed Kubiro was not found. Remove Kubiro in Windows Settings > Apps."
        Abort
      ${EndIf}
      HideWindow
      ExecWait $1
      Quit
    ${EndIf}
    StrCpy $kubiroUpdate "1"
  FunctionEnd

!macroend

; install mode ("only for me" / "all users") of an update: the same as the existing installation, without asking
!macro customInstallMode
  !ifndef BUILD_UNINSTALLER
    ${If} $kubiroUpdate == "1"
      ${If} $hasPerUserInstallation == "1"
        StrCpy $isForceCurrentInstall "1"
      ${ElseIf} $hasPerMachineInstallation == "1"
        StrCpy $isForceMachineInstall "1"
      ${EndIf}
    ${EndIf}
  !endif
!macroend

; finish page: an update starts Kubiro and closes; a fresh install keeps the "Run Kubiro" choice
!macro customFinishPage
  Function kubiroStartApp
    ${If} ${isUpdated}
      StrCpy $1 "--updated"
    ${Else}
      StrCpy $1 ""
    ${EndIf}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  Function kubiroFinishPre
    ${If} $kubiroUpdate == "1"
      HideWindow
      Call kubiroStartApp
      Abort ; no finish page
    ${EndIf}
  FunctionEnd

  !define MUI_PAGE_CUSTOMFUNCTION_PRE kubiroFinishPre
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_FUNCTION kubiroStartApp
  !insertmacro MUI_PAGE_FINISH
!macroend
