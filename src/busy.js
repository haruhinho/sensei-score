/* 送信や保存のあいだ、画面が止まったように見えないよう、「処理しています…」の画面を重ねる。
   ・サイトの送信（/api/…）と、データの書き込み（追加・変更・削除）が対象。読み込み（表示）は各画面の「読み込んでいます」が出る
   ・すでに画面の中に「確認しています…」などが出ているとき（.busyov）は重ねない
   ・0.25秒以内に終わるものは出さない（ちらつかないように）
   このファイルは、通信の仕組み（Supabase）より先に読み込むこと（通信の関数を包むため） */
const MSG = {
  ja: { processing: "処理しています…", ai: "AIが内容を確認しています…", upload: "ファイルを送っています…" },
  en: { processing: "Working…", ai: "AI is checking your post…", upload: "Uploading files…" },
};
// 送信先ごとの一言。null は出さない（その画面に専用の表示がある、または裏で動くもの）
const API = { "post-review": "ai", "post-school": "ai", "post-reply": "ai", "post-exam": "upload", "delete-exam": "processing",
  "delete-account": null, "claim-start": null, "claim-verify": null, "summarize": null, "translate": null };
let n = 0, timer = null, el = null, kind = "processing";
function show() {
  if (!el) {
    el = document.createElement("div"); el.className = "gbusy"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    el.innerHTML = `<div class="lbar" aria-hidden="true"><i></i></div><p></p>`;
  }
  const lang = document.documentElement.lang === "en" ? "en" : "ja";
  el.querySelector("p").textContent = MSG[lang][kind] || MSG[lang].processing;
  if (!el.isConnected) document.body.appendChild(el);
}
function hide() { if (el && el.isConnected) el.remove(); }
const orig = window.fetch.bind(window);
window.fetch = (input, init = {}) => {
  let url = "", method = "GET";
  try { url = typeof input === "string" ? input : input.url || String(input); method = String(init.method || (input && input.method) || "GET").toUpperCase(); } catch {}
  let k = null;
  const am = url.match(/\/api\/([a-z-]+)/);
  if (am) k = am[1] in API ? API[am[1]] : "processing";
  // 書き込みだけ（rpc は読み取りにも使うので除く。署名付きURLの発行も除く）
  else if (method !== "GET" && method !== "HEAD" && /\.supabase\.co\/(rest\/v1\/(?!rpc\/)|storage\/v1\/object\/(?!sign))/.test(url)) k = "processing";
  if (!k || document.querySelector(".busyov")) return orig(input, init);
  n++; kind = k;
  if (!timer) timer = setTimeout(() => { timer = null; if (n > 0 && !document.querySelector(".busyov")) show(); }, 250);
  const done = () => { n = Math.max(0, n - 1); if (!n) { clearTimeout(timer); timer = null; hide(); } };
  return orig(input, init).then(r => { done(); return r; }, e => { done(); throw e; });
};
