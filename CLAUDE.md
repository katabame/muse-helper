# Muse Helper

muse.ai(Muse のデスクトップ Web 版)向けの Chrome 拡張機能(Manifest V3)。リポジトリは `katabame/muse-helper`。
機能・仕組み・制約は README.md にまとまっている。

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

利用者に見せる日本語(設定画面の文・ボタン・通知・README・リリースノート)を足したり変えたりしたら、Gemini に校正してもらう。

- 変えた分: `node tools/proofread.mjs --diff <比べるコミット>`(例: 前の版のタグ、または `HEAD`)。JS・HTML は日本語を含む文字列だけ、Markdown は1行ずつ送る(コメントは送らない)。
  - 新しく作ったファイル(まだ git に入れていないもの)は diff に出ないので、先に `git add -N <ファイル>` しておく。
- リリースノートなどのファイル: `node tools/proofread.mjs <ファイル>`。
- Gemini は環境変数 `GEMINI_API_KEY` があれば API で、なければ Antigravity CLI(`agy`。Gemini CLI は提供終了)で呼ぶ。モデルは `GEMINI_MODEL` で変えられる(agy では `agy models` の名前)。どちらもないとき(終了コード 2)は校正を飛ばし、そのことを利用者に伝える。
- スクリプトは案を出すだけで、ファイルは変えない。案は鵜呑みにせず、意味や用語(機能の名前・ボタンの名前など、ほかの場所と揃えている言葉)が変わらないかを確かめてから採る。採った案と採らなかった主な案は、報告で短く伝える。

## 作業の進め方

- 機能を足したり変えたりしたら、README.md の該当箇所も合わせて直す。
- 機能を足すときは、次をそろえる。
  - ファイルを `MuseHelper.feature('<id>', () => { … })` で包む。
  - `common.js` の `FEATURES` に `[id, 名前, 説明]` を足す(設定画面の機能ごとのオン/オフに出る)。
  - `manifest.json` の `content_scripts` の `js` に足す。
  - README の機能の説明と、「機能ごとのオン/オフ(…)」の並びに足す。
  - `FEATURES` の名前(「Markdownとしてコピー」など)はほかの場所と揃えている用語なので、校正の案でも変えない。
- 動作の確認は Claude in Chrome で muse.ai を開いて行う。デベロッパーモードがオンなので、ファイルを保存すると拡張機能と muse.ai のタブが数秒で自動で読み込み直される。
- 確認のときは、メッセージの送信・設定の変更・ファイルの保存など、利用者のデータが変わる操作はしない(必要なら先に聞く)。
- 入力欄に文字を入れて確かめる(スラッシュコマンドの一覧・プレビューなど)ときは、textarea の値を `HTMLTextAreaElement.prototype` の value の setter で入れ、React の props(`__reactProps$…`)の `onChange` を直接呼ぶ。input イベントを出さないので、下書きは保存されない。入れる前に入力欄が空であることを確かめ、終わったらページを読み込み直して空に戻す。開いたタブは閉じる。
