// コードブロックの色付け(isolated world)。markdown-render.js のコードブロックで使う。MuseHelper.highlightCode(text, lang)
// - Muse の返信のコードブロックと同じ形(.chl-group > .chl-line > 色のクラスの span)を返す。色は Muse の CSS に任せる
//   (chl-l* が明るい表示、chl-d* が暗い表示、chl-m* が catppuccin-mocha のときの色。Muse の配色はシンタックスハイライトの
//   min-light / min-dark で、トークンの種類ごとの番号は 2026-12 の muse.ai の返信と CSS から写した)
// - 文法を全部は読まない、簡単な字句の区切りだけの色付け(コメント・文字列・数値・キーワード・関数名・引数・演算子など)。
//   対応していない言語(と言語の指定がないもの)は色を付けない(戻り値は null)
// - 文字は文字として入れる(HTML としては読まない)
(() => {
  'use strict';
  const M = MuseHelper;
  if (M.highlightCode) return;

  // トークンの種類 → Muse の色のクラス
  const CLS = {
    plain: 'chl-l1 chl-d1 chl-m1',
    punct: 'chl-l1 chl-d1 chl-m2', // かっこ・カンマなど
    op: 'chl-l14 chl-d15 chl-m2', // 演算子・: ・->
    keyword: 'chl-l6 chl-d8 chl-m7',
    prefix: 'chl-l6 chl-d8 chl-m26', // f"…" の f など
    func: 'chl-l8 chl-d1 chl-m9',
    cls: 'chl-l8 chl-d1 chl-m10',
    builtin: 'chl-l5 chl-d6 chl-m7', // str・int などの組み込みの型
    constant: 'chl-l5 chl-d6 chl-m6', // 数値・true・None など
    string: 'chl-l9 chl-d10 chl-m4',
    regex: 'chl-l9 chl-d10 chl-m5',
    interp: 'chl-l5 chl-d7 chl-m5', // ${ } や f 文字列の { }
    comment: 'chl-l4 chl-d5 chl-m3',
    param: 'chl-l7 chl-d9 chl-m11', // 引数・self・シェルの変数・属性の名前
    key: 'chl-l5 chl-d6 chl-m9', // JSON・YAML のキー、CSS のプロパティ
    tag: 'chl-l6 chl-d8 chl-m7',
  };

  const words = (s) => new Set(s.split(/\s+/).filter(Boolean));
  const JS_KW = 'break case catch class const continue debugger default delete do else export extends finally for from function if import in instanceof let new of return static super switch this throw try typeof var void while with yield async await as ' +
    'interface enum implements namespace readonly private protected public abstract keyof';
  const LANGS = {
    python: {
      line: ['#'], triple: true, prefix: /[rRbBuUfF]{1,2}(?=['"])/y, decorator: true, defKw: words('def'), classKw: words('class'), selfs: words('self cls'),
      kw: words('and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'),
      consts: words('True False None NotImplemented Ellipsis __name__ __file__'),
      builtins: words('int float str bool bytes list dict set tuple object type complex frozenset bytearray range len print open isinstance super Exception ValueError TypeError KeyError'),
    },
    js: {
      line: ['//'], block: ['/*', '*/'], template: true, regex: true, defKw: words('function'), classKw: words('class extends implements new interface enum'),
      kw: words(JS_KW), consts: words('true false null undefined NaN Infinity'), selfs: words('this'),
      builtins: words('string number boolean any unknown never void object symbol bigint Array Object String Number Boolean Promise Map Set Date Math JSON RegExp Error console window document'),
    },
    clike: {
      line: ['//'], block: ['/*', '*/'], classKw: words('class struct interface enum extends implements new trait impl type'), defKw: words('fn func fun def'), selfs: words('this self'),
      kw: words('abstract break case catch class const continue default do else enum extends final finally for foreach goto if implements import in instanceof interface namespace new package private protected public return static struct switch sizeof throw throws try typedef union using virtual volatile while ' +
        'fn let mut pub impl trait mod use crate match loop where as ref move dyn unsafe extern async await func go defer chan select range map var fun val when object override open companion lateinit init ' +
        'echo function include require template typename operator friend inline explicit constexpr nullptr delete auto register signed unsigned'),
      consts: words('true false null nil None nullptr NULL'),
      builtins: words('int long short char float double bool boolean void byte string String str u8 u16 u32 u64 i8 i16 i32 i64 f32 f64 usize isize Vec Option Result Some Ok Err size_t uint int32 int64 uint8 rune error any Int Long Double Float Boolean Unit Any'),
    },
    shell: {
      line: ['#'], shell: true,
      kw: words('if then else elif fi for while until do done case esac in function return exit export local readonly declare select time'),
      consts: words('true false'),
      builtins: words('echo cd ls cat grep sed awk printf read source set unset alias sudo cp mv rm mkdir chmod chown curl git npm node python pip docker'),
    },
    sql: {
      line: ['--'], block: ['/*', '*/'], nocase: true,
      kw: words('select from where and or not insert into values update set delete create table drop alter add column index view join left right inner outer full on as group by order having limit offset union all distinct case when then else end is null like in between exists primary key foreign references default unique begin commit rollback transaction with returning asc desc if replace'),
      consts: words('true false null'),
      builtins: words('int integer bigint smallint varchar char text date datetime timestamp boolean bool float double decimal numeric serial count sum avg min max now coalesce'),
    },
    ruby: {
      line: ['#'], defKw: words('def'), classKw: words('class module'), selfs: words('self'),
      kw: words('alias and begin break case class def defined? do else elsif end ensure for if in module next not or redo rescue retry return super then undef unless until when while yield require require_relative attr_accessor attr_reader puts'),
      consts: words('true false nil'), builtins: words(''),
    },
    yaml: { line: ['#'], yaml: true, kw: words(''), consts: words('true false null yes no on off ~'), builtins: words('') },
  };
  const ALIAS = {
    python: 'python', py: 'python', python3: 'python', py3: 'python',
    javascript: 'js', js: 'js', jsx: 'js', mjs: 'js', cjs: 'js', typescript: 'js', ts: 'js', tsx: 'js', node: 'js',
    java: 'clike', c: 'clike', h: 'clike', cpp: 'clike', 'c++': 'clike', cc: 'clike', hpp: 'clike', cs: 'clike', csharp: 'clike', 'c#': 'clike',
    go: 'clike', golang: 'clike', rust: 'clike', rs: 'clike', swift: 'clike', kotlin: 'clike', kt: 'clike', kts: 'clike', php: 'clike', scala: 'clike', dart: 'clike', objc: 'clike', 'objective-c': 'clike',
    sh: 'shell', bash: 'shell', shell: 'shell', zsh: 'shell', console: 'shell', shellscript: 'shell', powershell: 'shell', ps1: 'shell',
    sql: 'sql', mysql: 'sql', postgresql: 'sql', postgres: 'sql', sqlite: 'sql',
    ruby: 'ruby', rb: 'ruby', yaml: 'yaml', yml: 'yaml', toml: 'yaml', ini: 'yaml',
    json: 'json', jsonc: 'json', json5: 'json',
    html: 'markup', xml: 'markup', svg: 'markup', vue: 'markup', xhtml: 'markup', htm: 'markup',
    css: 'css', scss: 'css', less: 'css',
  };

  const NUM = /(?:0[xX][\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|(?:\d[\d_]*(?:\.\d[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?)[a-zA-Z]*/y;
  const IDENT = /[A-Za-z_$\u00c0-\uffff][\w$\u00c0-\uffff]*/y;
  const OP = /=>|->|::|\*\*=?|\/\/=?|<<=?|>>>?=?|[-+*\/%=<>!&|^~?:@]=?|&&|\|\|/y;
  const at = (re, s, i) => { re.lastIndex = i; const m = re.exec(s); return m ? m[0] : null; };

  // 汎用の字句の区切り。戻り値は [種類, 文字] の並び
  function tokenize(src, L) {
    const out = [];
    const push = (kind, t) => {
      if (!t) return;
      const last = out[out.length - 1];
      if (last && last[0] === kind) last[1] += t; else out.push([kind, t]);
    };
    let prev = ''; // 直前の意味のあるトークン(正規表現の / の見分けと、def の次の名前など)
    let prevKind = '';
    let paramDepth = -1; // def / function の引数のかっこの深さ(引数でなければ -1)
    let depth = 0;
    let expectParam = false;
    const significant = (kind, t) => { prev = t; prevKind = kind; };
    const n = src.length;
    let i = 0;
    const lineStart = (k) => k === 0 || src[k - 1] === '\n';
    while (i < n) {
      const c = src[i];
      // 空白
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') {
        let j = i;
        while (j < n && ' \t\n\r'.includes(src[j])) j++;
        push('plain', src.slice(i, j));
        i = j;
        continue;
      }
      // コメント
      const lc = L.line.find((p) => src.startsWith(p, i) && (p !== '#' || !L.shell || lineStart(i) || /\s/.test(src[i - 1])));
      if (lc) {
        const e = src.indexOf('\n', i);
        const j = e < 0 ? n : e;
        push('comment', src.slice(i, j));
        i = j;
        continue;
      }
      if (L.block && src.startsWith(L.block[0], i)) {
        const e = src.indexOf(L.block[1], i + L.block[0].length);
        const j = e < 0 ? n : e + L.block[1].length;
        push('comment', src.slice(i, j));
        i = j;
        continue;
      }
      // 文字列(Python の f"…" などの前置きを含む)
      let pre = L.prefix ? at(L.prefix, src, i) : null;
      if (pre && (i > 0 && /[\w$]/.test(src[i - 1]))) pre = null;
      const q = src[i + (pre ? pre.length : 0)];
      if (q === '"' || q === "'" || (q === '`' && L.template)) {
        if (pre) { push('prefix', pre); i += pre.length; }
        const fstr = pre && /f/i.test(pre);
        const raw = pre && /r/i.test(pre);
        const triple = L.triple && src.startsWith(q.repeat(3), i);
        const close = triple ? q.repeat(3) : q;
        push('string', close);
        let j = i + close.length;
        let buf = '';
        while (j < n) {
          if (src.startsWith(close, j)) break;
          const ch = src[j];
          if (ch === '\\' && !raw) { buf += src.slice(j, j + 2); j += 2; continue; }
          if (ch === '\n' && !triple && q !== '`') break; // 閉じていない文字列は行の終わりまで
          if ((q === '`' && ch === '$' && src[j + 1] === '{') || (fstr && ch === '{' && src[j + 1] !== '{')) {
            push('string', buf); buf = '';
            const open = q === '`' ? '${' : '{';
            push('interp', open);
            j += open.length;
            // 対応する } まで(中は式として読む)
            let d = 1, k = j;
            while (k < n && d) { if (src[k] === '{') d++; else if (src[k] === '}') d--; if (d) k++; }
            const inner = src.slice(j, k);
            if (q === '`') for (const t of tokenize(inner, L)) push(t[0], t[1]); else push('plain', inner);
            if (k < n) push('interp', '}');
            j = k + 1;
            continue;
          }
          if (fstr && ch === '{' && src[j + 1] === '{') { buf += '{{'; j += 2; continue; }
          buf += ch;
          j++;
        }
        push('string', buf);
        if (src.startsWith(close, j)) { push('string', close); j += close.length; }
        i = j;
        significant('string', q);
        continue;
      }
      // 正規表現(JavaScript。/ の前が値でないとき)
      if (L.regex && c === '/' && (!prevKind || prevKind === 'op' || (prevKind === 'punct' && prev !== ')' && prev !== ']') || (prevKind === 'keyword' && /^(return|typeof|in|of|case|delete|void|throw|yield|await)$/.test(prev)))) {
        const m = /\/(?:\\.|\[(?:\\.|[^\]\n])*\]|[^/\\\n[])+\/[a-z]*/y;
        m.lastIndex = i;
        const r = m.exec(src);
        if (r) { push('regex', r[0]); i += r[0].length; significant('regex', '/'); continue; }
      }
      // シェルの変数
      if (L.shell && c === '$') {
        const m = /\$(?:\{[^}\n]*\}|[A-Za-z_]\w*|[0-9@#?*!$-])/y;
        m.lastIndex = i;
        const r = m.exec(src);
        if (r) { push('param', r[0]); i += r[0].length; significant('param', r[0]); continue; }
      }
      // デコレーター
      if (L.decorator && c === '@' && /[A-Za-z_]/.test(src[i + 1] || '')) {
        const m = /@[\w.]+/y;
        m.lastIndex = i;
        const r = m.exec(src);
        push('func', r[0]);
        i += r[0].length;
        significant('func', r[0]);
        continue;
      }
      // 数値
      if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) {
        if (!(i > 0 && /[\w$]/.test(src[i - 1]))) {
          const t = at(NUM, src, i);
          push('constant', t);
          i += t.length;
          significant('constant', t);
          continue;
        }
      }
      // 名前
      const id = at(IDENT, src, i) || (L.shell ? at(/[\w-]+/y, src, i) : null);
      if (id) {
        let j = i + id.length;
        const key = L.nocase ? id.toLowerCase() : id;
        let kind = 'plain';
        let next = j;
        while (next < n && (src[next] === ' ' || src[next] === '\t')) next++;
        if (L.yaml && src[next] === ':' && (lineStart(i) || /^\s*(- )?$/.test(src.slice(src.lastIndexOf('\n', i - 1) + 1, i)))) kind = 'key';
        else if (L.defKw && L.defKw.has(prev) && prevKind === 'keyword') kind = 'func';
        else if (L.classKw && L.classKw.has(prev) && prevKind === 'keyword') kind = 'cls';
        else if (L.kw.has(key)) kind = 'keyword';
        else if (L.consts.has(key)) kind = 'constant';
        else if (paramDepth >= 0 && depth === paramDepth && expectParam) kind = 'param';
        else if (L.selfs && L.selfs.has(id)) kind = 'param';
        else if (src[next] === '(') kind = 'func';
        else if (L.builtins.has(key)) kind = 'builtin';
        push(kind, id);
        if (kind === 'func' && L.defKw && L.defKw.has(prev)) {
          // 次の ( からが引数
          if (src[next] === '(') { paramDepth = depth + 1; }
        }
        if (kind === 'keyword' && L.defKw && L.defKw.has(id) && L === LANGS.js && src[next] === '(') paramDepth = depth + 1; // function (a, b)
        if (paramDepth >= 0 && depth === paramDepth) expectParam = false;
        i = j;
        significant(kind, id);
        continue;
      }
      // 演算子・区切り
      const op = at(OP, src, i);
      if (op) {
        // Python のブロックを始める行末の : は区切り(Muse と同じ)。引数の型の : などは演算子
        const blockColon = L === LANGS.python && op === ':' && /^[ \t]*(#[^\n]*)?(\n|$)/.test(src.slice(i + 1, i + 200));
        push(blockColon ? 'punct' : 'op', op);
        i += op.length;
        significant('op', op);
        continue;
      }
      if ('([{'.includes(c)) {
        depth++;
        if (paramDepth === depth) expectParam = true;
      } else if (')]}'.includes(c)) {
        if (paramDepth === depth) { paramDepth = -1; expectParam = false; }
        depth = Math.max(0, depth - 1);
      } else if (c === ',' && paramDepth === depth) expectParam = true;
      push('punct', c);
      i++;
      significant('punct', c);
    }
    return out;
  }

  // JSON: キー・文字列・数値・true / false / null
  function tokenizeJSON(src) {
    const out = [];
    const re = /("(?:\\.|[^"\\\n])*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b|(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|([{}\[\],:])|([^"\d\-tfn{}\[\],:/]+|[\s\S])/g;
    for (const m of src.matchAll(re)) {
      if (m[1]) { out.push([m[2] ? 'key' : 'string', m[1]]); if (m[2]) out.push(['op', m[2]]); } else if (m[3]) out.push(['constant', m[3]]);
      else if (m[4]) out.push(['constant', m[4]]);
      else if (m[5]) out.push(['comment', m[5]]);
      else if (m[6]) out.push([m[6] === ':' ? 'op' : 'punct', m[6]]);
      else out.push(['plain', m[0]]);
    }
    return out;
  }

  // HTML / XML: タグの名前・属性の名前・属性の値・コメント
  function tokenizeMarkup(src) {
    const out = [];
    const re = /(<!--[\s\S]*?(?:-->|$))|(<\/?)([\w:.-]+)((?:\s+[\w:.@#-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?>)?|([^<]+|<)/g;
    for (const m of src.matchAll(re)) {
      if (m[1]) { out.push(['comment', m[1]]); continue; }
      if (m[6] != null) { out.push(['plain', m[6]]); continue; }
      out.push(['punct', m[2]], ['tag', m[3]]);
      for (const a of (m[4] || '').matchAll(/(\s+)([\w:.@#-]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>]+))?/g)) {
        out.push(['plain', a[1]], ['param', a[2]]);
        if (a[3]) out.push(['op', a[3]], ['string', a[4]]);
      }
      const rest = m[0].slice(m[2].length + m[3].length + (m[4] || '').length);
      if (rest) out.push(['punct', rest]);
    }
    return out;
  }

  // CSS: コメント・文字列・@規則・プロパティ・数値と単位・色
  function tokenizeCSS(src) {
    const out = [];
    let inBlock = 0;
    const re = /(\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|(@[\w-]+)|(#[\da-fA-F]{3,8}\b)|(-?(?:\d+\.?\d*|\.\d+)(?:%|[a-zA-Z]+)?)|([\w-]+)(?=\s*:(?!:))|([{}])|([:;,>+~()])|(\s+|[\s\S])/g;
    for (const m of src.matchAll(re)) {
      if (m[1]) out.push(['comment', m[1]]);
      else if (m[2]) out.push(['string', m[2]]);
      else if (m[3]) out.push(['keyword', m[3]]);
      else if (m[4] && inBlock) out.push(['constant', m[4]]);
      else if (m[5] && inBlock) out.push(['constant', m[5]]);
      else if (m[6] && inBlock) out.push(['key', m[6]]);
      else if (m[7]) { inBlock += m[7] === '{' ? 1 : -1; if (inBlock < 0) inBlock = 0; out.push(['punct', m[7]]); } else if (m[8]) out.push([m[8] === ':' ? 'op' : 'punct', m[8]]);
      else out.push(['plain', m[0]]);
    }
    return out;
  }

  const MAX = 30000; // これより長いコードは色を付けない(重くならないように)

  // Muse と同じ形(.chl-group > .chl-line(1行ずつ。最後に \n)> span)にする
  function build(tokens) {
    const group = document.createElement('div');
    group.className = 'chl-group';
    group.style.cssText = 'contain: layout style; width: fit-content; min-width: 100%;';
    let line = null;
    const newLine = () => {
      line = document.createElement('span');
      line.className = 'chl-line';
      line.style.display = 'block';
      group.append(line);
    };
    newLine();
    for (const [kind, text] of tokens) {
      const parts = text.split('\n');
      parts.forEach((t, k) => {
        if (k) { line.append('\n'); newLine(); }
        if (!t) return;
        const s = document.createElement('span');
        s.className = CLS[kind] || CLS.plain;
        s.textContent = t;
        line.append(s);
      });
    }
    line.append('\n');
    return group;
  }

  M.highlightCode = (text, lang) => {
    const name = ALIAS[String(lang || '').toLowerCase()];
    if (!name || !text || text.length > MAX) return null;
    try {
      const tokens = name === 'json' ? tokenizeJSON(text) : name === 'markup' ? tokenizeMarkup(text) : name === 'css' ? tokenizeCSS(text) : tokenize(text, LANGS[name]);
      if (tokens.map((t) => t[1]).join('') !== text) return null; // 文字を足し引きしていたら色付けしない
      return build(tokens);
    } catch (e) {
      return null;
    }
  };
})();
