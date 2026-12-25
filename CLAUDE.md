# Muse Helper

muse.ai(Muse のデスクトップ Web 版)向けの Chrome 拡張機能(Manifest V3)。同じフォルダのまま Firefox(140 以降)でも動くようにする。リポジトリは `katabame/muse-helper`。
README.md は短く保つ(何ができるか・入れ方・更新・キー・困ったとき)。機能の詳しい説明は `docs/features.md`、仕組みと制約は `docs/internals.md`、インストールの詳細は `docs/install.md` にある。

## やりとり

- 返答は日本語で書く。

## 「push it」と言われたら

1. 作業用のブランチを作ってコミットする(例: `fix/…`・`feat/…`・`docs/…`)。コミットメッセージは英語で、最後に `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` を付ける。
2. main に `git merge --ff-only` で取り込む。
3. 作業用のブランチを消す。
4. `git push origin main` する。

## 「vX.Y.Z でリリースして」と言われたら

1. `git fetch --tags` して、前の版からのコミット(`git log --oneline v<前の版>..HEAD`)を確かめる。
2. リリースノートをスクラッチパッドに `notes-vX.Y.Z.md` として書き(書き方は下)、「日本語の校正」の手順で校正する。
3. `release/vX.Y.Z` ブランチで `manifest.json` の4行目の `"version"` を上げ、「Bump version to X.Y.Z」でコミットする(Co-Authored-By 付き)。
4. main に fast-forward で取り込み、ブランチを消して push する。
5. `gh release create vX.Y.Z --target <そのコミットの完全な SHA> --title vX.Y.Z --notes-file <ノート>` でリリースする。
6. `git fetch --tags` のあと、`git show vX.Y.Z:manifest.json` の版と、`gh api repos/katabame/muse-helper/releases/latest` のタグ・コミットを確かめる。

### リリースノートの書き方

- 見出しは `## 変更点`(中に `### 新機能` / `### 改善`。必要なら `### お知らせ`)と `## 更新方法`。
- 項目は「- **短い名前**: 説明」の形で、利用者に分かる言葉で書く。
- `**太字**` のように Markdown の記号そのものを書くときはバッククォートで囲む。
- `## 更新方法` は前の版のリリースと同じ3通り(v0.9.0 以降 / v0.7.4〜v0.8.9 / v0.7.3 以前)にし、版の番号だけ新しくする。前の版の本文は `gh release view v<前の版> --json body --jq .body` で取れる。
  - ただし、前の版からの更新の手順や画面(バッジ・設定画面・自動更新の画面の動き)を変えたときは、その版から更新する人が実際に見る動きに合わせて書き直す。版によって動きが違うときは「v1.0.3 以降では…」「v0.9.0〜v1.0.2 では…」のように分けて書く。

## 日本語の校正(Gemini)

利用者に見せる日本語(設定画面の文・ボタン・通知・README・`docs/`・リリースノート)を足したり変えたりしたら、Gemini に校正してもらう。

- 変えた分: `node tools/proofread.mjs --diff <比べるコミット>`(例: 前の版のタグ、または `HEAD`)。JS・HTML は日本語を含む文字列だけ、Markdown は1行ずつ送る(コメントは送らない)。
  - 新しく作ったファイル(まだ git に入れていないもの)は diff に出ないので、先に `git add -N <ファイル>` しておく。
- リリースノートなどのファイル: `node tools/proofread.mjs <ファイル>`。
- Gemini は環境変数 `GEMINI_API_KEY` があれば API で、なければ Antigravity CLI(`agy`。Gemini CLI は提供終了)で呼ぶ。モデルは `GEMINI_MODEL` で変えられる(agy では `agy models` の名前)。どちらもないとき(終了コード 2)は校正を飛ばし、そのことを利用者に伝える。
- agy が利用上限(「Individual quota reached」・429。モデルを変えても同じ)で止まったときは、Claude が代わりに読み直し、校正できなかった分をメモ(`gemini-proofread-pending`)に足して、解除のあとに `--diff` で校正し直す。報告でもそう伝える。
- スクリプトは案を出すだけで、ファイルは変えない。案は鵜呑みにせず、意味や用語(機能の名前・ボタンの名前など、ほかの場所と揃えている言葉)が変わらないかを確かめてから採る。採った案と採らなかった主な案は、報告で短く伝える。

