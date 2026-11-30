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
#   2. chrome://extensions をクリップボードに入れて Chrome を開き、アドレスバーに貼り付けてもらう
#      (Chrome はコマンドラインで渡された chrome:// の URL を開かないため)。開いたらフォルダのパスに入れ替える
#   3. 「パッケージ化されていない拡張機能を読み込む」までの手順を表示し、最後に muse.ai を開く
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

  function Find-Chrome {
    # ProgramFiles(x86) は 32bit 版の Windows にはない
    $candidates = @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA) |
      Where-Object { $_ } | ForEach-Object { Join-Path $_ 'Google\Chrome\Application\chrome.exe' }
    foreach ($key in @('HKCU:', 'HKLM:')) {
      $p = Get-ItemProperty -Path "$key\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe" -ErrorAction SilentlyContinue
      if ($p -and $p.'(default)') { $candidates = @($p.'(default)') + $candidates }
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

    # ---------- Chrome ----------
    Step 'Google Chrome を確認しています'
    $chrome = Find-Chrome
    if ($chrome) { Ok "見つかりました: $chrome" }
    else {
      Warn 'Google Chrome が見つかりませんでした。'
      Warn 'Muse Helper は Chrome の拡張機能です。https://www.google.com/chrome/ から入れてから、もう一度実行してください。'
      Warn '(Chrome を別の場所に入れている場合は、このまま続けられます)'
      $ans = Read-Host '  続けますか? [y/N]'
      if ($ans -notmatch '^[yY]') { return }
    }

    # ---------- 最新版 ----------
    Step '最新版を確認しています'
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'muse-helper-setup' }
    $tag = [string]$release.tag_name
    if ($tag -notmatch '^v\d+\.\d+\.\d+$') { throw "最新版の番号を読み取れませんでした($tag)。" }
    $version = $tag.Substring(1)
    Ok "最新版は $tag です"

    # ---------- フォルダ ----------
    Step 'インストールするフォルダを決めます'
    Info 'Chrome はこのフォルダから直接読み込むため、インストール後もフォルダは削除・移動しないでください。'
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
      # manifest.json は最後に書く(途中の状態で Chrome に新しい版と判断されないように)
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
      Info '出ないときは chrome://extensions で Muse Helper の再読み込みボタン(↻)を押し、muse.ai のタブを再読み込みします。'
      Write-Host ''
      Ok "Muse Helper を $tag に更新しました。"
      Write-Host ''
      return
    }

    # ---------- Chrome に読み込む ----------
    Step 'Chrome に読み込みます'
    # Chrome はコマンドラインで渡された chrome:// の URL を開かない(空のウィンドウになる)ため、
    # chrome://extensions をクリップボードに入れて、アドレスバーに貼り付けてもらう
    $clip = $true
    try { Set-Clipboard -Value 'chrome://extensions' } catch { $clip = $false }

    Write-Host ''
    Write-Host '  まず、Chrome で拡張機能のページ(chrome://extensions)を開きます。' -ForegroundColor White
    if ($clip) {
      Write-Host '  chrome://extensions をクリップボードにコピーしました。Chrome のアドレスバーをクリックし、'
      Write-Host '  Ctrl+V で貼り付けて Enter を押してください。'
    } else {
      Write-Host '  Chrome のアドレスバーに chrome://extensions と入力して Enter を押してください。'
    }
    Write-Host ''
    if ($chrome) {
      Read-Host '  Enter を押すと Chrome のウィンドウを開きます' | Out-Null
      try { Start-Process -FilePath $chrome } catch { Warn 'Chrome を開けませんでした。自分で Chrome を開いてください。' }
    }
    Write-Host ''
    Read-Host '  拡張機能のページが開いたら Enter を押してください' | Out-Null

    try { Set-Clipboard -Value $dir; Ok 'フォルダのパスをクリップボードにコピーしました' }
    catch { Warn "クリップボードにコピーできませんでした。フォルダは $dir です" }

    Write-Host ''
    Write-Host '  拡張機能のページで、次の順に操作してください:' -ForegroundColor White
    Write-Host ''
    Write-Host '   1. 右上の「デベロッパーモード」をオンにする'
    Write-Host '   2. 左上に出る「パッケージ化されていない拡張機能を読み込む」を押す'
    Write-Host '   3. フォルダを選ぶ画面で、下の「フォルダー:」の欄をクリックし、Ctrl+V で貼り付けて'
    Write-Host '      「フォルダーの選択」を押す'
    Write-Host "      (貼り付けるパス: $dir)" -ForegroundColor DarkGray
    Write-Host '   4. 一覧に「Muse Helper」が出れば完了です'

    Write-Host ''
    Read-Host '  「Muse Helper」が一覧に出たら Enter を押してください(muse.ai を開きます)' | Out-Null
    if ($chrome) {
      try { Start-Process -FilePath $chrome -ArgumentList 'https://muse.ai/' } catch {}
    } else {
      Info 'Chrome で https://muse.ai/ を開いてください。'
    }

    Write-Host ''
    Ok "Muse Helper $tag のセットアップが終わりました。"
    Info 'muse.ai を開くと、使い方ガイドが主な機能を順に紹介します。'
    Info "次からの更新は、使用率バッジのお知らせから行えます(このスクリプトをもう一度実行しても更新できます)。"
    Info "インストールしたフォルダ: $dir"
    Write-Host ''
  } catch {
    Fail "セットアップを完了できませんでした: $($_.Exception.Message)"
    Info "手作業でのインストール方法: https://github.com/$Repo#インストール"
    Write-Host ''
  }
}
