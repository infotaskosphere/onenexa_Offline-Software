; OneNexa's setup wizard: Welcome, choose the folder, choose what to set up, install, Finish.
; Updates from inside OneNexa run silently and skip all of it, keeping the choices made here.

!macro customInstallMode
  ; always for the person installing: no administrator password needed
  StrCpy $isForceCurrentInstall "1"
!macroend

!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh
  Var OptDesktop
  Var OptStartup
  Var WantDesktop
  Var WantStartup

  !macro customWelcomePage
    !insertmacro skipPageIfUpdated
    !define MUI_WELCOMEPAGE_TITLE "Welcome to OneNexa Setup"
    !define MUI_WELCOMEPAGE_TEXT "This installs OneNexa on your computer:$\r$\n$\r$\n  •  OneNexa software$\r$\n  •  OneNexa desktop agent (DSC, Documents Depot, alerts)$\r$\n$\r$\nOne installation is all this computer needs.$\r$\n$\r$\nClick Next to continue."
    !insertmacro MUI_PAGE_WELCOME
  !macroend

  !macro customPageAfterChangeDir
    Page custom OptionsShow OptionsLeave

    Function OptionsShow
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "Choose what to set up" "Then click Install."
      nsDialogs::Create 1018
      Pop $0
      ${NSD_CreateLabel} 0 0 100% 10u "Programs to install"
      Pop $0
      ${NSD_CreateCheckbox} 8u 14u 95% 11u "OneNexa software (required)"
      Pop $0
      ${NSD_Check} $0
      EnableWindow $0 0
      ${NSD_CreateCheckbox} 8u 28u 95% 11u "OneNexa desktop agent: DSC, Documents Depot, alerts (included)"
      Pop $0
      ${NSD_Check} $0
      EnableWindow $0 0
      ${NSD_CreateLabel} 0 52u 100% 10u "Options"
      Pop $0
      ${NSD_CreateCheckbox} 8u 66u 95% 11u "Create a desktop icon"
      Pop $OptDesktop
      ${NSD_CreateCheckbox} 8u 80u 95% 11u "Start OneNexa when Windows starts (recommended for the agent)"
      Pop $OptStartup
      ${If} $WantDesktop != "0"
        ${NSD_Check} $OptDesktop
      ${EndIf}
      ReadRegDWORD $0 HKCU "Software\OneNexa" "StartWithWindows"
      ${If} ${Errors}
        StrCpy $0 1
        ClearErrors
      ${EndIf}
      ${If} $WantStartup != ""
        StrCpy $0 $WantStartup
      ${EndIf}
      ${If} $0 != 0
        ${NSD_Check} $OptStartup
      ${EndIf}
      nsDialogs::Show
    FunctionEnd

    Function OptionsLeave
      ${NSD_GetState} $OptDesktop $WantDesktop
      ${NSD_GetState} $OptStartup $WantStartup
    FunctionEnd
  !macroend

  !macro customInstall
    ; $Want… stay empty on a silent install (an update), which leaves the earlier choices alone
    ${If} $WantDesktop == "0"
      WinShell::UninstShortcut "$newDesktopLink"
      Delete "$newDesktopLink"
    ${EndIf}
    ${If} $WantStartup != ""
      WriteRegDWORD HKCU "Software\OneNexa" "StartWithWindows" $WantStartup
    ${EndIf}
  !macroend
!endif

!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegKey HKCU "Software\OneNexa"
  ${endIf}
!macroend