## 作業の進め方

- 機能を足したり変えたりしたら、`docs/features.md`(仕組みが変われば `docs/internals.md` も)の該当箇所を合わせて直す。README.md は、「機能」の表やショートカットの表が変わるときだけ直す。
  - `docs/features.md` は、機能ごとに `###` の見出しを付け、最初の1文で何ができるかを書き、細かい仕様は箇条書きにする。見出しを変えたら、先頭の目次と README からのリンクも直す。
- 機能を足すときは、次をそろえる。
  - ファイルを `MuseHelper.feature('<id>', () => { … })` で包む。
  - `common.js` の `FEATURES` に `[id, 名前, 説明]` を足す(設定画面の機能ごとのオン/オフに出る)。
  - `manifest.json` の `content_scripts` の `js` に足す。
  - `docs/features.md` の機能の説明(先頭の目次も)と、「上級者モード」の「機能ごとのオン/オフ(…)」の並びに足す。
  - `FEATURES` の名前(「Markdownとしてコピー」など)はほかの場所と揃えている用語なので、校正の案でも変えない。
- 設定画面の項目(「定型文」などの見出し1つ)を足すときは、`settings.js` の `SECTIONS`(名前・説明・作る関数)と `GROUPS`(一覧のどのまとまりに並べるか)に足す。設定画面の「Muse Helper」のページには項目の一覧だけが出て、各項目は別のウィンドウ(Muse Helper のパネル)で開く。中身の表示の更新は `syncPane` の各 `sync…` が行うので、どの `sync…` も、自分の項目の要素がないウィンドウでは何もしないようにする。
- 左のアイコンの列(`dock.js`)にボタンを足すときは、マウスを乗せたときのアニメーション(`ANIMS` と、回す中心の `ORIGINS`)も足す。動き終わったときに元と同じ形になるようにする(回すなら、同じ形に見える角度まで)。
- 保存するキー(`muse…`)を足したら、`common.js` のバックアップの `VOLATILE`(使っているうちに変わるデータ)と `LABELS`(バックアップの画面に出す名前)にも入れるかを決める。入れないと、更新のあとに「更新前に戻す」かを聞かれたり、「そのほかの設定」にまとめられたりする。文章・名前・ID が入るキーなら、`settings.js` の `SUMMARIES`(「保存データをコピー」「診断情報をコピー」で、件数や文字数だけにするもの)にも足す。
- メッセージの本文を読むときは、`common.js` の `M.messageText`・`M.messageWalker`・`M.farText` を使う。Muse は、画面から上下に 1000px より離れたメッセージの中身を描かず、空の箱(`M.BOX`)と見えない文字(`M.FAR`。画像やカードだけのメッセージにはない)に置き換えるため。描かれていないかどうかは `M.isBoxed` で見分ける。メッセージの要素の高さを変えるもの(中に足す表示・拡大・折りたたみなど)は、箱になっても高さが同じになるようにする(例: `timestamps.js` の `onBoxed`、`layout.js`)。
- Muse のダイアログを動かせる・たためるようにするときは、`titlebar.js` の `M.titleBar` と `M.freeDialog` を使う(例: `muse-dialogs.js`)。ダイアログの中で開く一覧(選択肢など)がダイアログの裏に隠れないよう、`titlebar.js` の z-index の対象にも入っているかを確かめる。
- Firefox でも動くようにする。Chrome だけの API は、使えるかを確かめてから使う(ブラウザで分けるしかないときだけ `M.FIREFOX`)。
  - `background.js` は、Chrome では service worker、Firefox では `manifest.json` の `background.scripts` で動く。読み込むファイルを足すときは、`importScripts` と `scripts` の両方に足す。
  - Firefox にはフォルダを選ぶ `showDirectoryPicker` がないので、フォルダへの自動更新は出さない(`M.canPickFolder`)。
  - Firefox は、拡張機能を再読み込みすると開いているタブにスクリプトを入れ直す。前の要素と二重にならないよう、`content.js` が印(`data-muse-helper-loaded`)を見てページを読み込み直す。
  - 確かめるときは普段のプロファイルを使わず、新しい空のプロファイルで起動する(`firefox --headless --profile <空のフォルダ> --remote-debugging-port=0` と WebDriver BiDi の `webExtension.install`)。
