# Muse Helper のセットアップ(Windows)
#
# PowerShell で次の1行を実行すると、このスクリプトを読み込んで動かします:
#   irm https://raw.githubusercontent.com/katabame/muse-helper/main/setup.ps1 | iex
#
# していること:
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
# 管理者権限は使わず、書き込むのは選んだフォルダと一時フォルダだけです。
# Windows PowerShell 5.1 でも動くように書いています(?? や三項演算子は使わない)。

& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue' # Invoke-WebRequest / Expand-Archive の進捗表示は 5.1 だと非常に遅くなるため
  $Repo = 'katabame/muse-helper'

  function Step([string]$text) { Write-Host ''; Write-Host "■ $text" -ForegroundColor Cyan }
  function Info([string]$text) { Write-Host "  $text" }
  function Ok([string]$text) { Write-Host "  ○ $text" -ForegroundColor Green }
  function Warn([string]$text) { Write-Host "  ！ $text" -ForegroundColor Yellow }
  function Fail([string]$text) { Write-Host ''; Write-Host "× $text" -ForegroundColor Red; Write-Host '' }

  # 対応するブラウザ。Exe は App Paths(レジストリ)に登録される名前、
  # Paths は Program Files / Program Files (x86) / AppData\Local からの場所(上から順に探す)。
  # DevMode / Load は拡張機能のページ(日本語の表示)で押すところ
  $Browsers = @(
    @{ Name = 'Google Chrome'; Exe = 'chrome.exe'; Paths = @('Google\Chrome\Application\chrome.exe'); Url = 'chrome://extensions'
       DevMode = '右上の「デベロッパー モード」をオンにする'; Load = '左上に出る「パッケージ化されていない拡張機能を読み込む」を押す' },
    @{ Name = 'Microsoft Edge'; Exe = 'msedge.exe'; Paths = @('Microsoft\Edge\Application\msedge.exe'); Url = 'edge://extensions'
       DevMode = '左側の「開発者モード」をオンにする(左側が見えないときは左上の ≡ から)'; Load = '上に出る「展開して読み込みます」を押す' },
    @{ Name = 'Brave'; Exe = 'brave.exe'; Paths = @('BraveSoftware\Brave-Browser\Application\brave.exe'); Url = 'brave://extensions'
       DevMode = '右上の「デベロッパー モード」をオンにする'; Load = '左上に出る「パッケージ化されていない拡張機能を読み込む」を押す' },
    @{ Name = 'Vivaldi'; Exe = 'vivaldi.exe'; Paths = @('Vivaldi\Application\vivaldi.exe'); Url = 'vivaldi://extensions'
       DevMode = '右上の「デベロッパー モード」をオンにする'; Load = '左上に出る「パッケージ化されていない拡張機能を読み込む」を押す' },
    # Opera は既定で AppData\Local\Programs\Opera に入る。opera:// ではなく chrome://extensions で開ける
    @{ Name = 'Opera'; Exe = 'opera.exe'; Paths = @('Programs\Opera\opera.exe', 'Programs\Opera\launcher.exe', 'Opera\opera.exe', 'Opera\launcher.exe'); Url = 'chrome://extensions'
       DevMode = '右上の「開発者モード」をオンにする'; Load = '上に出る「パッケージ化されていない拡張機能を読み込む」を押す' }
  )

  function Find-Browser($b) {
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

  function Read-Manifest([string]$dir) {
    $m = Join-Path $dir 'manifest.json'
    if (-not (Test-Path -LiteralPath $m)) { return $null }
    try { return (Get-Content -LiteralPath $m -Raw -Encoding UTF8 | ConvertFrom-Json) } catch { return $null }
  }

  # 書き込んでよいフォルダか。'new'(ない・空)/ 'update'(Muse Helper が入っている)/ それ以外は理由の文字列
  function Check-Folder([string]$dir) {
    if (-not (Test-Path -LiteralPath $dir)) { return 'new' }
    if (-not (Test-Path -LiteralPath $dir -PathType Container)) { return 'フォルダではなくファイルがあります。' }
    if (Test-Path -LiteralPath (Join-Path $dir '.git')) {
      return 'git で管理しているフォルダです。git pull で更新してください。'
    }
    $items = @(Get-ChildItem -LiteralPath $dir -Force)
    if ($items.Count -eq 0) { return 'new' }
    $m = Read-Manifest $dir
    if ($m -and $m.name -eq 'Muse Helper') { return 'update' }
    return 'Muse Helper ではないファイルが入っています。別のフォルダを指定してください。'
  }

  Write-Host ''
  Write-Host '==============================================' -ForegroundColor Magenta
  Write-Host '  Muse Helper セットアップ' -ForegroundColor Magenta
  Write-Host '==============================================' -ForegroundColor Magenta

  try {
    # PowerShell 5.1 の既定では TLS 1.2 を使わないことがあるため
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

    # ---------- ブラウザ ----------
    Step 'ブラウザを確認しています'
    $found = @()
    foreach ($b in $Browsers) {
      $path = Find-Browser $b
      if ($path) { $found += @{ Name = $b.Name; Path = $path; Url = $b.Url; DevMode = $b.DevMode; Load = $b.Load } }
    }
    if ($found.Count -eq 0) {
      Warn '対応するブラウザ(Google Chrome・Microsoft Edge・Brave・Vivaldi・Opera)が見つかりませんでした。'
      Warn 'https://www.google.com/chrome/ などから入れてから、もう一度実行してください。'
      Warn '(別の場所に入れている場合は、このまま続けられます。案内は Google Chrome の表示で出します)'
      $ans = Read-Host '  続けますか? [y/N]'
      if ($ans -notmatch '^[yY]') { return }
      $browser = $Browsers[0].Clone()
      $browser.Path = $null
    } elseif ($found.Count -eq 1) {
      $browser = $found[0]
      Ok "$($browser.Name) に入れます"
    } else {
      Info 'どのブラウザに入れますか?'
      for ($i = 0; $i -lt $found.Count; $i++) { Info "  $($i + 1). $($found[$i].Name)" }
      while ($true) {
        $answer = (Read-Host "  番号(Enter で 1. $($found[0].Name))").Trim()
        if (-not $answer) { $answer = '1' }
        $n = 0
        if ([int]::TryParse($answer, [ref]$n) -and $n -ge 1 -and $n -le $found.Count) { break }
        Warn "1〜$($found.Count) の番号を入力してください。"
      }
      $browser = $found[$n - 1]
      Ok "$($browser.Name) に入れます"
    }
    $bn = $browser.Name

    # ---------- 最新版 ----------
    Step '最新版を確認しています'
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'muse-helper-setup' }
    $tag = [string]$release.tag_name
    if ($tag -notmatch '^v\d+\.\d+\.\d+$') { throw "最新版の番号を読み取れませんでした($tag)。" }
    $version = $tag.Substring(1)
    Ok "最新版は $tag です"

    # ---------- フォルダ ----------
    Step 'インストールするフォルダを決めます'
    Info "$bn はこのフォルダから直接読み込むため、インストール後もフォルダは削除・移動しないでください。"
    $docs = [Environment]::GetFolderPath('MyDocuments')
    if (-not $docs) { $docs = $HOME }
    $default = Join-Path $docs 'muse-helper'
    while ($true) {
      $answer = Read-Host "  フォルダ(Enter で $default)"
      $dir = $answer.Trim().Trim('"')
      if (-not $dir) { $dir = $default }
      $dir = [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($dir))
      $state = Check-Folder $dir
      if ($state -eq 'new' -or $state -eq 'update') { break }
      Warn "$dir : $state"
    }
    if ($state -eq 'update') {
      $cur = Read-Manifest $dir
      Info "すでに Muse Helper v$($cur.version) が入っています。$tag で上書きして更新します(設定や保存したデータはそのまま引き継がれます)。"
      $ans = Read-Host '  続けますか? [Y/n]'
      if ($ans -match '^[nN]') { return }
    }

    # ---------- ダウンロードと展開 ----------
    Step "$tag をダウンロードしています"
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("muse-helper-setup-" + [Guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $tmp | Out-Null
    try {
      $zip = Join-Path $tmp 'muse-helper.zip'
      Invoke-WebRequest -Uri "https://codeload.github.com/$Repo/zip/refs/tags/$tag" -OutFile $zip -UseBasicParsing -Headers @{ 'User-Agent' = 'muse-helper-setup' }
      Ok 'ダウンロードしました'

      Step '展開しています'
      $out = Join-Path $tmp 'out'
      Expand-Archive -LiteralPath $zip -DestinationPath $out -Force
      # zip の中は muse-helper-1.2.3\ という1つのフォルダになっている
      $src = @(Get-ChildItem -LiteralPath $out -Directory)
      if ($src.Count -ne 1) { throw 'zip の中身が想定と違います。' }
      $src = $src[0].FullName
      $m = Read-Manifest $src
      if (-not $m -or $m.name -ne 'Muse Helper' -or $m.version -ne $version) { throw 'zip の中身が Muse Helper の目的の版ではありませんでした。' }

      if (-not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
      # manifest.json は最後に書く(途中の状態でブラウザに新しい版と判断されないように)
      Get-ChildItem -LiteralPath $src -Force | Where-Object { $_.Name -ne 'manifest.json' } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination $dir -Recurse -Force
      }
      Copy-Item -LiteralPath (Join-Path $src 'manifest.json') -Destination $dir -Force
      Ok "$dir に展開しました"
    } finally {
      Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    }

    # ---------- 更新のとき ----------
    if ($state -eq 'update') {
      Step '仕上げ'
      Info "muse.ai のタブを表示すると、使用率バッジに「$tag に更新 — クリックで再読み込み」が出るので押してください。"
      Info "出ないときは $($browser.Url) で Muse Helper の再読み込みボタン(↻)を押し、muse.ai のタブを再読み込みします。"
      Write-Host ''
      Ok "Muse Helper を $tag に更新しました。"
      Write-Host ''
      return
    }

    # ---------- ブラウザに読み込む ----------
    Step "$bn に読み込みます"
    # ブラウザはコマンドラインで渡された chrome:// などの URL を開かない(空のウィンドウになる)ため、
    # 拡張機能のページの URL をクリップボードに入れて、アドレスバーに貼り付けてもらう
    $url = $browser.Url
    $clip = $true
    try { Set-Clipboard -Value $url } catch { $clip = $false }

    Write-Host ''
    Write-Host "  まず、$bn で拡張機能のページ($url)を開きます。" -ForegroundColor White
    if ($clip) {
      Write-Host "  $url をクリップボードにコピーしました。$bn のアドレスバーをクリックし、"
      Write-Host '  Ctrl+V で貼り付けて Enter を押してください。'
    } else {
      Write-Host "  $bn のアドレスバーに $url と入力して Enter を押してください。"
    }
    Write-Host ''
    if ($browser.Path) {
      Read-Host "  Enter を押すと $bn のウィンドウを開きます" | Out-Null
      try { Start-Process -FilePath $browser.Path } catch { Warn "$bn を開けませんでした。自分で $bn を開いてください。" }
    }
    Write-Host ''
    Read-Host '  拡張機能のページが開いたら Enter を押してください' | Out-Null

    try { Set-Clipboard -Value $dir; Ok 'フォルダのパスをクリップボードにコピーしました' }
    catch { Warn "クリップボードにコピーできませんでした。フォルダは $dir です" }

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
      Info "$bn で https://muse.ai/ を開いてください。"
    }

    Write-Host ''
    Ok "Muse Helper $tag のセットアップが終わりました。"
    Info 'muse.ai を開くと、使い方ガイドが主な機能を順に紹介します。'
    Write-Host ''
    Write-Host '  【おすすめ】自動更新のフォルダを設定しておくと、新しい版をボタン1つで更新できます:' -ForegroundColor White
    Info '  muse.ai の設定画面 →「Muse Helper」→「アップデート」→「自動更新のフォルダを設定する」を押し、'
    Info "  このフォルダ($dir)を選んでください(パスはクリップボードに入っているので Ctrl+V で貼り付けられます)。"
    Info '  設定しなくても、新しい版が出たときに使用率バッジを押すと、そこでフォルダを選んで更新できます。'
    Write-Host ''
    Info "インストールしたフォルダ: $dir"
    Write-Host ''
  } catch {
    Fail "セットアップを完了できませんでした: $($_.Exception.Message)"
    Info "手作業でのインストール方法: https://github.com/$Repo#インストール"
    Write-Host ''
  }
}
