; Hook NSIS r-drive.
; Dijalankan installer setelah pemasangan selesai, saat installer sudah elevated.
; Instalasi senyap (/S) melewati pertanyaan ini supaya tidak mengubah layanan tanpa izin.

!macro NSIS_HOOK_POSTINSTALL
  IfSilent rdrive_skip_webclient
  MessageBox MB_YESNO|MB_ICONQUESTION "Nyalakan layanan WebDAV Windows (WebClient) dan setel otomatis? r-drive membutuhkannya untuk memasang drive jaringan." IDNO rdrive_skip_webclient
  nsExec::ExecToLog 'sc.exe config WebClient start= auto'
  nsExec::ExecToLog 'net.exe start WebClient'
  rdrive_skip_webclient:
!macroend
