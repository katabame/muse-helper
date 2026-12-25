# インストールの詳しい説明

基本の手順は [README](../README.md#インストール) にあります。

## Firefox に入れたままにする

Firefox の **Nightly・Developer Edition・ESR**(140 以降)では、署名の確認をオフにすると、Firefox を終了しても外れないように入れられます。通常版とベータ版の Firefox では、この設定を変えても入れられません。

> [!WARNING]
> 署名の確認をオフにすると、Muse Helper に限らず、署名のないアドオンをすべて入れられるようになります。信頼できないアドオンを入れないように注意してください。普段使うものとは別のプロファイルで使うと、影響を抑えられます。

1. `muse-helper.xpi` を作ります。Releases の zip は、中身がフォルダに入っているため、そのままでは入れられません。
   - **Windows**: zip を展開し、`manifest.json` があるフォルダを開きます。中のファイルとフォルダをすべて選んで zip に圧縮し、できたファイルの名前を `muse-helper.xpi` に変えます(フォルダごと圧縮すると入れられません)。
   - **Mac・Linux**: zip を展開し、`manifest.json` があるフォルダで `zip -r ../muse-helper.xpi .` を実行します。
   - **`git clone` した場合**: そのフォルダで `git archive --format=zip -o ../muse-helper.xpi HEAD` を実行します。
2. アドレスバーに `about:config` と入力して開き、`xpinstall.signatures.required` を `false` にします。
3. `about:addons` を開き、歯車のボタンから「ファイルからアドオンをインストール」を選んで、`muse-helper.xpi` を指定します。
4. muse.ai のタブを再読み込みします。

新しい版が出たら、手順 1 と 3 をもう一度行います。前の版を削除せずに入れると、設定やデータを引き継げます。

## Windows のセットアップ(`setup.ps1`)の動き

Windows では、README の手順 1〜2 をセットアップのスクリプト(`setup.ps1`)に任せられます。スタートメニューで「PowerShell」を開き、次の1行を貼り付けて Enter を押します。

```powershell
irm https://raw.githubusercontent.com/katabame/muse-helper/main/setup.ps1 | iex
```

- Google Chrome・Microsoft Edge・Brave・Vivaldi・Opera に対応しています。入っているブラウザを探し、2つ以上あればどれに入れるかを番号で選びます。
- 最新版の zip をダウンロードして、インストールするフォルダ(既定は `ドキュメント\muse-helper`。Enter 以外を入力すると変えられます)に展開します。
- README の手順 3〜4 の操作を、選んだブラウザの表示に合わせて案内します。まず拡張機能のページの URL(`chrome://extensions` や `edge://extensions`)をクリップボードにコピーしてブラウザを開くので、アドレスバーに Ctrl+V で貼り付けて開きます(ブラウザは外から `chrome://` などのページを開かせないため)。続けてフォルダのパスをクリップボードにコピーするので、フォルダを選ぶ画面では Ctrl+V で貼り付けるだけです。終わったら muse.ai を開きます。
- すでに Muse Helper が入っているフォルダを選ぶと、上書きして更新します(新しい版にないファイルは消しません)。git で管理しているフォルダや、Muse Helper ではないファイルが入っているフォルダには書き込みません。
- Windows Defender を使っていれば、インストールするフォルダを Defender の除外に加えるかを聞きます(既定は「加えない」。README の「[Windows Defender に検疫されたとき](../README.md#windows-defender-に検疫されたとき)」を参照)。加えるときは、管理者の確認画面(ユーザー アカウント制御)が出ます。加えたときは、zip のダウンロードと展開もそのフォルダの中で行います。
- 管理者権限は、Defender の除外に加えるときだけ使います。書き込むのは選んだフォルダと一時フォルダだけです。中身はこのリポジトリの `setup.ps1` で確認できます。
