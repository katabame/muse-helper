// メッセージの「その他」ボタン(…)を、メッセージの横の中央ではなく下の端(最後の行の横)に出す(isolated world)。
// - Muse は、相手のメッセージでは吹き出しの右に、自分のメッセージでは左に、上下の中央にボタンを出す。
//   長いメッセージだと、最後まで読んだところからボタンが遠いので、吹き出しの下の端に寄せる
// - 相手のメッセージ: 吹き出しとボタンが横に並んだ行([data-message-id] .group/msg)の中で、ボタンを下にそろえる。
//   「/usage on」のトークン数(吹き出しの下の「185.1k in / 541 out」)があるときは、その分だけ上げて吹き出しの下の端に合わせる
// - 自分のメッセージ: ボタンは吹き出しの左に absolute で置かれているので、上下の中央(inset-y-0 my-auto)を下の端にする
// - 設定の「表示」→「メッセージの「その他」ボタンを下にそろえる」でオフにできる(museMoreBottom。既定はオン)。
//   タッチ操作の画面では Muse の並びが違う(ボタンが吹き出しの下に出る)ので、マウスのある画面だけで変える
MuseHelper.feature('more-bottom', () => {
  'use strict';
  const M = MuseHelper;
  const ON = 'data-mh-more-bottom';
  const MORE = 'button[aria-label="その他のオプション"]';
  const ROW = `html[${ON}] [data-message-id] .group\\/msg`;

  const style = document.createElement('style');
  style.textContent = `
    @media (hover: hover) and (pointer: fine) {
      ${ROW} > div:has(> .contents > ${MORE}) { align-self: flex-end; margin-bottom: 7px; }
      ${ROW}:has(> div:first-child > span.font-mono) > div:has(> .contents > ${MORE}) { margin-bottom: 30px; }
      ${ROW} > div > .relative > div:has(> .contents > ${MORE}) { top: auto; bottom: 7px; margin-block: 0; }
    }
  `;
  document.documentElement.appendChild(style);

  const apply = (on) => document.documentElement.toggleAttribute(ON, on);
  apply(true);
  try {
    chrome.storage.local.get(M.MORE_BOTTOM_KEY, (v) => apply(!(v && v[M.MORE_BOTTOM_KEY] === false)));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[M.MORE_BOTTOM_KEY] && M.alive()) apply(changes[M.MORE_BOTTOM_KEY].newValue !== false);
    });
  } catch (e) {}
});
