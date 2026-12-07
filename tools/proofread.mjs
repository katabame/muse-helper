#!/usr/bin/env node
// Gemini に日本語を校正してもらう(開発用。拡張機能には入らない: .gitattributes で zip から外している)。
// 直した案を表示するだけで、ファイルは書き換えない。採るかどうかは人(か Claude)が決めて直す。
//
// 使い方:
//   node tools/proofread.mjs README.md                 Markdown や文章のファイルを丸ごと
//   node tools/proofread.mjs settings.js guard.js      JS(と PowerShell)は、日本語を含む文字列(画面に出る文)だけ。コメントは見ない。HTML はタグを除いた文字
//   node tools/proofread.mjs --diff v1.1.7             前の版から足した・変えた行の日本語だけ(*.js *.html *.md)
//   node tools/proofread.mjs --diff v1.1.7 settings.js その中の指定したファイルだけ
//   node tools/proofread.mjs - < notes.md              標準入力(リリースノートなど)
//   --json                                             結果を JSON で出す
//   --dry-run                                          Gemini には送らず、送る文の一覧だけを出す
//
// Gemini の使い方(どちらか):
//   1. 環境変数 GEMINI_API_KEY(Google AI Studio で作るキー)があれば、Gemini API を直接呼ぶ。
//      モデルは GEMINI_MODEL(既定 gemini-flash-latest)
//   2. なければ、Antigravity CLI(agy コマンド。ログイン済み)を使う。GEMINI_MODEL があれば --model で渡す(agy models で一覧)。
//      agy はエージェントなので、空の一時フォルダの中で、制限付き(--sandbox)で動かし、ツールを使わずに答えだけを返すよう頼む。
//      答えの形は --json-schema で縛る(Gemini CLI は提供が終わったので使わない)
// 送るのは校正する文だけ(このリポジトリは公開しているもの)。キーはファイルに書かず、環境変数で渡す。
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { extname } from 'node:path';

const JA = /[぀-ヿ㐀-鿿！-～]/;
const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const CHUNK = 60; // 一度に送る文の数
const CHUNK_CHARS = 6000; // 文章のファイルを分けるときの目安の長さ

// ---------- 引数 ----------
const args = process.argv.slice(2);
let json = false, diffRef = null, stdin = false, dry = false;
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--json') json = true;
  else if (a === '--dry-run') dry = true;
  else if (a === '--diff') diffRef = args[++i];
  else if (a === '-') stdin = true;
  else if (a === '-h' || a === '--help') { usage(0); }
  else files.push(a);
}
if (!stdin && !diffRef && !files.length) usage(1);
function usage(code) {
  const head = readFileSync(new URL(import.meta.url), 'utf8').split('\n').filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n');
  (code ? console.error : console.log)(head);
  process.exit(code);
}

// ---------- 校正する文を集める ----------
// { where: 'settings.js:120', text, kind: 'string' | 'text' }
const items = [];

