# Muse Helper のセットアップ(Windows)
#
# PowerShell で次の1行を実行すると、このスクリプトを読み込んで動かします:
#   irm https://raw.githubusercontent.com/katabame/muse-helper/main/setup.ps1 | iex
#
# していること:
#   0. Windows Defender が動いていれば、インストールするフォルダを Defender の除外に加えるかを聞く(既定は加えない)
#      - 自動更新のページのスクリプト(updater.js)が Trojan:Win32/Fauppod.A!cl として誤って検疫されることがあるため
#      - 加えるときだけ、その1行を管理者として動かす(ユーザー アカウント制御の確認画面が出る)
#      - 加えたときは、zip のダウンロードと展開もそのフォルダの中で行う(一時フォルダで展開すると、そこで検疫されるため)
#   1. GitHub Releases から最新版の zip をダウンロードし、インストールするフォルダ(既定: ドキュメント\muse-helper)に展開する
#      - すでに Muse Helper が入っているフォルダなら上書きして更新する(新しい版にないファイルは消さない)
#      - git で管理しているフォルダ(.git がある)には書き込まない(git pull で更新してもらう)
#      - Muse Helper ではないファイルが入っているフォルダには書き込まない
#   2. 拡張機能のページ(chrome://extensions など)の URL をクリップボードに入れてブラウザを開き、アドレスバーに貼り付けてもらう
#      (ブラウザはコマンドラインで渡された chrome:// などの URL を開かないため)。開いたらフォルダのパスに入れ替える
#   3. 「パッケージ化されていない拡張機能を読み込む」までの手順を表示し、最後に muse.ai を開く
#
# 対応するブラウザ: Google Chrome・Microsoft Edge・Brave・Vivaldi・Opera(Chromium 系。見つかったものから選んでもらう)
#
# 管理者権限は Defender の除外を加えるときだけ使い、書き込むのは選んだフォルダと一時フォルダだけです。
# Windows PowerShell 5.1 でも動くように書いています(?? や三項演算子は使わない)。
# 表示する文字に、幅が環境で変わる記号(■ ○ × → — ≡ など。East Asian Width が A)を使わない。
# 5.1 のコンソールと Windows Terminal とで幅の数え方が食い違い、カーソルがずれて文字が重なったり二重になったりするため。
# irm | iex で読み込むと、exit で利用者の PowerShell ごと閉じてしまうため、全体を & { } で包み、途中でやめるときは return する。