- 動作の確認は Claude in Chrome で muse.ai を開いて行う。デベロッパーモードがオンなので、ファイルを保存すると拡張機能と muse.ai のタブが数秒で自動で読み込み直される。
- 確認のときは、メッセージの送信・設定の変更・ファイルの保存など、利用者のデータが変わる操作はしない(必要なら先に聞く)。
- 入力欄に文字を入れて確かめる(スラッシュコマンドの一覧・プレビューなど)ときは、textarea の値を `HTMLTextAreaElement.prototype` の value の setter で入れ、React の props(`__reactProps$…`)の `onChange` を直接呼ぶ。input イベントを出さないので、下書きは保存されない。入れる前に入力欄が空であることを確かめ、終わったらページを読み込み直して空に戻す。開いたタブは閉じる。
- Claude in Chrome の注意:
  - `javascript_tool` の結果に `?`・`&`・`=` が入ると止められるので、返す文字列ではほかの文字(`~` など)に置き換える。
  - `computer` の `wait` は10秒まで。
  - `.group/msg` のようなクラスを JS の文字列のセレクターに書くときは、`/` をエスケープする(`'.group\\/msg'`)。

## 「Muse の更新で壊れていないか確認して」と言われたら

muse.ai を開き、次を確かめて、結果を表にして報告する(データが変わる操作はしない)。

- 会話(`/`): 拡張機能が頼る要素(`[data-message-id]`・`[data-message-role]`・`.group/msg`・`.hatch-chat-groupable-bubble`・`button[aria-label="その他のオプション"]`・画面から離れたメッセージの空の箱(`M.BOX`)と `[data-message-search-surrogate]` など)があるか。時刻・ブックマークのボタン・ミニマップ・「その他」ボタンの位置・「その他」メニューの「Markdownとしてコピー」。
- 左のアイコンの列の Muse Helper のボタン、会話の一覧の★の件数。
- 入力欄: スラッシュコマンドの一覧・Markdown のプレビュー(上の入れ方で)。
- Markdown の見た目: Muse の返信の Markdown が、今も `.prose` > `.ur-sm` の中に、`markdown-render.js` の先頭に写したのと同じクラス(`BUBBLE_CLS`・`PROSE_CLS`・`ROOT_CLS`・`.hatch-md-code`・`.ur-sm-table`・`.ur-sm-task` など)で描かれているか。自分のメッセージの Markdown 表示とプレビューが、Muse の返信と同じ見た目か(見出し・リスト・引用・コードブロック・表)。違っていたら、Markdown を含む返信を探して(なければ、利用者に聞いてからサンプルを頼むメッセージを送る)クラスを写し直す。
- 検索(Ctrl+K)の日付、ライブラリのカードの日時、ファイルの一覧(`/library/files`)の日付と並べ替え、フィード(`/feed`)の時刻。
- 設定画面(Ctrl+,)の Muse Helper の項目(項目の一覧と、押して開く項目ごとのウィンドウ)と、Muse のダイアログ(設定・キーボードショートカットなど)のタイトルバー。
- 左のアイコンの列の Muse Helper のボタンに、マウスを乗せたときのアニメーションが出るか。Muse のアイコンの大きさや動き(Lottie)が変わっていないか。
- 設定画面の「開発者向け」のウィンドウの「使用率を今すぐ取得」が成功するか(失敗するときは `usage-main.js` のアクションの探し方を疑う)。
- コンソールに Muse Helper のエラーが出ていないか。