// 1行の中の文字列リテラル(コメントの部分は除く)
function stringsInLine(line) {
  const out = [];
  let q = null, start = 0, s = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '\\') { s += c + (line[i + 1] || ''); i++; continue; }
      if (c === q) { out.push({ col: start, text: s }); q = null; continue; }
      s += c;
      continue;
    }
    if (c === '/' && line[i + 1] === '/') break; // 行の残りはコメント
    if (c === '/' && line[i + 1] === '*') { const e = line.indexOf('*/', i + 2); if (e < 0) break; i = e + 1; continue; }
    if (c === '"' || c === "'" || c === '`') { q = c; start = i; s = ''; }
  }
  return out;
}
function addStrings(file, lines, only, comment = '//') {
  let inBlock = false;
  lines.forEach((line, n) => {
    const t = line.trim();
    if (inBlock) { if (t.includes('*/')) inBlock = false; return; }
    if (t.startsWith('/*') && !t.includes('*/')) { inBlock = true; return; }
    if (t.startsWith('//') || t.startsWith('*') || (comment === '#' && t.startsWith('#'))) return;
    if (only && !only.has(n + 1)) return;
    for (const s of stringsInLine(line)) {
      // ${…} の式は「…」に置き換えて送る(式の中身は校正しない)
      const text = s.text.replace(/\$\{[^}]*\}/g, '…');
      if (JA.test(text)) items.push({ where: `${file}:${n + 1}`, text, kind: 'string' });
    }
  });
}
function addText(file, text, only) {
  // 1行ずつ(Markdown の箇条書きや見出しは1行で1つの文のことが多い)。コードブロックの中は送らない
  let fence = false;
  text.split('\n').forEach((l, n) => {
    if (/^\s*(```|~~~)/.test(l)) { fence = !fence; return; }
    if (fence || !l.trim() || !JA.test(l)) return;
    if (only && !only.has(n + 1)) return;
    items.push({ where: `${file}:${n + 1}`, text: l.trim(), kind: 'text' });
  });
}
function addFile(file, only) {
  if (!existsSync(file)) { console.error(`見つかりません: ${file}`); process.exit(1); }
  const text = readFileSync(file, 'utf8');
  const ext = extname(file);
  if (['.js', '.mjs', '.json'].includes(ext)) addStrings(file, text.split('\n'), only);
  else if (ext === '.ps1') addStrings(file, text.split('\n'), only, '#'); // PowerShell: # で始まる行はコメント
  else if (ext === '.html') addText(file, text.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/g, (m) => m.replace(/[^\n]/g, '')).replace(/<[^>\n]*>/g, ' '), only); // タグを除いた文字
  else addText(file, text, only);
}

if (stdin) addText('(標準入力)', readFileSync(0, 'utf8'));
if (diffRef) {
  // 足した・変えた行の番号をファイルごとに集める
  const pathspec = files.length ? files : ['*.js', '*.html', '*.md', '*.ps1'];
  const diff = execFileSync('git', ['diff', '-U0', '--no-color', diffRef, '--', ...pathspec], { encoding: 'utf8', maxBuffer: 64 << 20 });
  const changed = new Map();
  let cur = null;
  for (const l of diff.split('\n')) {
    let m;
    if ((m = /^\+\+\+ b\/(.*)$/.exec(l))) { cur = m[1]; if (!changed.has(cur)) changed.set(cur, new Set()); continue; }
    if (cur && (m = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(l))) {
      const from = Number(m[1]), n = m[2] == null ? 1 : Number(m[2]);
      for (let k = 0; k < n; k++) changed.get(cur).add(from + k);
    }
  }
  for (const [file, lines] of changed) if (lines.size && existsSync(file)) addFile(file, lines);
} else for (const f of files) addFile(f);

if (!items.length) { console.log(json ? '[]' : '校正する日本語が見つかりませんでした。'); process.exit(0); }

if (dry) {
  for (const it of items) console.log(`${it.where}\t${it.text.replace(/\n/g, '⏎')}`);
  console.log(`${items.length}件`);
  process.exit(0);
}

// ---------- Gemini に頼む ----------
const GUIDE = `あなたは日本語の校正者です。Chrome 拡張機能「Muse Helper」(muse.ai というチャットサービスを便利にする拡張機能)の、
利用者に見せる日本語(設定画面の文・ボタンの名前・通知・README・リリースノート)を校正してください。

方針:
- 直すのは、誤字・脱字・助詞の誤り・表記ゆれ・文法の誤り・不自然な言い回し・意味が取りにくい文だけ。好みの言い換えはしない
- 文体はそのまま(「です・ます」の文は「です・ます」、ボタンや見出しのような短い名詞句は名詞句のまま)
- 専門用語やカタカナ語を増やさない。やさしい言葉を保つ
- 次のものは一字も変えない: Markdown の記号、\`…\` で囲んだ部分、URL、{日付} のような {…}、「…」に置き換えた式、キーの名前(Alt+K など)、
  コマンドやファイル名、muse.ai・Muse・Muse Helper・GitHub などの名前、数値
- 「」で囲んだボタンやメニューの名前は、Chrome・Edge・Muse などの画面の文字をそのまま写したもののことが多いので変えない
- HTML のタグを除いた文字のときは、タグがあった所に空白が入っていることがあるが、その空白は誤りとしない
- 文字列の一部(前後に別の文がつながるもの)のこともあるので、文の途中で切れていても誤りとしない

入力は JSON の配列 [{"id": 番号, "text": "文"}] です。直すところがある文だけを、次の形の JSON の配列で返してください(なければ [])。
[{"id": 番号, "suggestion": "直した文(全体)", "reason": "直した理由(短く、日本語で)"}]
JSON 以外は出力しないでください。`;

function parseJson(s) {
  const t = String(s || '').replace(/^\s*```(?:json)?\s*|\s*```\s*$/g, '');
  const a = t.indexOf('['), b = t.lastIndexOf(']');
  if (a < 0 || b < a) throw new Error(`JSON の配列が返ってきませんでした:\n${String(s).slice(0, 500)}`);
  return JSON.parse(t.slice(a, b + 1));
}

async function viaApi(prompt) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(MODEL)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: GUIDE }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json' },
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini API のエラー(${res.status}): ${(body.error && body.error.message) || JSON.stringify(body).slice(0, 300)}`);
  const parts = (((body.candidates || [])[0] || {}).content || {}).parts || [];
  return parseJson(parts.map((p) => p.text || '').join(''));
}

// agy の答えの形({ fixes: [...] })
const SCHEMA = {
  type: 'object',
  properties: { fixes: { type: 'array', items: { type: 'object', properties: { id: { type: 'integer' }, suggestion: { type: 'string' }, reason: { type: 'string' } }, required: ['id', 'suggestion', 'reason'] } } },
  required: ['fixes'],
};
function viaAgy(input) {
  const prompt = `${GUIDE}\n\nツールやファイルは使わず、答えだけを返してください。返す形は { "fixes": [上の配列の要素] } です。\n入力: ${input}`;
  const dir = mkdtempSync(join(tmpdir(), 'muse-proofread-')); // リポジトリの外の空のフォルダで動かす
  try {
    const a = ['-p', prompt, '--sandbox', '--disable-slash-commands', '--output-format', 'json', '--json-schema', JSON.stringify(SCHEMA), '--print-timeout', '300s'];
    if (process.env.GEMINI_MODEL) a.push('--model', process.env.GEMINI_MODEL);
    const r = spawnSync('agy', a, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', maxBuffer: 64 << 20 });
    if (r.error) throw r.error;
    if (r.status !== 0) throw new Error(`Antigravity CLI のエラー(終了コード ${r.status}):\n${(r.stderr || r.stdout || '').slice(0, 800)}`);
    const j = JSON.parse(r.stdout);
    if (j.status && j.status !== 'SUCCESS') throw new Error(`Antigravity CLI が答えを返しませんでした(${j.status}):\n${String(j.response || '').slice(0, 500)}`);
    if (j.structured_output && Array.isArray(j.structured_output.fixes)) return j.structured_output.fixes;
    const t = String(j.response || '');
    const m = /\{\s*"fixes"[\s\S]*\}/.exec(t);
    if (m) try { return JSON.parse(m[0]).fixes || []; } catch (e) {}
    return parseJson(t);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const hasAgy = () => spawnSync('agy', ['--version'], { encoding: 'utf8' }).status === 0;
let ask;
if (process.env.GEMINI_API_KEY) ask = viaApi;
else if (hasAgy()) ask = viaAgy;
else {
  console.error([
    'Gemini を使えません。どちらかを用意してください:',
    '  1. Google AI Studio で API キーを作り、環境変数 GEMINI_API_KEY に入れる',
    '  2. Antigravity CLI(agy)を入れてログインする',
  ].join('\n'));
  process.exit(2);
}

// 長い文章は分けて送る
const batches = [];
for (let i = 0, cur = [], len = 0; i <= items.length; i++) {
  const it = items[i];
  if (!it || cur.length >= CHUNK || (cur.length && len + it.text.length > CHUNK_CHARS)) {
    if (cur.length) batches.push(cur);
    cur = []; len = 0;
    if (!it) break;
  }
  cur.push(i); len += it.text.length;
}

const found = [];
for (const [k, batch] of batches.entries()) {
  if (!json && batches.length > 1) process.stderr.write(`校正中 ${k + 1}/${batches.length}…\n`);
  const input = JSON.stringify(batch.map((i) => ({ id: i, text: items[i].text })));
  const res = await ask(input);
  for (const r of Array.isArray(res) ? res : []) {
    const it = items[r.id];
    if (!it || typeof r.suggestion !== 'string' || r.suggestion.trim() === it.text.trim()) continue;
    found.push({ where: it.where, original: it.text, suggestion: r.suggestion, reason: r.reason || '' });
  }
}

if (json) console.log(JSON.stringify(found, null, 2));
else if (!found.length) console.log(`${items.length}件の文を見ました。直すところはありませんでした。`);
else {
  for (const f of found) console.log(`■ ${f.where}\n  元: ${f.original}\n  案: ${f.suggestion}\n  理由: ${f.reason}\n`);
  console.log(`${items.length}件の文のうち、${found.length}件に直す案がありました(ファイルは変えていません)。`);
}