& {
  $ErrorActionPreference = 'Stop'
  # 進捗の表示を出さない(5.1 だと非常に遅くなり、Windows Terminal では消えるときに画面が描き直されて、
  # 日本語の文字が重なったり二重になったりする)。スクリプトで書かれたモジュールの関数はここの設定を引き継がず
  # 全体の設定を見るので、動いている間は全体の設定もオフにし、最後に元へ戻す
  $ProgressPreference = 'SilentlyContinue'
  $SavedProgress = $global:ProgressPreference
  $global:ProgressPreference = 'SilentlyContinue'
  $Repo = 'katabame/muse-helper'
  $Headers = @{ 'User-Agent' = 'muse-helper-setup' }

  # ---------- 表示 ----------
  function Write-Step([string]$text) { Write-Host ''; Write-Host ">> $text" -ForegroundColor Cyan }
  function Write-Info([string]$text) { Write-Host "  $text" }
  function Write-Ok([string]$text) { Write-Host "  [OK] $text" -ForegroundColor Green }
  function Write-Warn([string]$text) { Write-Host "  ！ $text" -ForegroundColor Yellow }
  function Write-Fail([string]$text) { Write-Host ''; Write-Host "[エラー] $text" -ForegroundColor Red; Write-Host '' }

  # [y/N] / [Y/n] で聞く。Enter だけなら $default
  function Read-YesNo([string]$prompt, [bool]$default) {
    $hint = '[y/N]'
    if ($default) { $hint = '[Y/n]' }
    $ans = Read-Host "  $prompt $hint"
    if ($ans -match '^[yY]') { return $true }
    if ($ans -match '^[nN]') { return $false }
    return $default
  }

  # クリップボードに入れる。入れられたら $true
  function Set-ClipboardSafe([string]$text) {
    try { Set-Clipboard -Value $text; return $true } catch { return $false }
  }

  # ---------- ブラウザ ----------
  # 対応するブラウザ。Exe は App Paths(レジストリ)に登録される名前、
  # Paths は Program Files / Program Files (x86) / AppData\Local からの場所(上から順に探す)。
  # DevMode / Load は拡張機能のページ(日本語の表示)で押すところ
  $ChromeDevMode = '右上の「デベロッパー モード」をオンにする'
  $ChromeLoad = '左上に出る「パッケージ化されていない拡張機能を読み込む」を押す'
  $Browsers = @(
    @{ Name = 'Google Chrome'; Exe = 'chrome.exe'; Paths = @('Google\Chrome\Application\chrome.exe'); Url = 'chrome://extensions'
       DevMode = $ChromeDevMode; Load = $ChromeLoad },
    @{ Name = 'Microsoft Edge'; Exe = 'msedge.exe'; Paths = @('Microsoft\Edge\Application\msedge.exe'); Url = 'edge://extensions'
       DevMode = '左側の「開発者モード」をオンにする(左側が見えないときは左上のメニューのボタンから)'; Load = '上に出る「展開して読み込みます」を押す' },
    @{ Name = 'Brave'; Exe = 'brave.exe'; Paths = @('BraveSoftware\Brave-Browser\Application\brave.exe'); Url = 'brave://extensions'
       DevMode = $ChromeDevMode; Load = $ChromeLoad },
    @{ Name = 'Vivaldi'; Exe = 'vivaldi.exe'; Paths = @('Vivaldi\Application\vivaldi.exe'); Url = 'vivaldi://extensions'
       DevMode = $ChromeDevMode; Load = $ChromeLoad },
    # Opera は既定で AppData\Local\Programs\Opera に入る
    @{ Name = 'Opera'; Exe = 'opera.exe'; Paths = @('Programs\Opera\opera.exe', 'Programs\Opera\launcher.exe', 'Opera\opera.exe', 'Opera\launcher.exe'); Url = 'opera://extensions'
       DevMode = '右上の「開発者モード」をオンにする'; Load = '上に出る「パッケージ化されていない拡張機能を読み込む」を押す' }
  )

  # ブラウザの exe の場所。見つからなければ $null
  function Find-BrowserPath($b) {
    $candidates = @()
    foreach ($key in @('HKCU:', 'HKLM:')) {
      $p = Get-ItemProperty -Path "$key\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$($b.Exe)" -ErrorAction SilentlyContinue
      if ($p -and $p.'(default)') { $candidates += $p.'(default)'.Trim('"') }
    }
    # ProgramFiles(x86) は 32bit 版の Windows にはない
    foreach ($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
      if ($base) { foreach ($rel in $b.Paths) { $candidates += Join-Path $base $rel } }
    }
    foreach ($c in $candidates) { if ($c -and (Test-Path -LiteralPath $c)) { return $c } }
    return $null
  }

  # 入れるブラウザを決める(Path は exe の場所。見つからないまま続けるときは $null)。やめるときは $null を返す
  function Select-Browser {
    Write-Step 'ブラウザを確認しています'
    $found = @()
    foreach ($b in $Browsers) {
      $path = Find-BrowserPath $b
      if ($path) { $c = $b.Clone(); $c.Path = $path; $found += $c }
    }
    if ($found.Count -eq 0) {
      Write-Warn '対応するブラウザ(Google Chrome・Microsoft Edge・Brave・Vivaldi・Opera)が見つかりませんでした。'
      Write-Warn 'https://www.google.com/chrome/ などから入れてから、もう一度実行してください。'
      Write-Warn '(別の場所に入れている場合は、このまま続けられます。案内は Google Chrome の表示で出します)'
      if (-not (Read-YesNo '続けますか?' $false)) { return $null }
      $c = $Browsers[0].Clone(); $c.Path = $null
      return $c
    }
    $pick = $found[0]
    if ($found.Count -gt 1) {
      Write-Info 'どのブラウザに入れますか?'
      for ($i = 0; $i -lt $found.Count; $i++) { Write-Info "  $($i + 1). $($found[$i].Name)" }
      while ($true) {
        $answer = (Read-Host "  番号(Enter で 1. $($found[0].Name))").Trim()
        if (-not $answer) { $answer = '1' }
        $n = 0
        if ([int]::TryParse($answer, [ref]$n) -and $n -ge 1 -and $n -le $found.Count) { break }
        Write-Warn "1〜$($found.Count) の番号を入力してください。"
      }
      $pick = $found[$n - 1]
    }
    Write-Ok "$($pick.Name) に入れます"
    return $pick
  }

  # ---------- 最新版 ----------
  function Get-LatestTag {
    Write-Step '最新版を確認しています'
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers $Headers
    $tag = [string]$release.tag_name
    if ($tag -notmatch '^v\d+\.\d+\.\d+$') { throw "最新版の番号を読み取れませんでした($tag)。" }
    Write-Ok "最新版は $tag です"
    return $tag
  }

  # ---------- フォルダ ----------
  function Read-Manifest([string]$dir) {
    $m = Join-Path $dir 'manifest.json'
    if (-not (Test-Path -LiteralPath $m)) { return $null }
    try { return (Get-Content -LiteralPath $m -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
  }

  # 書き込んでよいフォルダか。'new'(ない・空)/ 'update'(Muse Helper が入っている)/ それ以外は書き込めない理由
  function Get-FolderState([string]$dir) {
    if (-not (Test-Path -LiteralPath $dir)) { return 'new' }
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return 'フォルダではなくファイルがあります。' }
    if (Test-Path -LiteralPath (Join-Path $dir '.git')) { return 'git で管理しているフォルダです。git pull で更新してください。' }
    if (@(Get-ChildItem -LiteralPath $dir -Force).Count -eq 0) { return 'new' }
    $m = Read-Manifest $dir
    if ($m -and $m.name -eq 'Muse Helper') { return 'update' }
    return 'Muse Helper ではないファイルが入っています。別のフォルダを指定してください。'
  }

  # インストールするフォルダを聞く。@{ Dir; Update }(Update は Muse Helper が入っているフォルダ)。やめるときは $null
  function Read-InstallFolder([string]$browserName, [string]$tag) {
    Write-Step 'インストールするフォルダを決めます'
    Write-Info "$browserName はこのフォルダから直接読み込むため、インストール後もフォルダは削除・移動しないでください。"
    $docs = [Environment]::GetFolderPath('MyDocuments')
    if (-not $docs) { $docs = $HOME }
    $default = Join-Path $docs 'muse-helper'
    while ($true) {
      $dir = (Read-Host "  フォルダ(Enter で $default)").Trim().Trim('"')
      if (-not $dir) { $dir = $default }
      $dir = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($dir))
      $state = Get-FolderState $dir
      if ($state -eq 'new' -or $state -eq 'update') { break }
      Write-Warn "$dir : $state"
    }
    if ($state -eq 'update') {
      $cur = Read-Manifest $dir
      Write-Info "すでに Muse Helper v$($cur.version) が入っています。$tag で上書きして更新します(設定や保存したデータはそのまま引き継がれます)。"
      if (-not (Read-YesNo '続けますか?' $true)) { return $null }
    }
    return @{ Dir = $dir; Update = ($state -eq 'update') }
  }

  # ---------- Windows Defender の除外 ----------
  # Defender がリアルタイム保護で動いているか(ほかのウイルス対策ソフトを使っているときなどは $false)
  function Test-DefenderActive {
    if (-not (Get-Command Add-MpPreference -ErrorAction SilentlyContinue)) { return $false }
    try {
      $st = Get-MpComputerStatus -ErrorAction Stop
      return [bool]($st.AntivirusEnabled -and $st.RealTimeProtectionEnabled)
    } catch { return $false }
  }

  # $dir を Defender の除外に加える。Add-MpPreference は管理者の権限が要るので、その1行だけを管理者として動かす。
  # 加えられたら $true(確認画面で「いいえ」を選んだ・権限がない・組織の設定で変えられないときは $false)
  function Add-DefenderExclusion([string]$dir) {
    $path = $dir.Replace("'", "''") # 単一引用符の中に入れる(パスに " は使えない)
    $cmd = "try { Add-MpPreference -ExclusionPath '$path' -ErrorAction Stop; exit 0 } catch { exit 1 }"
    try {
      $p = Start-Process -FilePath 'powershell.exe' -Verb RunAs -WindowStyle Hidden -Wait -PassThru `
        -ArgumentList "-NoProfile -ExecutionPolicy Bypass -Command `"$cmd`""
      return ($p.ExitCode -eq 0)
    } catch { return $false }
  }

  # 除外に加えるかを聞いて、加える。加えたら $true
  function Request-DefenderExclusion([string]$dir) {
    if (-not (Test-DefenderActive)) { return $false }
    Write-Step 'Windows Defender の除外'
    Write-Info '自動更新のページのスクリプト(updater.js)が、Windows Defender に Trojan:Win32/Fauppod.A!cl として'
    Write-Info '誤って検疫されることがあります。検疫されると、フォルダを指定した自動更新が使えなくなります。'
    Write-Info "インストールするフォルダ($dir)を Defender の除外に加えると、検疫されなくなります。"
    Write-Info 'そのかわり、このフォルダの中のファイルは Defender に調べられなくなります。'
    Write-Info '除外は「Windows セキュリティ」＞「ウイルスと脅威の防止」＞「ウイルスと脅威の防止の設定」＞'
    Write-Info '「除外の追加または削除」から、いつでも外せます。'
    Write-Info '加えるときは、管理者の確認画面(ユーザー アカウント制御)が出るので「はい」を押してください。'
    if (-not (Read-YesNo 'このフォルダを Defender の除外に加えますか?' $false)) {
      Write-Info '除外には加えません。検疫されたときの対処は次のページにあります:'
      Write-Info "https://github.com/$Repo#windows-defender-に検疫されたとき"
      return $false
    }
    if (Add-DefenderExclusion $dir) {
      Write-Ok '除外に加えました'
      return $true
    }
    Write-Warn '除外に加えられませんでした(確認画面で「いいえ」を選んだか、管理者の権限がないか、組織の設定で変えられないかのいずれかです)。'
    Write-Warn 'このまま続けます。検疫されたときは、上のページの手順で除外に加えてください。'
    return $false
  }

  # ---------- ダウンロードと展開 ----------
  # $tag の zip をダウンロードして $dir に展開する(manifest.json は最後に書く)。
  # $inDir: zip の置き場所と展開先を $dir の中にする(Defender の除外に加えたとき。一時フォルダだと、そこで検疫されるため)
  function Install-Release([string]$tag, [string]$dir, [bool]$inDir) {
    Write-Step "$tag をダウンロードしています"
    $base = [IO.Path]::GetTempPath()
    if ($inDir) {
      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
      $base = $dir
    }
    $tmp = Join-Path $base ('muse-helper-setup-' + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
      $zip = Join-Path $tmp 'muse-helper.zip'
      Invoke-WebRequest -Uri "https://codeload.github.com/$Repo/zip/refs/tags/$tag" -OutFile $zip -UseBasicParsing -Headers $Headers
      Write-Ok 'ダウンロードしました'

      Write-Step '展開しています'
      $out = Join-Path $tmp 'out'
      # Expand-Archive は進捗を出すので、.NET の ZipFile で展開する
      Add-Type -AssemblyName System.IO.Compression.FileSystem
      [IO.Compression.ZipFile]::ExtractToDirectory($zip, $out)
      # zip の中は muse-helper-1.2.3\ という1つのフォルダになっている
      $top = @(Get-ChildItem -LiteralPath $out -Directory)
      if ($top.Count -ne 1) { throw 'zip の中身が想定と違います。' }
      $src = $top[0].FullName
      $m = Read-Manifest $src
      if (-not $m -or $m.name -ne 'Muse Helper' -or $m.version -ne $tag.Substring(1)) { throw 'zip の中身が Muse Helper の目的の版ではありませんでした。' }

      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
      # manifest.json は最後に書く(途中の状態でブラウザに新しい版と判断されないように)
      Get-ChildItem -LiteralPath $src -Force | Where-Object { $_.Name -ne 'manifest.json' } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $dir -Recurse -Force
      }
      Copy-Item -LiteralPath (Join-Path $src 'manifest.json') -Destination $dir -Force
      Write-Ok "$dir に展開しました"
    } finally {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  # ---------- 仕上げ ----------
  # 上書きして更新したとき: 再読み込みの方法を案内する
  function Show-UpdateDone($browser, [string]$tag) {
    Write-Step '仕上げ'
    Write-Info "muse.ai のタブを表示すると、使用率バッジに「$tag に更新 - クリックで再読み込み」が出るので押してください。"
    Write-Info "出ないときは $($browser.Url) で Muse Helper の再読み込みボタン(丸い矢印)を押し、muse.ai のタブを再読み込みします。"
    Write-Host ''
    Write-Ok "Muse Helper を $tag に更新しました。"
    Write-Host ''
  }

  # 新しく入れたとき: 拡張機能のページを開いてもらい、フォルダを読み込む手順を案内して、最後に muse.ai を開く
  function Add-ToBrowser($browser, [string]$dir) {
    $bn = $browser.Name
    $url = $browser.Url
    Write-Step "$bn に読み込みます"
    # ブラウザはコマンドラインで渡された chrome:// などの URL を開かない(空のウィンドウになる)ため、
    # 拡張機能のページの URL をクリップボードに入れて、アドレスバーに貼り付けてもらう
    Write-Host ''
    Write-Host "  まず、$bn で拡張機能のページ($url)を開きます。" -ForegroundColor White
    if (Set-ClipboardSafe $url) {
      Write-Host "  $url をクリップボードにコピーしました。$bn のアドレスバーをクリックし、"
      Write-Host '  Ctrl+V で貼り付けて Enter を押してください。'
    } else {
      Write-Host "  $bn のアドレスバーに $url と入力して Enter を押してください。"
    }
    Write-Host ''
    if ($browser.Path) {
      Read-Host "  Enter を押すと $bn のウィンドウを開きます" | Out-Null
      try { Start-Process -FilePath $browser.Path } catch { Write-Warn "$bn を開けませんでした。自分で $bn を開いてください。" }
    }
    Write-Host ''
    Read-Host '  拡張機能のページが開いたら Enter を押してください' | Out-Null

    if (Set-ClipboardSafe $dir) { Write-Ok 'フォルダのパスをクリップボードにコピーしました' }
    else { Write-Warn "クリップボードにコピーできませんでした。フォルダは $dir です" }

    Write-Host ''
    Write-Host '  拡張機能のページで、次の順に操作してください:' -ForegroundColor White
    Write-Host ''
    Write-Host "   1. $($browser.DevMode)"
    Write-Host "   2. $($browser.Load)"
    Write-Host '   3. フォルダを選ぶ画面で、下の「フォルダー:」の欄をクリックし、Ctrl+V で貼り付けて'
    Write-Host '      「フォルダーの選択」を押す'
    Write-Host "      (貼り付けるパス: $dir)" -ForegroundColor DarkGray
    Write-Host '   4. 一覧に「Muse Helper」が出れば完了です'

    Write-Host ''
    Read-Host '  「Muse Helper」が一覧に出たら Enter を押してください(muse.ai を開きます)' | Out-Null
    if ($browser.Path) {
      try { Start-Process -FilePath $browser.Path -ArgumentList 'https://muse.ai/' } catch {}
    } else {
      Write-Info "$bn で https://muse.ai/ を開いてください。"
    }
  }

  function Show-InstallDone([string]$tag, [string]$dir) {
    Write-Host ''
    Write-Ok "Muse Helper $tag のセットアップが終わりました。"
    Write-Info 'muse.ai を開くと、使い方ガイドが主な機能を順に紹介します。'
    Write-Host ''
    Write-Host '  【おすすめ】自動更新のフォルダを設定しておくと、ボタン1つで新しい版に更新できます:' -ForegroundColor White
    Write-Info '  muse.ai の設定画面 ＞「Muse Helper」＞「アップデート」＞「自動更新のフォルダを設定する」を押し、'
    Write-Info "  このフォルダ($dir)を選んでください(パスはクリップボードに入っているので Ctrl+V で貼り付けられます)。"
    Write-Info '  設定しなくても、新しい版が出たときに使用率バッジを押すと、そこでフォルダを選んで更新できます。'
    Write-Host ''
    Write-Info "インストールしたフォルダ: $dir"
    Write-Host ''
  }

  # ---------- 本体 ----------
  Write-Host ''
  Write-Host '==============================================' -ForegroundColor Magenta
  Write-Host '  Muse Helper セットアップ' -ForegroundColor Magenta
  Write-Host '==============================================' -ForegroundColor Magenta

  try {
    # PowerShell 5.1 の既定では TLS 1.2 を使わないことがあるため
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    $browser = Select-Browser
    if (-not $browser) { return }
    $tag = Get-LatestTag
    $target = Read-InstallFolder $browser.Name $tag
    if (-not $target) { return }
    $excluded = Request-DefenderExclusion $target.Dir
    Install-Release $tag $target.Dir $excluded

    if ($target.Update) {
      Show-UpdateDone $browser $tag
    } else {
      Add-ToBrowser $browser $target.Dir
      Show-InstallDone $tag $target.Dir
    }
  } catch {
    Write-Fail "セットアップを完了できませんでした: $($_.Exception.Message)"
    Write-Info "手作業でのインストール方法: https://github.com/$Repo#インストール"
    Write-Host ''
  } finally {
    $global:ProgressPreference = $SavedProgress
  }
}
