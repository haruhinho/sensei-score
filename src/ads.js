// 広告と広告ブロックへの対応
// ・ふだんは何もしない。広告を始めるときに、ビルド用の設定（Cloudflare の Build の Variables）に次を入れる
//     VITE_ADS=on            … 広告ブロックの検出を有効にする
//     VITE_ADS_WALL=hard     … 広告ブロック中は操作できないようにする（本家と同じ）。soft なら閉じられるお願いの表示だけ
// ・広告の配信元（Google AdSense など）を使うときは、worker/index.js の CSP にその配信元を足すこと
import { T } from "./i18n.js";

export const ADS = {
  enabled: import.meta.env.VITE_ADS === "on",
  wall: import.meta.env.VITE_ADS_WALL === "hard" ? "hard" : "soft",
};

// 広告ブロックの多くは「広告らしい名前の要素」を隠す。おとりの要素を置いて、隠されたかで判定する
export function detectAdblock() {
  return new Promise(resolve => {
    const bait = document.createElement("div");
    bait.className = "adsbox ad-banner ad-placement ad-unit textads banner-ads pub_300x250";
    bait.setAttribute("aria-hidden", "true");
    bait.style.cssText = "position:absolute;left:-9999px;top:-9999px;width:300px;height:250px;pointer-events:none";
    bait.innerHTML = "&nbsp;";
    document.body.appendChild(bait);
    setTimeout(() => {
      const cs = getComputedStyle(bait);
      const blocked = !bait.isConnected || bait.offsetHeight === 0 || bait.offsetParent === null || cs.display === "none" || cs.visibility === "hidden";
      bait.remove();
      resolve(blocked);
    }, 300);
  });
}

// 広告ブロックが見つかったときのお願い（hard のときは閉じられない）
export async function checkAdblock(lang) {
  if (!ADS.enabled) return;
  if (!(await detectAdblock())) return;
  const tt = k => T[lang === "en" ? "en" : "ja"][k];
  const hard = ADS.wall === "hard";
  if (!hard) { try { if (sessionStorage.getItem("kohyo.abShown")) return; sessionStorage.setItem("kohyo.abShown", "1"); } catch {} }
  const v = document.createElement("div");
  v.className = "modal abwall";
  v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true");
  v.innerHTML = `<div class="mbox">${hard ? "" : `<button type="button" class="mclose" data-x aria-label="×">×</button>`}<h2></h2><p></p><ol class="small"><li></li><li></li></ol><div class="row"><button type="button" class="btn solid" data-reload></button>${hard ? "" : `<button type="button" class="btn" data-close></button>`}</div></div>`;
  v.querySelector("h2").textContent = tt("abTitle");
  v.querySelector("p").textContent = tt("abBody");
  const li = v.querySelectorAll("li"); li[0].textContent = tt("abStep1"); li[1].textContent = tt("abStep2");
  v.querySelector("[data-reload]").textContent = tt("abReload");
  v.querySelector("[data-reload]").onclick = () => location.reload();
  const c = v.querySelector("[data-close]");
  if (c) { c.textContent = tt("abLater"); c.onclick = () => v.remove(); }
  const x = v.querySelector("[data-x]"); if (x) x.onclick = () => v.remove();
  document.body.appendChild(v);
  if (hard) document.body.classList.add("ab-locked");
}
