/* 日本語の文章を、言葉の区切り（文節に近いところ）でだけ改行させる。
   ブラウザ任せにせず、区切りの位置に <wbr> を入れ、それ以外では改行しないようにする（.jb：word-break:keep-all）。
   こうすると Chrome・Safari・Firefox・Edge のどれでも同じところで折り返す。 */
const HIRA = /[ぁ-ゟ]/;
const KATA = /[゠-ヿㇰ-ㇿｦ-ﾟ]/;
const KANJI = /[㐀-䶿一-鿿豈-﫿々〆〇]/;
const ALNUM = /[A-Za-z0-9０-９Ａ-Ｚａ-ｚ@._%+\-#&]/;
const OPEN = /[「『（(［【〈《“〔｛]/;
const CLOSE = /[、。，．！？!?）)」』］】〉》”〕｝・：:；;…]/;
const PREFIX = /[ごお御]/; // 「ご確認」「お名前」の「ご」「お」は、後ろの漢字と離さない

const kind = c => (HIRA.test(c) ? "h" : KATA.test(c) || c === "ー" ? "k" : KANJI.test(c) ? "j" : ALNUM.test(c) ? "a" : /\s/.test(c) ? "s" : "o");

/** 改行してよい位置（その文字の前）を返す */
export function breakPoints(text) {
  const ch = [...text], out = [];
  for (let i = 1; i < ch.length; i++) {
    const p = ch[i - 1], c = ch[i], kp = kind(p), kc = kind(c);
    if (CLOSE.test(c) || kc === "s" || kp === "s") continue;
    let ok = false;
    if (CLOSE.test(p)) ok = !(/[）)」』】]/.test(p) && kc === "h"); // 「、」「。」のあと（「〜」を、のように括弧のあとの助詞とは離さない）
    else if (OPEN.test(c)) ok = kp !== "o" || !OPEN.test(p);       // 「（」「「」の前
    else if (kp === "h" && (kc === "j" || kc === "k" || kc === "a")) ok = true; // 助詞などのひらがなのあと、新しい言葉の前
    else if (kp === "h" && PREFIX.test(c) && i + 1 < ch.length && kind(ch[i + 1]) === "j") ok = true; // 「…も｜ご確認」
    // 「ご｜確認」のように、接頭の「ご」「お」と漢字の間では切らない
    if (ok && PREFIX.test(p) && kc === "j") ok = false;
    if (ok) out.push(i);
  }
  return out;
}

const SKIP = new Set(["SCRIPT", "STYLE", "TEXTAREA", "INPUT", "SELECT", "OPTION", "SVG", "CODE", "PRE"]);
const DONE = new WeakSet();
const JP = /[ぁ-ヿ㐀-鿿]/;

function processText(node) {
  if (DONE.has(node)) return;
  DONE.add(node);
  const text = node.nodeValue;
  if (!text || text.length < 6 || !JP.test(text)) return;
  const par = node.parentNode;
  if (!par || par.nodeType !== 1) return;
  // エラーや案内の短い文（.msg）は、文の終わり（。）で改行し、改行したところの「。」は消す
  if (par.closest && par.closest(".msg")) { node.nodeValue = text.replace(/。(?=.)/g, "\n").replace(/。$/, ""); return; }
  for (let el = par; el && el.nodeType === 1; el = el.parentNode) { if (SKIP.has(el.nodeName.toUpperCase()) || el.isContentEditable) return; }
  const pts = breakPoints(text);
  if (!pts.length) return;
  const ch = [...text], frag = document.createDocumentFragment();
  let last = 0;
  for (const i of pts) {
    const t = document.createTextNode(ch.slice(last, i).join("")); DONE.add(t); frag.appendChild(t);
    frag.appendChild(document.createElement("wbr"));
    last = i;
  }
  const t = document.createTextNode(ch.slice(last).join("")); DONE.add(t); frag.appendChild(t);
  par.replaceChild(frag, node);
}
function walk(root) {
  if (root.nodeType === 3) return processText(root);
  if (root.nodeType !== 1 || SKIP.has(root.nodeName.toUpperCase())) return;
  const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const list = []; for (let n = tw.nextNode(); n; n = tw.nextNode()) list.push(n);
  list.forEach(processText);
}
export function startLineBreaks() {
  document.documentElement.classList.add("jb");
  walk(document.body);
  new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(walk); }).observe(document.body, { childList: true, subtree: true });
}
