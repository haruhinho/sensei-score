import "./busy.js";
import { startLineBreaks } from "./linebreak.js";
import "./style.css";
import { T, LEGAL, PREFS, TERMS_VERSION } from "./i18n.js";
import { checkAdblock } from "./ads.js";
import {
  sb, configured, S, t, $, esc, str, intIn, norm, flip, fmtDate, cls, hasJa, toast, rememberUni,
  uName, uPref, pName, pAlt, dName, cName, profMatches, sameProf, uniMatches, sameUni,
  need, peek, invalidate, isErr, onDataLoaded, L, api, errText, SCATS, rowToUni, rowToProf,
} from "./core.js";

const GRADES = ["秀", "優", "良", "可", "不可"];
// 成績は「秀・優・良・可・不可」か、点数（0〜100）。点数は数字だけで保存し、表示のときに「点」を付ける
const isPts = g => /^(100|[1-9]?\d)$/.test(String(g || ""));
const TERMS = ["前期", "後期", "通年", "集中"];
const KINDS = ["期末試験", "中間試験", "小テスト", "レポート課題", "その他"];
// 読み込み中：ブランドの3色の線が左右に流れる
const LOADING = () => `<div class="loading" role="status" aria-live="polite"><div class="lbar" aria-hidden="true"><i></i></div><span>${esc(t("loading"))}</span></div>`;
const LOADFAIL = () => `<div class="notice"><b>${esc(t("loadFail"))}</b> <button class="btn sm" onclick="location.reload()">${esc(t("retry"))}</button></div>`;

/* ===================================================================
   データの取り出し（読み込み中は undefined を返し、読み終わると自動で描き直す）
   =================================================================== */
const unisAll = () => need("unis", L.unis);
const allUnis = () => { const u = unisAll(); return Array.isArray(u) ? u : []; };
const uniById = id => allUnis().find(u => u.id === id);
const profsOf = uid => need("profs:" + uid, () => L.profs(uid));
function profById(pid) {
  for (const [k, v] of cacheEntries()) if (k.startsWith("profs:") && Array.isArray(v)) { const p = v.find(x => x.id === pid); if (p) return p; }
  const one = need("prof:" + pid, () => L.prof(pid));
  return one && !isErr(one) ? one : one === null ? null : undefined;
}
function cacheEntries() { const out = []; for (const k of ["profs:" + S.ctxUni, "profs:" + S.lastUni]) { const v = peek(k); if (v) out.push([k, v]); } return out; }
const reviewsOf = pid => need("revs:" + pid, () => L.reviews(pid));
const myVerified = () => (S.MYID ? need("myver", L.myVerified) : []);
const myReports = () => (S.MYID ? need("myrep", L.myReports) : new Set());

function statsOf(rs) {
  const n = rs.length;
  if (!n) return { n: 0, rs };
  const q = rs.reduce((a, r) => a + r.q, 0) / n, d = rs.reduce((a, r) => a + r.d, 0) / n;
  const ag = rs.filter(r => r.again != null);
  const again = ag.length ? Math.round((ag.filter(r => r.again).length / ag.length) * 100) : null;
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; rs.forEach(r => dist[r.q]++);
  return { n, q: Math.round(q * 10) / 10, d: Math.round(d * 10) / 10, again, dist, rs };
}

/* ===================================================================
   ルーティング（#p.<id> など）
   =================================================================== */
window.addEventListener("resize", () => { const hd = document.querySelector("header.top"); if (hd) document.documentElement.style.setProperty("--hdr", hd.offsetHeight + "px"); });
function route() {
  const h = decodeURIComponent(location.hash.slice(1)), dot = h.indexOf(".");
  const v = dot < 0 ? h : h.slice(0, dot), id = dot < 0 ? "" : h.slice(dot + 1);
  if (v === "unis") { const i = id.indexOf("~"); if (i > 0 && id.slice(i + 1).trim()) return { v, id: id.slice(0, i), q: id.slice(i + 1) }; return { v: "home" }; }
  if (v === "find" || v === "dept") { const i = id.indexOf("~"); if (i > 0 && id.slice(i + 1).trim()) return { v, id: id.slice(0, i), q: id.slice(i + 1) }; return { v: "home" }; }
  if (v === "all") return { v, id };
  if (["u", "p", "rate", "add", "school", "srate", "exam", "removal"].includes(v)) return { v: v === "u" ? "uni" : v === "p" ? "prof" : v, id };
  if (["help", "terms", "privacy", "cookies", "copyright", "contact"].includes(v)) return { v: "legal", id: v };
  if (["guidelines", "admin", "faculty", "adduni", "me", "bye"].includes(v)) return { v };
  if (["login", "signup", "reset", "newpw"].includes(v)) return { v: "login", id: v };
  return { v: "home" };
}
function go(h) { if (location.hash === "#" + h) render(); else location.hash = h; }
/* 戻る・進むで、前の画面で見ていた位置に戻す
   履歴の1件ごとに印（k）を付け、その画面でのスクロール位置を覚えておく */
try { history.scrollRestoration = "manual"; } catch {}
const SCR = (() => { try { return JSON.parse(sessionStorage.getItem("kohyo.scr") || "{}"); } catch { return {}; } })();
const histKey = () => {
  if (history.state && history.state.k) return history.state.k;
  const k = Math.random().toString(36).slice(2, 10);
  try { history.replaceState({ ...(history.state || {}), k }, ""); } catch {}
  return k;
};
let curKey = histKey(), wantY = SCR[curKey] || null, wantUntil = Date.now() + 1600;
if (wantY) { [300, 800, 1400].forEach(ms => setTimeout(applyScroll, ms)); setTimeout(() => applyScroll(true), 2000); wantUntil = Date.now() + 2200; }
const saveScr = () => { try { sessionStorage.setItem("kohyo.scr", JSON.stringify(SCR)); } catch {} };
window.addEventListener("scroll", () => {
  if (wantY != null) return; // 位置を戻している途中は、上書きしない
  SCR[curKey] = Math.round(scrollY); clearTimeout(saveScr.t); saveScr.t = setTimeout(saveScr, 300);
}, { passive: true });
["wheel", "touchstart", "keydown"].forEach(e => window.addEventListener(e, () => (wantY = null), { passive: true }));
// 描き直すたびに、戻したい位置まで届いたかを確かめる（データが後から届いて画面が伸びる場合のため）
// （ブラウザが後から先頭へ戻すことがあるので、しばらくのあいだ何度か位置を合わせ直す）
function applyScroll(last) {
  if (wantY == null) return;
  // まだ「読み込んでいます」の画面のときは、前の位置に動かさない（読み込み表示が画面の外に出て、白い画面に見えないように）。
  // 読み込みが終わって描き直したときに、前の位置へ戻す
  if (document.querySelector("#app .loading")) { window.scrollTo(0, 0); wantUntil = Math.max(wantUntil, Date.now() + 1500); return; }
  window.scrollTo(0, wantY);
  if (last || Date.now() > wantUntil) { wantY = null; SCR[curKey] = Math.round(scrollY); }
}
window.addEventListener("hashchange", () => {
  const nv = route().v;
  // トップへ戻ったとき、開いたままのページが古い版なら、新しい版を読み込み直す（/ を開いたときと同じ画面にする）
  // （読み込み直すあいだは、ふつうの「読み込んでいます」の画面を出す）
  if (nv === "home" && Date.now() - (S.staleAt || 0) > 60e3) {
    S.staleAt = Date.now();
    appIsStale().then(s => { if (s) { $("#app").innerHTML = LOADING(); location.replace(location.pathname + location.search); } });
  }
  if (nv === "admin") invalidate("admin");
  if (nv === "me") invalidate("me", "myclaims");
  if (nv === "faculty") invalidate("myclaims");
  S.animNext = true; if (!S.keepForm) S.form = null; S.keepForm = false; S.claimEdit = false; S.claimStep = false; S.claimLocal = null; S.claimDoneLocal = false; if (!S.keepPending) S.pendingTeacher = ""; S.keepPending = false;
  const back = !!(history.state && history.state.k);
  curKey = histKey();
  wantY = back && SCR[curKey] ? SCR[curKey] : null; wantUntil = Date.now() + 1600;
  if (back && wantY) S.animNext = false;
  render();
  if (wantY == null) window.scrollTo(0, 0); else [50, 150, 400, 900].forEach(ms => setTimeout(applyScroll, ms)), setTimeout(() => applyScroll(true), 1500);
});

/* 今いるページと同じリンクを押したときは、入力中の内容を消して先頭から描き直す
   （ブラウザは同じアドレスへのリンクでは何もしないため） */
document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest("a[href^='#']"); if (!a || a.target) return;
  const h = a.getAttribute("href"), cur = location.hash || "#home";
  if (h !== cur && !(h === "#home" && route().v === "home")) return;
  e.preventDefault();
  S.form = null; S.pendingTeacher = ""; S.animNext = true; wantY = null;
  window.scrollTo(0, 0); render(); window.scrollTo(0, 0);
});

/* ===================================================================
   ヘッダー・フッター・言語
   =================================================================== */
function paintStatic() {
  document.documentElement.lang = S.LANG;
  document.title = t("brand");
  $("#brand").textContent = t("brand");
  $("#footnote").textContent = t("foot");
  // フッターの項目は、幅が狭いときも語の途中では改行しない（区切ってよい位置だけ <wbr> を入れる）
  const FBR = ["プライバシー|ポリシー", "評価|ガイドライン", "利用者情報の|外部送信に|ついて", "著作権|ポリシー", "削除依頼|（先生・大学関係者の方へ）"];
  document.querySelectorAll("[data-fl]").forEach(a => {
    const txt = t(a.dataset.fl), br = FBR.find(x => x.replace(/\|/g, "") === txt);
    if (br) a.innerHTML = br.split("|").map(esc).join("<wbr>"); else a.textContent = txt;
  });
  $("#fcopy").textContent = t("copy"); $("#fmark").textContent = t("brand");
  $("#lab-uni").textContent = t("uni"); $("#lab-prof").textContent = t("prof"); $("#lab-school").textContent = t("uni");
  $("#mode-btn").setAttribute("aria-label", t("modeAria"));
  document.querySelector('#mode-list [data-m="prof"]').textContent = t("modeProf");
  document.querySelector('#mode-list [data-m="school"]').textContent = t("modeSchool");
  $("#lang-btn").setAttribute("aria-label", t("langAria"));
  $("#lang-cur").textContent = S.LANG === "en" ? "English" : "日本語";
  document.querySelectorAll("#lang-list [data-l]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.l === S.LANG)));
}
function setLang(l) { if (l === S.LANG) return; S.LANG = l; try { localStorage.setItem("kohyo.lang", l); } catch {} paintStatic(); renderAuth(); render(); }
function renderAuth() {
  const a = $("#auth");
  if (S.AUTH === "loading") { a.textContent = t("loading"); return; }
  if (S.AUTH === "in") {
    // ログイン中は、名前を押すと「マイページ」「ログアウト」を選べるようにする（一般的なサイトのアカウントのメニューと同じ）
    a.innerHTML = `<div class="pd acct"><button type="button" class="pd-btn" id="acct-btn" aria-haspopup="menu" aria-expanded="false"><b></b></button>
      <ul class="pd-list" id="acct-list" role="menu" hidden><li><a role="menuitem" href="#me">${esc(t("me"))}</a></li><li><button type="button" role="menuitem" id="acct-out">${esc(t("signOut"))}</button></li></ul></div>`;
    a.querySelector("b").textContent = (S.ME && S.ME.name) || t("signedIn");
    const btn = a.querySelector("#acct-btn"), list = a.querySelector("#acct-list");
    const open = o => { list.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
    btn.onclick = e => { e.stopPropagation(); const o = list.hidden; closeAllPd(); open(o); };
    if (!renderAuth.closer) { renderAuth.closer = true; pdClosers.push(() => { const l = $("#acct-list"), b2 = $("#acct-btn"); if (l) { l.hidden = true; b2.setAttribute("aria-expanded", "false"); } }); }
    list.querySelector("a").onclick = () => open(false);
    a.querySelector("#acct-out").onclick = () => { open(false); doLogout(); };
    return;
  }
  a.innerHTML = `<a class="btn sm" href="#login">${esc(t("loginBtn"))}</a><a class="btn sm solid mhide" href="#signup">${esc(t("signupBtn"))}</a>`;
}

/* ログアウト：サーバーからの返事がない・失敗したときも、このブラウザからは必ずログアウトする */
async function doLogout() {
  if (doLogout.busy) return; doLogout.busy = true;
  const wait = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r({ error: { message: "timeout" } }), ms))]);
  const ov = document.createElement("div"); ov.className = "gbusy"; ov.setAttribute("role", "status");
  ov.innerHTML = `<div class="lbar" aria-hidden="true"><i></i></div><p></p>`; ov.querySelector("p").textContent = t("loggingOut");
  document.body.appendChild(ov);
  try {
    let r = await wait(sb.auth.signOut(), 6000).catch(e => ({ error: e }));
    if (r && r.error) { console.warn("signOut", r.error); r = await wait(sb.auth.signOut({ scope: "local" }), 3000).catch(e => ({ error: e })); }
    if (r && r.error || S.AUTH === "in") {
      // それでも残っているときは、保存されたログイン情報を消して読み込み直す
      try { Object.keys(localStorage).filter(k => /^sb-.+-auth-token/.test(k)).forEach(k => localStorage.removeItem(k)); sessionStorage.setItem("kohyo.outmsg", "1"); } catch {}
      location.replace(location.pathname + location.search); return;
    }
    ov.remove(); toast(t("signedOut")); go("home");
  } finally { doLogout.busy = false; }
}
try { if (sessionStorage.getItem("kohyo.outmsg")) { sessionStorage.removeItem("kohyo.outmsg"); setTimeout(() => toast(t("signedOut")), 600); } } catch {}

/* ===================================================================
   画面の描き分け
   =================================================================== */
function render() {
  const r = route(), app = $("#app");
  // ユーザー名がまだない人（メールアドレスで登録した人など）には、最初に登録してもらう
  if (S.AUTH === "in" && S.ME && !S.ME.hasName && !MODALS.length) setTimeout(askName, 0);
  // トップは「#home」付きでも、何も付かないアドレス（/）にそろえる
  if (r.v === "home" && /^#(home)?$/.test(location.hash)) { try { history.replaceState(history.state, "", location.pathname + location.search); } catch {} }
  if (!configured) { app.innerHTML = `<div class="notice"><b>Supabase is not configured.</b> Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.</div>`; return; }
  if (S.animNext) { S.animNext = false; app.classList.add("anim"); clearTimeout(render.at); render.at = setTimeout(() => app.classList.remove("anim"), 1400); }
  document.body.classList.toggle("at-home", r.v === "home" || r.v === "uni");
  $("#adminlink").hidden = !S.ISADMIN;
  S.ctxUni = null; S.ctxProf = "";
  if (r.v === "uni") rememberUni(r.id);
  if (r.v === "prof" || r.v === "rate" || r.v === "exam") { const p = profById(r.id); if (p) { S.ctxUni = p.uni; S.ctxProf = pName(p); } }
  if (r.v === "school" || r.v === "srate") { S.ctxUni = r.id; S.barMode = "school"; }
  else if (r.v === "prof" || r.v === "rate" || r.v === "exam") S.barMode = "prof";
  if (r.v === "all") { S.ctxUni = r.id; S.barMode = "prof"; }
  if (r.v === "dept" || r.v === "find") { S.ctxUni = r.id; S.barMode = "prof"; if (r.v === "find") { S.ctxProf = r.q; rememberUni(r.id); } }
  $("#bar").hidden = !["prof", "rate", "exam", "school", "srate", "dept", "find", "all"].includes(r.v);
  applyMode(); syncBar();
  // ヘッダーの高さは、検索バーの表示・非表示を決めたあとで測る（前の画面の検索バーの分だけトップが短くならないように）
  const hd = document.querySelector("header.top"); if (hd) document.documentElement.style.setProperty("--hdr", hd.offsetHeight + "px");
  // 文字の読み込みやログイン状態の表示でヘッダーの高さが変わったときも、すぐに測り直す（スマホでトップの下の欄が見えないように）
  if (hd && !render.ro && window.ResizeObserver) { render.ro = new ResizeObserver(() => document.documentElement.style.setProperty("--hdr", hd.offsetHeight + "px")); render.ro.observe(hd); }
  if (S.AUTH === "in" && !S.CONSENTED && r.v !== "legal") return renderConsent(app);
  const unis = unisAll();
  if (unis === undefined && !["legal", "guidelines", "login", "removal"].includes(r.v)) { app.innerHTML = LOADING(); return; }
  if (isErr(unis) && !["legal", "guidelines", "login", "removal"].includes(r.v)) { app.innerHTML = LOADFAIL(); return; }
  const fn = {
    home: renderHome, uni: renderFind, prof: renderProf, rate: renderRate, add: renderAdd, school: renderSchool,
    srate: renderSRate, exam: renderExamForm, removal: renderRemoval, legal: renderLegal, guidelines: renderGuide,
    admin: renderAdmin, faculty: renderFaculty, adduni: renderAddUni, all: renderAll, me: renderMe, login: renderLogin, bye: renderBye,
    dept: (a, id) => renderDept(a, id, r.q), find: (a, id) => renderResults(a, id, r.q), unis: (a, id) => renderUniResults(a, id, r.q),
  }[r.v];
  fn(app, r.id);
  applyScroll();
  focusPostLater();
}
// データが届いたときの描き直し（入力中の画面は書き換えない）
function rerenderSafe() {
  const v = route().v;
  const ae = document.activeElement;
  if (ae && ["b-uni", "b-prof", "b-school", "profq", "uniq", "c-prof", "c-uni-q"].includes(ae.id)) { if (ae.value) ae.dispatchEvent(new Event("input")); return; }
  if (document.querySelector(".modal")) return;
  if (S.form && ["rate", "add", "srate", "exam", "removal", "adduni", "faculty"].includes(v) && S.form.started) return;
  render();
}
onDataLoaded(rerenderSafe);

/* 選ぶ欄（select）：どのブラウザでも同じ見た目になるよう、開いたときの一覧を言語・評価の種類の切り替えと同じ形（.pd-list）にする。
   元の select は値と change の通知のために残し、見えないようにする（画面に select が加わったら自動でつける） */
function enhanceSelect(sel) {
  if (sel.dataset.enh) return; sel.dataset.enh = "1";
  const wrap = document.createElement("span"); wrap.className = "sel";
  sel.parentNode.insertBefore(wrap, sel); wrap.appendChild(sel);
  sel.classList.add("selhide"); sel.tabIndex = -1; sel.setAttribute("aria-hidden", "true");
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "selbtn"; btn.setAttribute("aria-haspopup", "listbox"); btn.setAttribute("aria-expanded", "false");
  const lab = sel.id && document.querySelector(`label[for="${CSS.escape(sel.id)}"]`);
  btn.setAttribute("aria-label", sel.getAttribute("aria-label") || (lab ? lab.textContent.trim() : "") || (sel.closest("label") ? sel.closest("label").textContent.trim() : ""));
  if (lab) lab.onclick = e => { e.preventDefault(); btn.focus(); };
  const list = document.createElement("ul"); list.className = "pd-list sellist"; list.setAttribute("role", "listbox"); list.hidden = true;
  wrap.append(btn, list);
  const sync = () => { const o = sel.options[sel.selectedIndex]; btn.textContent = o ? o.textContent : ""; btn.disabled = sel.disabled; };
  const close = () => { list.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  const open = () => {
    document.querySelectorAll(".sellist").forEach(l => { if (l !== list) { l.hidden = true; l.previousSibling && l.previousSibling.setAttribute("aria-expanded", "false"); } });
    closeAllPd();
    list.innerHTML = [...sel.options].map((o, i) => `<li role="none"><button type="button" role="option" data-i="${i}" aria-selected="${i === sel.selectedIndex}">${esc(o.textContent)}</button></li>`).join("");
    list.hidden = false; btn.setAttribute("aria-expanded", "true");
    const cur = list.querySelector('[aria-selected="true"]') || list.querySelector("button");
    if (cur) { cur.focus({ preventScroll: true }); cur.scrollIntoView({ block: "nearest" }); }
  };
  btn.onclick = e => { e.stopPropagation(); if (list.hidden) open(); else close(); };
  btn.onkeydown = e => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open(); } };
  list.onclick = e => {
    const b = e.target.closest("[data-i]"); if (!b) return; e.stopPropagation();
    sel.selectedIndex = +b.dataset.i; sync(); close(); btn.focus();
    sel.dispatchEvent(new Event("input", { bubbles: true })); sel.dispatchEvent(new Event("change", { bubbles: true }));
  };
  list.onkeydown = e => {
    const items = [...list.querySelectorAll("button")], i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (items[i + 1] || items[i]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (items[i - 1] || items[0]).focus(); }
    else if (e.key === "Escape" || e.key === "Tab") { close(); if (e.key === "Escape") { e.stopPropagation(); btn.focus(); } }
  };
  sel.addEventListener("change", sync);
  sync();
}
document.addEventListener("click", e => { if (!e.target.closest(".sel")) document.querySelectorAll(".sellist").forEach(l => { if (!l.hidden) { l.hidden = true; l.previousSibling.setAttribute("aria-expanded", "false"); } }); });
new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.nodeType === 1) { if (n.tagName === "SELECT") enhanceSelect(n); else n.querySelectorAll && n.querySelectorAll("select").forEach(enhanceSelect); } })
  .observe(document.body, { childList: true, subtree: true });
document.querySelectorAll("select").forEach(enhanceSelect);

// 読み込み中の画面では、トップと同じく、下の欄は色の帯だけが見えるようにする（:has が使えないブラウザ向けの印）
const markLoading = () => document.body.classList.toggle("is-loading", !!document.querySelector("#app .loading"));
new MutationObserver(markLoading).observe(document.getElementById("app"), { childList: true, subtree: true }); markLoading();

const crumb = (...parts) => `<nav class="crumb">${parts.filter(Boolean).map(([h, l]) => (h ? `<a href="${h}">${esc(l)}</a>` : `<span>${esc(l)}</span>`)).join("<span>／</span>")}</nav>`;
// 先生のページ・評価・共有の画面の道しるべ：トップ／大学／学部／先生（学部の一覧・大学へすぐ移れるように。スマホでは上の検索欄の代わり）
const deptCrumb = (p, u) => (p && p.dept ? ["#dept." + u.id + "~" + encodeURIComponent(p.dept), dName(p.dept, p.uni)] : null);
const notFound = () => `<div class="notice"><b>${esc(t("profNotFound"))}</b> <a href="#home">${esc(t("backSearch"))}</a></div>`;
const loginLink = () => ` <a href="#login">${esc(t("loginBtn"))}</a>`;

/* ===================================================================
   トップ：大学 → 先生
   =================================================================== */
function renderHome(app) {
  if (S.lastUni && !uniById(S.lastUni)) S.lastUni = null;
  if (S.lastUni && !S.changingUni) return renderFind(app, S.lastUni);
  const empty = allUnis().length === 0;
  app.innerHTML = `<section class="home">${heroHead("home")}
    <div class="fixed ph0" aria-hidden="true"></div>
    <label for="uniq">${esc(t("enterUni"))}</label>
    <input id="uniq" class="line" type="text" autocomplete="off">
    <ul class="hits" id="hits"></ul>
    <div class="after" id="uafter">${empty ? `<div class="notice">${esc(t("noUnisYet"))}</div>` : ""}</div>
  </section>`;
  const inp = $("#uniq"), out = $("#hits");
  inp.oninput = () => {
    const q = norm(inp.value);
    const hits = q ? allUnis().filter(u => uniMatches(u, q)).slice(0, 30) : [];
    out.innerHTML = hits.map(u => `<li><a href="#u.${esc(u.id)}"><span class="hm">${esc(uName(u))}</span><span class="sub hc">${esc(uPref(u))}</span></a></li>`).join("");
    $("#uafter").innerHTML = q ? `<div class="addrow"><a class="btn sm" href="#adduni" data-addu="${esc(inp.value.trim())}">＋ ${esc(t("addUniBtn"))}</a></div>` : "";
  };
  kbNav(inp, out, () => goUniResults("p", inp.value));
  typePh(inp, () => allUnis().map(uName));
  inp.focus({ preventScroll: true });
}

/* ===================================================================
   トップの演出：ロゴの文字が順に現れ、採点の赤ペンのような3色の線を引く。
   入力欄の例を打ち込むように入れ替える。
   描き直されても途中から続くように、最初に表示した時刻からの経過時間で合わせる
   =================================================================== */
const REDUCE = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
function heroHead() {
  if (!S.heroAt) S.heroAt = performance.now();
  const el = performance.now() - S.heroAt, play = el < 3200 && !REDUCE();
  let i = 0;
  const chars = [...t("brand")].map(ch => (ch === " " ? `<span class="sp"> </span>` : `<span style="--i:${i++}">${esc(ch)}</span>`)).join("");
  return `<div class="hero${play ? " play" : ""}" style="--off:-${Math.round(el)}ms">
    <div class="logo" role="img" aria-label="${esc(t("brand"))}"><span class="chars" aria-hidden="true">${chars}</span></div>
    <svg class="pen" viewBox="0 0 300 14" preserveAspectRatio="none" aria-hidden="true"><path class="p1" pathLength="100" d="M4 9 C 36 4, 66 12, 100 8"/><path class="p2" pathLength="100" d="M102 8 C 136 4, 166 12, 200 7"/><path class="p3" pathLength="100" d="M202 7 C 236 3, 266 11, 296 6"/></svg>
  </div>`;
}
/* 入力欄の例を、打ち込んでは消すように入れ替える（何か入力したら止める） */
function typePh(inp, poolFn) {
  const pick = () => { const pool = poolFn().filter(Boolean); return pool.length ? pool[Math.floor(Math.random() * pool.length)] : ""; };
  const ph = v => t(inp.id === "uniq" ? "phUni" : "phProf", v);
  if (REDUCE()) { const v = pick(); if (v) inp.placeholder = ph(v); return; }
  let word = "", n = 0, dir = 1, wait = 900;
  const loop = () => {
    if (!inp.isConnected) return;
    if (inp.value) { inp.placeholder = ""; return setTimeout(loop, 600); }
    if (!word) { word = pick(); n = 0; dir = 1; if (!word) return setTimeout(loop, 400); }
    const chars = [...word];
    n += dir;
    inp.placeholder = n > 0 ? ph(chars.slice(0, n).join("")) : "";
    let d = dir > 0 ? 110 + Math.random() * 70 : 45;
    if (dir > 0 && n >= chars.length) { dir = -1; d = 2200; }
    else if (dir < 0 && n <= 0) { word = ""; d = 500; }
    setTimeout(loop, d);
  };
  setTimeout(loop, wait);
}

function renderFind(app, uid) {
  const u = uniById(uid);
  if (!u) { S.lastUni = null; app.innerHTML = notFound(); return; }
  const profs = profsOf(uid);
  app.innerHTML = `<section class="home">${heroHead("uni")}
    <div class="fixed"><span class="k">${esc(t("uni"))}</span><a class="v" href="#school.${esc(uid)}" title="${esc(t("seeSchool", uName(u)))}">${esc(uName(u))}</a><button class="chg" id="chg">${esc(t("change"))}</button></div>
    <label for="profq">${esc(t("enterProf"))}</label>
    <input id="profq" class="line" type="text" autocomplete="off" value="${esc(S.pendingTeacher)}">
    <ul class="hits" id="phits"></ul>
    <div class="after" id="after"></div>
  </section>`;
  $("#chg").onclick = () => { S.changingUni = true; if (location.hash && location.hash !== "#home") location.hash = "home"; else render(); };
  const inp = $("#profq"), out = $("#phits"), after = $("#after");
  const draw = () => {
    const raw = inp.value.trim(), q = norm(raw);
    const cur = peek("profs:" + uid), list = Array.isArray(cur) ? cur : [];
    const hits = q ? list.filter(p => profMatches(p, q)).slice(0, 12) : [];
    out.innerHTML = hits.map(p => { const s = p.s; return `<li><a href="#p.${esc(p.id)}"><span class="hm"><span class="nm">${esc(pName(p))}</span><span class="sub">　${esc(dName(p.dept, p.uni))}</span></span><span class="sub hc">${s.n ? esc(t("scoreN", s.q.toFixed(1), s.n)) : esc(t("noReviews"))}</span></a></li>`; }).join("");
    const exact = hits.some(p => sameProf(p, [raw]));
    let html = "";
    if (cur === undefined && q) html += `<div class="small sub">${esc(t("loading"))}</div>`;
    if (S.pendingTeacher && norm(S.pendingTeacher) === q && !exact && Array.isArray(cur)) html += `<div><b>${esc(t("notRegistered", S.pendingTeacher, uName(u)))}</b></div>`;
    if (q) html += addProfLink(uid, raw, "");
    after.innerHTML = html;
  };
  inp.oninput = draw;
  kbNav(inp, out, () => goResults(uid, inp.value));
  draw();
  typePh(inp, () => { const l = peek("profs:" + uid); return Array.isArray(l) ? l.map(pName) : []; });
  inp.focus({ preventScroll: true });
}

/* 候補の操作：マウスを合わせるか矢印キーで選んだ候補だけを Enter で開く。何も選んでいない Enter は fallback */
function kbNav(inp, list, fallback) {
  let idx = -1;
  const items = () => [...list.querySelectorAll("a")];
  const mark = () => items().forEach((a, i) => a.classList.toggle("hl", i === idx));
  list.addEventListener("mouseover", e => { const a = e.target.closest("a"); if (!a) return; idx = items().indexOf(a); mark(); });
  list.addEventListener("mouseleave", () => { idx = -1; mark(); });
  inp.addEventListener("input", () => { idx = -1; });
  inp.onkeydown = e => {
    const its = items(), open = !list.hidden && its.length > 0;
    if (e.key === "ArrowDown" && open) { e.preventDefault(); idx = Math.min(its.length - 1, idx + 1); mark(); its[idx].scrollIntoView({ block: "nearest" }); }
    else if (e.key === "ArrowUp" && open) { e.preventDefault(); idx = Math.max(-1, idx - 1); mark(); }
    else if (e.key === "Enter") { e.preventDefault(); if (open && idx >= 0 && its[idx]) its[idx].click(); else fallback(); }
    else if (e.key === "Escape") inp.blur();
  };
}
// 候補の最後に置く「大学を追加」
const addUniItem = q => `<li class="additem"><a href="#adduni" data-addu="${esc(String(q || "").trim())}"><span>＋ ${esc(t("addUniBtn"))}</span></a></li>`;
// 候補を選ばずに Enter を押したときの大学の検索結果（p＝先生をさがす、s＝大学の評価）
const goUniResults = (m, q) => { q = String(q || "").trim(); if (q) go("unis." + m + "~" + q); };
function renderUniResults(app, m, q) {
  const list = allUnis().filter(u => uniMatches(u, norm(q))).slice(0, 200);
  const href = u => (m === "s" ? "#school." : "#u.") + u.id;
  app.innerHTML = `${crumb(["#home", t("top")], [null, t("searchTop")])}
  <section class="title"><h1>${esc(t("resultsTitle", q))}</h1><p>${esc(t("uniResultsCount", list.length))}</p></section>
  ${list.length ? `<ul class="hits static">${list.map(u => `<li><a href="${href(u)}"><span class="hm">${esc(uName(u))}</span><span class="sub hc">${esc(uPref(u))}</span></a></li>`).join("")}</ul>` : `<div class="notice">${esc(t("noResults"))}</div>`}
  <div class="addrow"><a class="btn sm" href="#adduni" data-addu="${esc(q)}">＋ ${esc(t("addUniBtn"))}</a></div>`;
}
const goResults = (uid, q) => { q = q.trim(); if (q && uid) { S.pendingTeacher = ""; go("find." + uid + "~" + q); } };
const addProfLink = (uid, pre, dept) => `<div class="addrow"><a class="btn sm" href="#add.${esc(uid)}" data-addp="${esc(pre || "")}" data-addd="${esc(dept || "")}">＋ ${esc(t("addProfBtn"))}</a></div>`;
document.addEventListener("click", e => {
  const a = e.target.closest("[data-addp]"); if (a) { S.addPrefill = a.dataset.addp || ""; S.addDept = a.dataset.addd || ""; }
  const u = e.target.closest("[data-addu]"); if (u) S.addUniPrefill = u.dataset.addu || "";
});

/* ===================================================================
   上部の欄（評価の種類／先生／大学）
   =================================================================== */
function syncBar() {
  const bu = $("#b-uni"), bp = $("#b-prof"), bs = $("#b-school");
  if (document.activeElement !== bu) bu.value = S.ctxUni ? uName(uniById(S.ctxUni)) : "";
  if (document.activeElement !== bp) bp.value = S.ctxProf;
  const r = route();
  if (document.activeElement !== bs) bs.value = r.v === "school" || r.v === "srate" ? uName(uniById(r.id)) : "";
  $("#dd-uni").hidden = true; $("#dd-prof").hidden = true; $("#dd-school").hidden = true;
}
function applyMode() {
  const sc = S.barMode === "school";
  $("#bar").classList.toggle("school", sc);
  $("#fld-prof").hidden = sc; $("#fld-school").hidden = !sc;
  $("#mode-cur").textContent = sc ? t("modeSchool") : t("modeProf");
  document.querySelectorAll("#mode-list [data-m]").forEach(b => b.setAttribute("aria-selected", String(b.dataset.m === S.barMode)));
}
function showSchoolHits() {
  const q = norm($("#b-school").value), dd = $("#dd-school");
  const hits = q ? allUnis().filter(u => uniMatches(u, q)).slice(0, 20) : [];
  if (!q) { dd.hidden = true; return; }
  dd.innerHTML = hits.map(u => `<li><a href="#school.${esc(u.id)}"><span>${esc(uName(u))}<span class="sub">　${esc(uPref(u))}</span></span></a></li>`).join("") + addUniItem($("#b-school").value);
  dd.hidden = false;
  dd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = () => $("#b-school").blur(); });
}
function showUniHits() {
  const q = norm($("#b-uni").value), dd = $("#dd-uni");
  const hits = q ? allUnis().filter(u => uniMatches(u, q)).slice(0, 20) : [];
  if (!q) { dd.hidden = true; return; }
  dd.innerHTML = hits.map(u => `<li><a href="#u.${esc(u.id)}" data-u="${esc(u.id)}"><span>${esc(uName(u))}</span><span class="sub">${esc(uPref(u))}</span></a></li>`).join("") + addUniItem($("#b-uni").value);
  dd.hidden = false;
  dd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = e => { if (!a.dataset.u) { $("#b-uni").blur(); return; } e.preventDefault(); pickUni(a.dataset.u); }; });
}
// 先生の名前を残したまま大学を変えたときは、その大学の同じ先生（日本語・英語どちらの表記でも）を探す
async function pickUni(uid) {
  const r = route(), cur = r.v === "prof" || r.v === "rate" ? profById(r.id) : null;
  const typed = $("#b-prof").value.trim();
  $("#b-uni").blur();
  const names = cur ? [cur.name, cur.en, typed].filter(Boolean) : typed ? [typed] : [];
  if (!names.length) { S.pendingTeacher = ""; go("u." + uid); return; }
  rememberUni(uid);
  let list = peek("profs:" + uid);
  if (!Array.isArray(list)) { try { list = await L.profs(uid); } catch { list = []; } }
  const m = list.find(p => sameProf(p, names));
  if (m) { S.pendingTeacher = ""; go("p." + m.id); return; }
  S.pendingTeacher = typed || names[0]; S.keepPending = true;
  go("u." + uid);
}
function showProfHits() {
  const q = norm($("#b-prof").value), dd = $("#dd-prof");
  const list = S.ctxUni ? profsOf(S.ctxUni) : [];
  const hits = q && Array.isArray(list) ? list.filter(p => profMatches(p, q)).slice(0, 10) : [];
  if (!hits.length) { dd.hidden = true; return; }
  dd.innerHTML = hits.map(p => `<li><a href="#p.${esc(p.id)}"><span class="hm">${esc(pName(p))}<span class="sub">　${esc(dName(p.dept, p.uni))}</span></span><span class="sub hc">${p.s.n ? p.s.q.toFixed(1) + " / 5" : esc(t("noReviews"))}</span></a></li>`).join("");
  dd.hidden = false;
  dd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = () => { S.pendingTeacher = ""; $("#b-prof").blur(); }; });
}
const pdClosers = []; const closeAllPd = () => pdClosers.forEach(f => f());
function initBar() {
  const bu = $("#b-uni"), bp = $("#b-prof"), bs = $("#b-school");
  bu.oninput = showUniHits; bp.oninput = showProfHits; bs.oninput = showSchoolHits;
  bu.onfocus = () => bu.select(); bp.onfocus = () => { if (bp.value) showProfHits(); }; bs.onfocus = () => bs.select();
  kbNav(bu, $("#dd-uni"), () => { const q = bu.value; bu.blur(); goUniResults("p", q); });
  kbNav(bp, $("#dd-prof"), () => { const q = bp.value; bp.blur(); goResults(S.ctxUni, q); });
  kbNav(bs, $("#dd-school"), () => { const q = bs.value; bs.blur(); goUniResults("s", q); });
  bu.onblur = () => { $("#dd-uni").hidden = true; bu.value = S.ctxUni ? uName(uniById(S.ctxUni)) : ""; };
  bp.onblur = () => { $("#dd-prof").hidden = true; };
  bs.onblur = () => { $("#dd-school").hidden = true; };
  const pulldown = (btn, list) => {
    const open = o => { list.hidden = !o; btn.setAttribute("aria-expanded", String(o)); };
    btn.onclick = e => { e.stopPropagation(); const o = list.hidden; closeAllPd(); open(o); };
    pdClosers.push(() => open(false));
    return open;
  };
  const openList = pulldown($("#mode-btn"), $("#mode-list"));
  const openLang = pulldown($("#lang-btn"), $("#lang-list"));
  document.addEventListener("click", e => { if (!e.target.closest(".pd")) closeAllPd(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape") closeAllPd(); });
  $("#mode-list").querySelectorAll("[data-m]").forEach(b => (b.onclick = () => {
    openList(false); const m = b.dataset.m; if (m === S.barMode) return;
    S.barMode = m; applyMode();
    if (m === "prof") { const r = route(); if (r.v === "school" || r.v === "srate") { S.ctxUni = r.id; syncBar(); } bp.focus(); }
    else { bs.value = ""; bs.focus(); }
  }));
  $("#lang-list").querySelectorAll("[data-l]").forEach(b => (b.onclick = () => { openLang(false); setLang(b.dataset.l); }));
}

/* ===================================================================
   先生のページ
   =================================================================== */
function renderProf(app, pid) {
  const p = profById(pid);
  if (p === undefined) { app.innerHTML = LOADING(); return; }
  if (!p) { app.innerHTML = notFound(); return; }
  const u = uniById(p.uni) || { id: p.uni, name: "", en: "" };
  const rs = reviewsOf(pid);
  if (rs === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(rs)) { app.innerHTML = LOADFAIL(); return; }
  const s = statsOf(rs), alt = pAlt(p);
  // 管理者には、非表示にしたレビュー・過去問も「非表示」の印を付けて見せる（数や集計には入れない）
  const hrs = S.ISADMIN ? need("hrevs:" + pid, () => L.hiddenRevs(pid)) : null;
  const revList = Array.isArray(hrs) && hrs.length ? [...rs, ...hrs].sort((a, b) => new Date(b.at) - new Date(a.at)) : rs;
  const courses = [...new Set(revList.map(r => r.course))];
  if (S.profCourse && !courses.includes(S.profCourse)) S.profCourse = "";
  const exams = S.MYID ? need("exams:" + pid, () => L.exams(pid)) : null;
  const hex = S.ISADMIN ? need("hexams:" + pid, () => L.hiddenExams(pid)) : null;
  const examList = Array.isArray(exams) && Array.isArray(hex) && hex.length ? [...exams, ...hex].sort((a, b) => b.year - a.year || new Date(b.created_at) - new Date(a.created_at)) : exams;
  app.innerHTML = `
  ${crumb(["#home", t("top")], ["#u." + u.id, uName(u)], deptCrumb(p, u), [null, pName(p)])}
  <section class="ph">
    <div>
      <div class="score"><span class="n ${cls(s.n ? s.q : null)}">${s.n ? s.q.toFixed(1) : "—"}</span><span class="of">/ 5</span></div>
      <div class="basis">${esc(t("basis", s.n))}</div>
      <h1 class="pname">${esc(pName(p))}</h1>
      ${alt ? `<div class="altname">${esc(alt)}</div>` : ""}
      <p class="pmeta">${p.dept ? `<a href="#dept.${esc(u.id)}~${encodeURIComponent(p.dept)}" title="${esc(t("deptListOf", dName(p.dept, p.uni)))}">${esc(dName(p.dept, p.uni))}</a>` : esc(t("deptUnset"))}　<a href="#school.${esc(u.id)}" title="${esc(t("schoolEvalOf", uName(u)))}">${esc(uName(u))}</a></p>
      ${s.n ? `<div class="figs"><div><b>${s.again != null ? s.again + "%" : "—"}</b><span>${esc(t("again"))}</span></div><div><b>${s.d.toFixed(1)}</b><span>${esc(t("diff5"))}</span></div></div>` : ""}
      <div class="row" style="margin-top:20px">${S.AUTH === "in" ? `<a class="btn solid ratebtn" href="#rate.${esc(pid)}">${esc(t("rateThis"))}</a><a class="btn" href="#exam.${esc(pid)}">${esc(t("shareExam"))}</a>${favBtn(pid)}` : `<div class="notice">${esc(t("needLoginRate"))}${loginLink()}</div>`}</div>
      ${S.ISADMIN ? `<div class="row" style="margin-top:14px">${p.hidden ? `<span class="mark warn">${esc(t("profHiddenNote"))}</span>${adminHide("professors", p.id, null, true)}` : adminHide("professors", p.id, t("adminHidePage"))}</div>` : ""}
      <a class="rmlink" href="#removal.${esc(pid)}">${esc(t("removalFromProf"))}</a>
    </div>
    <div style="display:flex;flex-direction:column;gap:28px">
      ${s.n ? `<div class="dist"><h3>${esc(t("dist"))}<span>${esc(t("countN", s.n))}</span></h3>${distChart(s)}</div>` : ""}
      <div class="sum" id="sum" hidden></div>
    </div>
  </section>
  <section>
    <div class="tabs" role="tablist">
      <button role="tab" id="t-rev" aria-selected="${S.profTab === "rev"}">${esc(t("tabRev"))} ${s.n}</button>
      <button role="tab" id="t-exam" aria-selected="${S.profTab === "exam"}">${esc(t("tabExam"))}${Array.isArray(exams) ? " " + exams.length : ""}</button>
    </div>
    ${S.profTab === "rev" && courses.length > 1 ? `<div class="tabtools"><select id="cf" aria-label="${esc(t("filterCourse"))}"><option value="">${esc(t("allCourses"))}</option>${courses.map(c => `<option value="${esc(c)}" ${c === S.profCourse ? "selected" : ""}>${esc(cName(c))}</option>`).join("")}</select></div>` : ""}
    <div id="tabbody"></div>
  </section>`;
  const cf = $("#cf"); if (cf) cf.onchange = () => { S.profCourse = cf.value; drawRevs(p, revList); };
  $("#t-rev").onclick = () => { S.profTab = "rev"; renderProf(app, pid); };
  $("#t-exam").onclick = () => { S.profTab = "exam"; renderProf(app, pid); };
  if (S.profTab === "rev") { $("#tabbody").innerHTML = '<div id="revs"></div>'; drawRevs(p, revList); }
  else drawExams(p, examList);
  drawSum(p, s, rs);
}
function distChart(s) {
  const max = Math.max(...[1, 2, 3, 4, 5].map(k => s.dist[k]), 1), q5 = t("q5");
  return `<div class="hchart" role="img" aria-label="${esc(t("dist"))}">${[5, 4, 3, 2, 1].map(k => { const c = s.dist[k];
    return `<div class="hrow"><span>${k}　${esc(q5[k])}</span><span class="track"><i style="width:${(c / max) * 100}%;--i:${5 - k}"></i></span><span class="c">${c}</span></div>`; }).join("")}</div>`;
}
function drawRevs(p, rs) {
  const list = rs.filter(r => !S.profCourse || r.course === S.profCourse);
  const el = $("#revs"), G = t("grades");
  const replies = need("replies:" + p.id, () => L.replies(p.id)) || {};
  const canReply = (myVerified() || []).includes?.(p.id);
  el.innerHTML = list.length ? list.map(r => `
    <article class="rev${r.hidden ? " ishidden" : ""}" data-post="${esc(r.id)}">
      <div class="sc"><div><small>${esc(t("ov"))}</small><span class="sq ${cls(r.q)}">${r.q.toFixed(1)}</span></div><div><small>${esc(t("diff"))}</small><span class="sq plain">${r.d.toFixed(1)}</span></div></div>
      <div class="bd">
        <div class="l1"><span class="course">${r.hidden ? `<span class="mark warn">${esc(t("hiddenMark"))}</span>` : ""}${esc(cName(r.course))}</span><span class="date">${fmtDate(r.at)}${r.edited ? `<span class="edited">${esc(t("editedMark"))}</span>` : ""}</span></div>
        <div class="at">${r.again != null ? `<span>${esc(t("again"))}<b>${esc(r.again ? t("yes") : t("no"))}</b></span>` : ""}${r.att != null ? `<span>${esc(t("att"))}<b>${esc(r.att ? t("req") : t("opt"))}</b></span>` : ""}${r.grade ? `<span>${esc(t("grade"))}<b>${esc(isPts(r.grade) ? t("gradePts", r.grade) : G[r.grade] || r.grade)}</b></span>` : ""}</div>
        ${r.text ? trP(r.id, r.text, "note") : ""}${replyHTML(r, replies[r.id], canReply)}
        <div class="ft">${trB(r.id, r.text)}<span class="ftr">${r.mine ? `<span class="mark me">${esc(t("mine"))}</span>${r.hidden ? "" : `<a class="del edl" href="#rate.${esc(p.id)}">${esc(t("edit"))}</a>`}<button class="del" data-del="${esc(r.id)}">${esc(t("del"))}</button>` : r.hidden ? "" : reportBtn("review", r.id)}${S.ISADMIN ? adminHide("reviews", r.id, null, r.hidden) + adminDel("review", r.id) : ""}</span></div>
      </div>
    </article>`).join("") : `<div class="notice" style="margin-top:16px">${esc(rs.length ? t("noRevCourse") : t("noRev"))}</div>`;
  el.querySelectorAll("[data-del]").forEach(b => (b.onclick = async () => {
    if (!(await askDelete(t("cfReview")))) return;
    const { error } = await sb.from("reviews").delete().eq("id", b.dataset.del);
    if (error) return toast(t("delFail"));
    invalidate("myrev", "revs:" + p.id, "hrevs:" + p.id, "profs:" + p.uni, "prof:" + p.id, "me"); toast(t("deleted")); render();
  }));
}

/* ---------- 先生からの返信 ---------- */
function replyHTML(r, x, canReply) {
  if (x) return `<div class="reply"><div class="rh"><b>${esc(t("replyFrom"))}</b><span class="mark ok">${esc(t("selfMark"))}</span><span class="date">${fmtDate(x.at)}</span>${x.mine ? `<button class="del" data-rdel="${esc(r.id)}">${esc(t("delReply"))}</button>` : ""}</div>${trP("rp_" + r.id, x.text)}${trB("rp_" + r.id, x.text)}</div>`;
  // 自分で書いたレビューには返信できない（先生ご本人の投稿は認めていないため）
  if (canReply && !r.mine) return `<div><button class="btn sm" data-reply="${esc(r.id)}" data-rprof="${esc(r.profId)}">${esc(t("reply"))}</button></div>`;
  return "";
}
document.addEventListener("click", async e => {
  const a = e.target.closest("[data-reply]"); if (a) { openReply(a.dataset.reply, a.dataset.rprof); return; }
  const d = e.target.closest("[data-rdel]");
  if (d) {
    if (!(await askDelete(t("cfReply")))) return;
    const { error } = await sb.from("replies").delete().eq("review_id", d.dataset.rdel);
    if (error) return toast(t("delFail"));
    invalidate("replies"); toast(t("deleted")); render();
  }
});
function openReply(revId, profId) {
  const rs = peek("revs:" + profId); const r = Array.isArray(rs) && rs.find(x => x.id === revId); if (!r) return;
  const v = modal(`<form class="mbox" novalidate>
    <h2>${esc(t("replyTitle"))}</h2><p class="small sub">${esc(t("replyLead"))}</p><p class="quote">${esc(r.text)}</p>
    <label class="lb small" for="rpl"><b>${esc(t("reply"))}</b> <span class="sub">${esc(t("replyRule"))}</span></label>
    <textarea id="rpl" class="ruled" maxlength="300" rows="1"></textarea><div id="rpl-check"></div>
    <div class="row"><button class="btn solid" type="submit">${esc(t("post"))}</button><span class="msg" id="rpl-msg"></span></div></form>`);
  const ta = v.querySelector("#rpl"); ta.focus();
  v.querySelector("form").onsubmit = async e => {
    e.preventDefault(); const msg = v.querySelector("#rpl-msg"); msg.classList.remove("ng");
    const text = ta.value.trim(), n = [...text].length;
    if (n < 10 || n > 300) { msg.textContent = t("eReply"); msg.classList.add("ng"); return; }
    msg.textContent = t("aiChecking");
    try {
      const res = await api("post-reply", { reviewId: revId, text, lang: S.LANG });
      if (!res.ok) { msg.textContent = ""; checkBox(v.querySelector("#rpl-check"), res.check, ta, 300); return; }
      v.remove(); invalidate("replies"); toast(t("replyPosted")); render();
    } catch (err) { msg.textContent = errText(err); msg.classList.add("ng"); }
  };
}

/* ---------- 翻訳 ---------- */
const TRSRC = {}, TR = {};
const needsTr = s => !!s && (S.LANG === "en" ? hasJa(s) : !hasJa(s) && /[A-Za-z]{3}/.test(s));
function trP(id, text, klass) { TRSRC[id] = text; const st = TR[id + "|" + S.LANG]; return `<p class="${klass || ""}" data-trp="${esc(id)}">${esc(st && st.on && st.t ? st.t : text)}</p>`; }
function trB(id, text) {
  if (S.AUTH !== "in" || !needsTr(text)) return "";
  const st = TR[id + "|" + S.LANG];
  return `<button class="trb" data-tr="${esc(id)}">${st && st.busy ? t("translating") : st && st.on ? t("original") : t("translate")}</button>`;
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-tr]"); if (!b) return;
  const id = b.dataset.tr, k = id + "|" + S.LANG, src = TRSRC[id]; if (!src) return;
  const st = TR[k] || (TR[k] = { t: null, on: false, busy: false });
  const p = document.querySelector(`[data-trp="${CSS.escape(id)}"]`);
  if (st.busy) return;
  if (st.t) { st.on = !st.on; if (p) p.textContent = st.on ? st.t : src; b.textContent = st.on ? t("original") : t("translate"); return; }
  st.busy = true; b.textContent = t("translating"); b.disabled = true;
  try {
    const res = await api("translate", { text: src, target: S.LANG });
    st.t = res.text; st.on = true; if (p && p.isConnected) p.textContent = st.t; if (b.isConnected) b.textContent = t("original");
  } catch { if (b.isConnected) b.textContent = t("trFail"); }
  finally { st.busy = false; if (b.isConnected) b.disabled = false; }
});

/* ---------- AI要約 ----------
   レビューが2件以上あるときだけ表示する。レビューが変わったら（追加・削除・非表示）、ページを開いた人の画面から自動で作り直す。
   作り直すかどうかはサーバーが「公開中のレビューの署名」で判断するので、何度開いてもAIの費用は増えない */
const SUM_TRIED = new Set();
async function revSig(ids) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([...ids].sort().join(",")));
  return [...new Uint8Array(buf)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join("");
}
function drawSum(p, s, rs) {
  const box = $("#sum"); if (!box) return;
  if (s.n < 2) { box.hidden = true; box.innerHTML = ""; return; }
  const all = need("sum:" + p.id, () => L.summary(p.id));
  const sum = all && !isErr(all) ? all[S.LANG] : null;
  const lines = sum && Array.isArray(sum.lines) ? sum.lines.filter(l => typeof l === "string").slice(0, 5) : null;
  const show = (fresh) => {
    if (!box.isConnected) return;
    box.hidden = false;
    box.innerHTML = `<h3>${esc(t("sumTitle"))}<span>${esc(t("sumBy"))}</span></h3><div id="sumb">${lines && fresh ? `<ol>${lines.map(l => `<li>${esc(l)}</li>`).join("")}</ol>` : `<div class="meta">${esc(t("sumMaking"))}</div>`}</div>`;
  };
  if (all === undefined) { box.hidden = true; return; }
  revSig(rs.map(r => r.id)).then(sig => {
    const key = p.id + "|" + S.LANG + "|" + sig;
    if (lines && sum.sig === sig) return show(true);
    // すでに作り直しを頼んだあと（ほかの人が作成中など）は、前の要約があればそれを出しておく
    if (SUM_TRIED.has(key)) { if (lines) show(true); else box.hidden = true; return; }
    SUM_TRIED.add(key); show(false);
    const again = () => { invalidate("sum:" + p.id); if (route().v === "prof" && route().id === p.id) render(); };
    api("summarize", { professorId: p.id, lang: S.LANG })
      .then(res => { if (res && res.busy) setTimeout(() => { SUM_TRIED.delete(key); again(); }, 21000); again(); })
      .catch(() => { if (lines) show(true); else if (box.isConnected) box.hidden = true; });
  }).catch(() => { if (lines) show(true); else box.hidden = true; });
}

/* ===================================================================
   先生を評価する
   =================================================================== */
function marks(id, opts, cur) {
  return `<div class="marks" id="${id}">${opts.map(([v, n, l]) => `<button type="button" class="mk" data-v="${esc(v)}" aria-pressed="${cur === v}"><span class="o">${esc(n)}</span><span class="t">${esc(l)}</span></button>`).join("")}</div>`;
}
function chips(id, opts, cur, label) {
  return `<div class="chips" id="${id}">${opts.map(o => `<button type="button" data-v="${esc(o)}" aria-pressed="${cur === o}">${esc(label ? label(o) : o)}</button>`).join("")}</div>`;
}
function bindChoice(id, set, required) {
  $("#" + id).querySelectorAll("button").forEach(b => (b.onclick = () => {
    const cur = b.getAttribute("aria-pressed") === "true";
    const v = cur && !required ? null : b.dataset.v;
    set(v); S.form.started = true;
    $("#" + id).querySelectorAll("button").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.v === v)));
  }));
}
function checkBox(el, c, ta, max) {
  if (!c) { el.innerHTML = ""; return; }
  const reasons = c.reasons && c.reasons.length ? `<ul>${c.reasons.map(r => `<li>${esc(r)}</li>`).join("")}</ul>` : "";
  if (c.verdict === "revise") {
    el.innerHTML = `<div class="check warn"><b>${esc(t("chkRevise"))}</b>${reasons}${c.suggestion ? `<div class="small sub">${esc(t("altLabel"))}</div><div class="alt">${esc(c.suggestion)}</div><div class="row"><button type="button" class="btn sm" data-use>${esc(t("useAlt"))}</button></div>` : ""}</div>`;
    const b = el.querySelector("[data-use]");
    if (b) b.onclick = () => { ta.value = c.suggestion.slice(0, max); ta.dispatchEvent(new Event("input")); el.innerHTML = ""; toast(t("altUsed")); };
  } else {
    el.innerHTML = `<div class="check ng"><b>${esc(c.verdict === "reject" ? t("chkReject") : t("chkLocal"))}</b>${reasons}${c.verdict === "reject" ? `<div class="small sub">${esc(t("chkHelp"))}</div>` : ""}</div>`;
  }
  el.scrollIntoView({ behavior: "smooth", block: "center" });
}
function renderRate(app, pid) {
  const p = profById(pid);
  if (p === undefined) { app.innerHTML = LOADING(); return; }
  if (!p) { app.innerHTML = notFound(); return; }
  const u = uniById(p.uni) || { id: p.uni };
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#p." + pid, "← " + pName(p)])}<div class="notice"><b>${esc(t("needLoginRate"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  // 同じ先生へのレビューは1アカウント（1メールアドレス）につき1件まで
  // すでにこの先生のレビューがあるときは、新しく書くのではなく、そのレビューを編集する
  const mine = need("myrev:" + pid, async () => { const { data, error } = await sb.from("reviews").select("id,course,quality,difficulty,would_take_again,attendance_required,grade,body,status").eq("professor_id", pid).eq("user_id", S.MYID).limit(1); if (error) throw error; return data[0] || null; });
  if (mine === undefined) { app.innerHTML = LOADING(); return; }
  if ((myVerified() || []).includes?.(pid)) { app.innerHTML = `${crumb(["#home", t("top")], ["#p." + pid, pName(p)], [null, t("evalCrumb")])}<div class="notice"><b>${esc(t("eSelfReview"))}</b></div>`; return; }
  if (mine && mine.status !== "published") { const u0 = uniById(p.uni); app.innerHTML = `${crumb(["#home", t("top")], u0 ? ["#u." + u0.id, uName(u0)] : null, u0 ? deptCrumb(p, u0) : null, ["#p." + pid, pName(p)], [null, t("evalCrumb")])}<div class="notice"><b>${esc(t("editLockedHidden"))}</b></div>${S.ISADMIN ? `<div class="row">${adminHide("reviews", mine.id, null, true)}</div>` : ""}`; return; }
  if (!S.form || S.form.kind !== "rate" || S.form.pid !== pid) S.form = mine
    ? { kind: "rate", pid, editId: mine.id, course: mine.course, q: mine.quality, d: mine.difficulty, again: mine.would_take_again, att: mine.attendance_required, grade: mine.grade || "", gradePt: isPts(mine.grade), text: mine.body || "" }
    : { kind: "rate", pid, course: "", q: null, d: null, again: null, att: null, grade: "", text: "" };
  const f = S.form, rs = peek("revs:" + pid);
  const courses = Array.isArray(rs) ? [...new Set(rs.map(r => r.course))] : [];
  const q5 = t("q5"), d5 = t("d5"), G = t("grades");
  app.innerHTML = `
  ${crumb(["#home", t("top")], ["#u." + u.id, uName(u)], deptCrumb(p, u), ["#p." + pid, pName(p)], [null, t("evalCrumb")])}
  <section class="title"><h1>${esc(f.editId ? t("rateEditTitle", pName(p)) : t("rateTitle", pName(p)))}</h1><p>${esc(f.editId ? t("rateEditLead") : t("rateLead"))} <a href="#guidelines">${esc(t("guideTitle"))}</a></p></section>
  <form id="rf" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><label class="lb" for="f-course">${esc(t("course"))}</label>
        <div><input id="f-course" type="text" list="cl" maxlength="60" value="${esc(f.course)}"><datalist id="cl">${courses.map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist></div></div>
      <div class="q"><span class="lb">${esc(t("ov"))}</span>${marks("f-q", [1, 2, 3, 4, 5].map(k => [String(k), k, q5[k]]), f.q == null ? null : String(f.q))}</div>
      <div class="q"><span class="lb">${esc(t("diff"))}</span>${marks("f-d", [1, 2, 3, 4, 5].map(k => [String(k), k, d5[k]]), f.d == null ? null : String(f.d))}</div>
      <div class="q"><span class="lb">${esc(t("againQ"))}</span>${chips("f-again", ["1", "0"], f.again == null ? null : f.again ? "1" : "0", v => (v === "1" ? t("yes") : t("no")))}</div>
      <div class="q"><span class="lb">${esc(t("att"))}</span>${chips("f-att", ["1", "0"], f.att == null ? null : f.att ? "1" : "0", v => (v === "1" ? t("req") : t("opt")))}</div>
      <div class="q"><span class="lb">${esc(t("gradeQ"))}</span><div style="min-width:0">${chips("f-grade", [...GRADES, "pt"], f.gradePt ? "pt" : f.grade || null, g => (g === "pt" ? t("gradeByPts") : S.LANG === "en" ? `${G[g]}（${g}）` : g))}
        <div class="ptrow" id="f-ptw" ${f.gradePt ? "" : "hidden"}><input id="f-pts" type="text" inputmode="numeric" maxlength="3" autocomplete="off" aria-label="${esc(t("gradeByPts"))}" value="${esc(isPts(f.grade) ? f.grade : "")}"><span>${esc(t("gradePtsUnit"))}</span></div></div></div>
      <div class="q"><label class="lb" for="f-text">${esc(t("comment"))}<small>${esc(t("commentRule"))}</small></label>
        <div><div class="letter"><textarea id="f-text" maxlength="400" rows="4">${esc(f.text)}</textarea></div><div class="cnt" id="f-cnt"></div></div></div>
    </div>
    <div id="f-check"></div>
    <div class="row"><button class="btn solid" type="submit" id="f-sub">${esc(t("submitAI"))}</button><a class="btn" href="#p.${esc(pid)}">${esc(t("cancel"))}</a><span class="msg" id="f-msg"></span></div>
  </form>`;
  bindChoice("f-q", v => (f.q = v == null ? null : Number(v)), true);
  bindChoice("f-d", v => (f.d = v == null ? null : Number(v)), true);
  bindChoice("f-again", v => (f.again = v == null ? null : v === "1"));
  bindChoice("f-att", v => (f.att = v == null ? null : v === "1"));
  const ptw = $("#f-ptw"), pts = $("#f-pts");
  bindChoice("f-grade", v => {
    f.gradePt = v === "pt"; ptw.hidden = !f.gradePt;
    if (f.gradePt) { f.grade = isPts(pts.value) ? String(+pts.value) : ""; pts.focus(); } else f.grade = v || "";
  });
  pts.oninput = () => { pts.value = pts.value.replace(/\D/g, "").slice(0, 3); f.grade = isPts(pts.value) ? String(+pts.value) : ""; S.form.started = true; };
  $("#f-course").oninput = e => { f.course = e.target.value; f.started = true; };
  const ta = $("#f-text"), cnt = () => { const n = [...ta.value].length; $("#f-cnt").textContent = t("cnt", n, 350); $("#f-cnt").classList.toggle("over", n > 350); };
  ta.oninput = () => { f.text = ta.value; f.started = true; cnt(); }; cnt();
  $("#rf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#f-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
    const course = f.course.trim(), text = f.text.trim(), len = [...text].length;
    if (!course) return setMsg(t("eCourse"), 1);
    if (!f.q) return setMsg(t("eQ"), 1);
    if (!f.d) return setMsg(t("eD"), 1);
    if (f.gradePt && !isPts(f.grade)) { $("#f-pts").focus(); return setMsg(t("ePts"), 1); }
    if (len > 350) return setMsg(t("eLong"), 1);
    S.busy = true; const btn = $("#f-sub"); btn.disabled = true; setMsg(len ? t("aiChecking") : t("posting"));
    try {
      const res = await api("post-review", { editId: f.editId || undefined, professorId: pid, course, quality: f.q, difficulty: f.d, again: f.again, att: f.att, grade: f.grade || null, text, lang: S.LANG });
      if (!res.ok) { setMsg(""); checkBox($("#f-check"), res.check, ta, 350); return; }
      S.form = null; S.profCourse = ""; invalidate("myrev", "revs:" + pid, "profs:" + p.uni, "prof:" + pid, "me");
      go("p." + pid); toast(f.editId ? t("editedT") : t("postedAI"));
    } catch (err) { setMsg(errText(err), 1); }
    finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
  };
}

/* ===================================================================
   検索結果・学部の一覧
   =================================================================== */
function roster(list, showDept) {
  return `<div class="roster">
    <div class="rrow rhd"><span>${esc(t("ov"))}</span><span>${esc(t("name"))}</span><span class="wide">${showDept ? esc(t("dept")) : ""}</span><span class="wide num">${esc(t("count"))}</span><span class="wide num">${esc(t("again"))}</span><span class="wide num">${esc(t("diff"))}</span></div>
    ${list.map(p => { const s = p.s; return `<a class="rrow" href="#p.${esc(p.id)}">
      <span class="sq ${cls(s.n ? s.q : null)}">${s.n ? s.q.toFixed(1) : "—"}</span>
      <span class="nm">${esc(pName(p))}<span class="mob">${showDept ? esc(dName(p.dept, p.uni)) + "　" : ""}${esc(s.n ? t("mobLine", s.n, s.again ?? "—", s.d.toFixed(1)) : t("noReviews"))}</span></span>
      <span class="wide small">${showDept ? esc(dName(p.dept, p.uni)) : ""}</span>
      <span class="wide num">${s.n || "—"}</span>
      <span class="wide num">${s.n && s.again != null ? s.again + "%" : "—"}</span>
      <span class="wide num">${s.n ? s.d.toFixed(1) : "—"}</span>
    </a>`; }).join("")}</div>`;
}
const byScore = (a, b) => (b.s.n ? 1 : 0) - (a.s.n ? 1 : 0) || (b.s.q || 0) - (a.s.q || 0) || pName(a).localeCompare(pName(b), S.LANG);
function renderResults(app, uid, q) {
  const u = uniById(uid); if (!u) { app.innerHTML = notFound(); return; }
  const profs = profsOf(uid);
  if (profs === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(profs)) { app.innerHTML = LOADFAIL(); return; }
  const list = profs.filter(p => profMatches(p, norm(q))).sort(byScore);
  app.innerHTML = `${crumb(["#home", t("top")], ["#school." + uid, uName(u)], [null, t("searchTop")])}
  <section class="title"><h1>${esc(t("resultsTitle", q))}</h1><p>${esc(t("resultsCount", uName(u), list.length))}</p></section>
  ${list.length ? roster(list, true) : `<div class="notice">${esc(t("noResults"))}</div>`}
  ${addProfLink(uid, q, "")}`;
}
function renderDept(app, uid, dept) {
  const u = uniById(uid); if (!u) { app.innerHTML = notFound(); return; }
  const profs = profsOf(uid);
  if (profs === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(profs)) { app.innerHTML = LOADFAIL(); return; }
  const list = profs.filter(p => p.dept === dept).sort(byScore);
  app.innerHTML = `${crumb(["#home", t("top")], ["#school." + uid, uName(u)], [null, dName(dept, uid)])}
  <section class="title"><h1>${esc(dName(dept, uid))}</h1><p>${esc(t("deptMembers", uName(u), list.length))}</p></section>
  ${list.length ? pagedRoster("d:" + uid + "|" + dept, list, false) : `<div class="notice">${esc(t("noDeptProfs"))}</div>`}
  ${addProfLink(uid, "", dept)}`;
  bindMore(app);
}
/* 一覧は少しずつ表示する。最初は PAGE 人、「もっと見る」で PAGE 人ずつ増やす（戻ったときに同じ数で開くよう覚えておく） */
const PAGE = 30;
S.shown = S.shown || {};
function pagedRoster(key, list, showDept) {
  const n = Math.min(list.length, S.shown[key] || PAGE);
  return `${roster(list.slice(0, n), showDept)}${n < list.length ? `<div class="morebar"><span class="sub small">${esc(t("shownOf", n, list.length))}</span><button class="btn" type="button" data-more="${esc(key)}">${esc(t("showMoreN", Math.min(PAGE, list.length - n)))}</button></div>` : ""}`;
}
function bindMore(app) {
  app.querySelectorAll("[data-more]").forEach(b => (b.onclick = () => {
    const k = b.dataset.more; S.shown[k] = (S.shown[k] || PAGE) + PAGE;
    const y = scrollY; render(); window.scrollTo(0, y);
  }));
}
/* 大学の教員一覧（学部で絞り込み可） */
function renderAll(app, uid) {
  const u = uniById(uid); if (!u) { app.innerHTML = notFound(); return; }
  const profs = profsOf(uid);
  if (profs === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(profs)) { app.innerHTML = LOADFAIL(); return; }
  S.allDept = S.allDept || {};
  const depts = [...new Set(profs.map(p => p.dept).filter(Boolean))].sort((a, b) => dName(a, uid).localeCompare(dName(b, uid), S.LANG));
  const cur = depts.includes(S.allDept[uid]) ? S.allDept[uid] : "";
  const coll = new Intl.Collator(S.LANG === "en" ? "en" : "ja");
  const list = profs.filter(p => !cur || p.dept === cur).sort((a, b) => coll.compare(S.LANG === "en" ? a.en || a.name : a.kana || a.name || a.en, S.LANG === "en" ? b.en || b.name : b.kana || b.name || b.en));
  app.innerHTML = `${crumb(["#home", t("top")], ["#u." + uid, uName(u)], [null, t("allProfs")])}
  <section class="title"><h1>${esc(t("allProfs"))}</h1><p>${esc(t("deptMembers", uName(u), profs.length))}</p></section>
  ${depts.length > 1 ? `<div class="row"><label class="small" for="all-dept">${esc(t("dept"))}</label><select id="all-dept" class="selbox" style="max-width:100%"><option value="">${esc(t("allDepts"))}</option>${depts.map(d => `<option value="${esc(d)}" ${d === cur ? "selected" : ""}>${esc(dName(d, uid))}（${profs.filter(p => p.dept === d).length}）</option>`).join("")}</select></div>` : ""}
  ${list.length ? pagedRoster("a:" + uid + "|" + cur, list, !cur) : `<div class="notice">${esc(t("noDeptProfs"))}</div>`}
  ${addProfLink(uid, "", cur)}`;
  const sel = $("#all-dept"); if (sel) sel.onchange = () => { S.allDept[uid] = sel.value; render(); };
  bindMore(app);
}

/* ===================================================================
   先生・大学の追加
   =================================================================== */
function renderAdd(app, uid) {
  const u = uniById(uid);
  if (!u) { app.innerHTML = notFound(); return; }
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#u." + uid, "← " + uName(u)])}<div class="notice"><b>${esc(t("needLoginAdd"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  // 検索欄に入れた名前を、姓と名に分けて最初から入れておく
  const pre = String(S.addPrefill || "").trim(), parts = pre.split(/[\s　]+/);
  const preJa = hasJa(pre) ? parts : ["", ""], preEn = !hasJa(pre) && pre ? (parts.length > 1 ? [parts[parts.length - 1], parts.slice(0, -1).join(" ")] : [pre, ""]) : ["", ""];
  if (!S.form || S.form.kind !== "add") S.form = { kind: "add" };
  const pair = (idA, idB, la, lb, va, vb, max) => `<div class="namepair"><label><span class="small sub">${esc(la)}</span><input id="${idA}" type="text" maxlength="${max}" value="${esc(va || "")}"></label><label><span class="small sub">${esc(lb)}</span><input id="${idB}" type="text" maxlength="${max}" value="${esc(vb || "")}"></label></div>`;
  app.innerHTML = `${crumb(["#home", t("top")], ["#u." + uid, uName(u)], [null, t("addProf")])}
  <section class="title"><h1>${esc(t("addProf"))}</h1></section>
  <form id="af" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><span class="lb">${esc(t("nameEn"))}</span><div style="min-width:0">${pair("a-enf", "a-eng", t("famEn"), t("givEn"), fmtRoman(preEn[0]), fmtRoman(preEn[1]), 30)}</div></div>
      <div class="q"><span class="lb">${esc(t("nameJa"))}</span>${pair("a-jaf", "a-jag", t("famJa"), t("givJa"), preJa[0], preJa.slice(1).join(" "), 20)}</div>
      <div class="q"><span class="lb">${esc(t("uniKana"))}</span>${pair("a-kaf", "a-kag", t("famKana"), t("givKana"), "", "", 20)}</div>
      <div class="q"><label class="lb" for="a-dept">${esc(t("dept"))}</label><div style="display:flex;flex-direction:column;gap:8px;min-width:0">
        <input id="a-dept" type="text" maxlength="40" value="${esc(S.addDept)}" list="a-deptlist" autocomplete="off">
        <datalist id="a-deptlist">${(() => { const l = profsOf(uid); return Array.isArray(l) ? [...new Set(l.map(p => p.dept).filter(Boolean))].sort().map(d => `<option value="${esc(d)}"></option>`).join("") : ""; })()}</datalist>
        </div></div>
    </div>
    <div class="row"><button class="btn solid" type="submit" id="a-sub">${esc(t("addBtn"))}</button><a class="btn" href="#u.${esc(uid)}">${esc(t("cancel"))}</a><span class="msg" id="a-msg"></span></div>
  </form>`;
  app.querySelectorAll("#af input").forEach(i => i.addEventListener("input", () => (S.form.started = true)));
  // ローマ字は入力したそばから「先頭だけ大文字・あとは小文字」に整える。読みはひらがなにそろえる
  ["a-enf", "a-eng"].forEach(id => { const el = $("#" + id); el.addEventListener("input", () => liveFormat(el, fmtRoman)); el.addEventListener("blur", () => (el.value = fmtRoman(el.value).trim())); });
  ["a-kaf", "a-kag"].forEach(id => { const el = $("#" + id); el.addEventListener("blur", () => (el.value = toHira(el.value).trim())); });
  const knownDepts = () => { const l = profsOf(uid); return Array.isArray(l) ? [...new Set(l.map(p => p.dept).filter(Boolean))] : []; };
  // 学部欄は、欄を離れたときにも型を確かめる（「経済」→「経済学部にする」）
  $("#a-dept").addEventListener("blur", e => { const el = e.currentTarget; if (!el.isConnected || !el.value.trim()) return; const r = checkDept(el.value, u, knownDepts()); if (r.err) fieldErr(el, t(r.err), r.fix, true); else el.value = r.value; });
  const v = id => $("#" + id).value.trim().replace(/[\s　]+/g, " ");
  $("#af").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#a-msg"); msg.classList.add("ng");
    const enF = v("a-enf"), enG = v("a-eng"), jaF = v("a-jaf"), jaG = v("a-jag"), kaF = v("a-kaf"), kaG = v("a-kag");
    msg.textContent = "";
    const bad = (id, key, fix) => { fieldErr($("#" + id), t(key), fix); return true; };
    if (!isRoman(enF) && bad("a-enf", "eNameEn")) return;
    if (!isRoman(enG) && bad("a-eng", "eNameEn")) return;
    if (jaF && !jaG && bad("a-jag", "eNameJaPair")) return;
    if (!jaF && jaG && bad("a-jaf", "eNameJaPair")) return;
    for (const id of ["a-jaf", "a-jag"]) if (v(id) && !JA_NAME.test(v(id).replace(/ /g, "")) && bad(id, "eNameJaChars")) return;
    for (const id of ["a-kaf", "a-kag"]) { const k = toHira(v(id)); if (k && !KANA.test(k) && bad(id, "eKana")) return; }
    const en = `${fmtRoman(enG).trim()} ${fmtRoman(enF).trim()}`, name = jaF ? `${jaF} ${jaG}` : "", kana = kaF || kaG ? toHira(`${kaF} ${kaG}`).trim() : "";
    const dr = checkDept(v("a-dept"), u, knownDepts());
    if (dr.err && bad("a-dept", dr.err, dr.fix)) return;
    const dept = dr.value;
    let list = peek("profs:" + uid); if (!Array.isArray(list)) { try { list = await L.profs(uid); } catch { list = []; } }
    const dup = list.find(p => sameProf(p, [name, en].filter(Boolean)));
    if (dup) { msg.innerHTML = `${esc(t("dupProf"))} <a href="#p.${esc(dup.id)}">${esc(pName(dup))}</a>`; return; }
    S.busy = true; $("#a-sub").disabled = true; msg.classList.remove("ng"); msg.textContent = t("adding");
    const { data, error } = await sb.from("professors").insert({ university_id: uid, name: name || null, name_en: en, kana: kana || null, dept, created_by: S.MYID }).select("id").single();
    S.busy = false;
    if (error) { $("#a-sub").disabled = false; msg.classList.add("ng"); msg.textContent = t("addFail"); return; }
    S.form = null; invalidate("profs:" + uid, "me"); go("p." + data.id); toast(t("added"));
  };
}
function renderAddUni(app) {
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#home", t("top")], [null, t("addUniTitle")])}<div class="notice"><b>${esc(t("needLoginAddUni"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  const pre = S.addUniPrefill, preJa = hasJa(pre) ? pre : "", preEn = hasJa(pre) ? "" : pre;
  if (!S.form || S.form.kind !== "adduni") S.form = { kind: "adduni" };
  app.innerHTML = `${crumb(["#home", t("top")], [null, t("addUniTitle")])}
  <section class="title"><h1>${esc(t("addUniTitle"))}</h1></section>
  <form id="uf" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><label class="lb" for="u-ja">${esc(t("uniJa"))}</label><div style="display:flex;flex-direction:column;gap:8px;min-width:0"><input id="u-ja" type="text" maxlength="60" value="${esc(preJa)}"></div></div>
      <div class="q"><label class="lb" for="u-en">${esc(t("uniEn"))}</label><div style="display:flex;flex-direction:column;gap:8px;min-width:0"><input id="u-en" type="text" maxlength="100" value="${esc(fmtUniEn(preEn))}" autocapitalize="words"></div></div>
      <div class="q"><label class="lb" for="u-kana">${esc(t("uniKana"))}</label><input id="u-kana" type="text" maxlength="60"></div>
      <div class="q"><label class="lb" for="u-pref">${esc(t("pref"))}</label><select id="u-pref" class="selbox"><option value="">—</option>${PREFS.map(([j, e]) => `<option value="${j}">${esc(S.LANG === "en" ? e : j)}</option>`).join("")}</select></div>
    </div>
    <div class="row"><button class="btn solid" type="submit" id="u-sub">${esc(t("addBtn"))}</button><a class="btn" href="#home">${esc(t("cancel"))}</a><span class="msg" id="u-msg"></span></div>
  </form>`;
  app.querySelectorAll("#uf input,#uf select").forEach(i => i.addEventListener("input", () => (S.form.started = true)));
  const enEl = $("#u-en"), kanaEl = $("#u-kana");
  enEl.addEventListener("input", () => liveFormat(enEl, fmtUniEn));
  enEl.addEventListener("blur", () => (enEl.value = fmtUniEn(enEl.value).trim()));
  kanaEl.addEventListener("blur", () => (kanaEl.value = toHira(kanaEl.value).trim()));
  // 日本語の大学名の型：使える文字だけで、「〜大学」「〜短期大学」で終わる
  const checkJa = ja => {
    if (!ja) return { err: "eUniJa" };
    if (!UNI_JA.test(ja)) return { err: "eUniJaChars" };
    if (!/(大学|大学校)$/.test(ja)) return { err: "eUniJaEnd", fix: ja.replace(/大?学?$/, "") + "大学" };
    return {};
  };
  const checkEn = en => {
    if (!en) return { err: "eUniEn" };
    if (!/[A-Za-z]{2}/.test(en) || !/\b(University|College|Institute|School|Academy|Universit\w+)\b/i.test(en)) return { err: "eUniEnFmt", fix: /[A-Za-z]{2}/.test(en) ? en + " University" : "" };
    return {};
  };
  $("#u-ja").addEventListener("blur", e => { const el = e.currentTarget; if (!el.isConnected) return; const ja = el.value.normalize("NFKC").replace(/[\s　]+/g, ""); if (!ja) return; el.value = ja; const r = checkJa(ja); if (r.err) fieldErr(el, t(r.err), r.fix, true); });
  $("#uf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const ja = $("#u-ja").value.normalize("NFKC").replace(/[\s　]+/g, ""), en = fmtUniEn($("#u-en").value).trim(), kana = toHira($("#u-kana").value).trim(), pref = $("#u-pref").value, msg = $("#u-msg");
    msg.classList.add("ng"); msg.textContent = "";
    const rj = checkJa(ja); if (rj.err) return fieldErr($("#u-ja"), t(rj.err), rj.fix);
    const re = checkEn(en); if (re.err) return fieldErr(enEl, t(re.err), re.fix);
    if (kana && !KANA.test(kana)) return fieldErr(kanaEl, t("eKana"));
    if (!pref) return fieldErr($("#u-pref"), t("ePref"));
    const dup = allUnis().find(u => sameUni(u, [ja, en, kana].filter(Boolean)));
    if (dup) { msg.innerHTML = `${esc(t("dupUni"))} <a href="#u.${esc(dup.id)}">${esc(uName(dup))}</a>`; return; }
    S.busy = true; $("#u-sub").disabled = true; msg.classList.remove("ng"); msg.textContent = t("adding");
    const id = "u_" + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
    const { error } = await sb.from("universities").insert({ id, name: ja, name_en: en, kana: kana || null, pref, created_by: S.MYID });
    S.busy = false;
    if (error) { $("#u-sub").disabled = false; msg.classList.add("ng"); msg.textContent = t("addFail"); return; }
    S.form = null; invalidate("unis", "me"); rememberUni(id); go("u." + id); toast(t("uniAdded"));
  };
}

/* ===================================================================
   大学の評価
   =================================================================== */
const scatL = c => (S.LANG === "en" ? c[2] : c[1]);
const rowAvg = r => Math.round((SCATS.reduce((a, [k]) => a + r.s[k], 0) / SCATS.length) * 10) / 10;
function renderSchool(app, uid) {
  const u = uniById(uid); if (!u) { app.innerHTML = notFound(); return; }
  const rows = need("school:" + uid, () => L.school(uid));
  if (rows === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(rows)) { app.innerHTML = LOADFAIL(); return; }
  const hsr = S.ISADMIN ? need("hschool:" + uid, () => L.hiddenSchool(uid)) : null;
  const shown = Array.isArray(hsr) && hsr.length ? [...rows, ...hsr].sort((a, b) => new Date(b.at) - new Date(a.at)) : rows;
  const n = rows.length, cat = {};
  for (const [k] of SCATS) cat[k] = n ? Math.round((rows.reduce((a, r) => a + r.s[k], 0) / n) * 10) / 10 : 0;
  const avg = n ? Math.round((Object.values(cat).reduce((a, v) => a + v, 0) / SCATS.length) * 10) / 10 : null;
  app.innerHTML = `
  ${crumb(["#home", t("top")], ["#u." + uid, uName(u)], [null, t("modeSchool")])}
  <section>
    <div class="score"><span class="n ${cls(avg)}">${n ? avg.toFixed(1) : "—"}</span><span class="of">/ 5</span></div>
    <div class="basis">${esc(t("schoolBasis", n))}</div>
    <h1 class="pname">${esc(uName(u))}</h1>
    ${S.LANG === "en" && u.en ? `<div class="altname">${esc(u.name)}</div>` : ""}
    <p class="pmeta">${esc(uPref(u))}　<a class="sublink" href="#all.${esc(uid)}">${esc(t("allProfsLink"))}</a></p>
    <div class="row" style="margin-top:20px">${S.AUTH === "in" ? `<a class="btn solid" href="#srate.${esc(uid)}">${esc(t("rateSchool"))}</a>` : `<div class="notice">${esc(t("needLoginSchool"))}${loginLink()}</div>`}</div>
  </section>
  <section><div class="dist"><h3>${esc(t("byCat"))}<span>${esc(t("avg5"))}</span></h3>
    ${n ? `<div class="hchart two" role="img" aria-label="${esc(t("byCat"))}">${SCATS.map((c, ci) => `<div class="hrow wide"><span>${esc(scatL(c))}</span><span class="track"><i style="width:${(cat[c[0]] / 5) * 100}%;--i:${ci}"></i></span><span class="c">${cat[c[0]].toFixed(1)}</span></div>`).join("")}</div>` : `<div class="notice" style="margin-top:12px">${esc(t("noSchoolEval"))}</div>`}
  </div></section>
  <section>
    <div class="tabs"><button aria-selected="true">${esc(t("schoolRevs"))} ${n}</button></div>
    <div>${shown.map(r => `
      <article class="srev${r.hidden ? " ishidden" : ""}" data-post="${esc(r.id)}">
        <div><span class="sq ${cls(rowAvg(r))}">${rowAvg(r).toFixed(1)}</span></div>
        <div class="bd">
          <div class="cats">${SCATS.map(c => `<span><small>${esc(scatL(c))}</small><b>${r.s[c[0]]}</b></span>`).join("")}</div>
          ${r.text ? trP(r.id, r.text, "note") : ""}
          <div class="small sub ft" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><span>${fmtDate(r.at)}</span>${r.text ? trB(r.id, r.text) : ""}<span class="ftr">${r.hidden ? `<span class="mark warn">${esc(t("hiddenMark"))}</span>` : ""}${r.mine ? `<span class="mark me">${esc(t("mine"))}</span><button class="del" data-sdel="${esc(r.id)}">${esc(t("del"))}</button>` : r.hidden ? "" : reportBtn("school", r.id)}${S.ISADMIN ? adminHide("school_ratings", r.id, null, r.hidden) + adminDel("school", r.id) : ""}</span></div>
        </div>
      </article>`).join("")}</div>
  </section>`;
  app.querySelectorAll("[data-sdel]").forEach(b => (b.onclick = async () => {
    if (!(await askDelete(t("cfSchool")))) return;
    const { error } = await sb.from("school_ratings").delete().eq("id", b.dataset.sdel);
    if (error) return toast(t("delFail"));
    invalidate("school:" + uid, "mysr", "me"); toast(t("deleted")); render();
  }));
}
function renderSRate(app, uid) {
  const u = uniById(uid); if (!u) { app.innerHTML = notFound(); return; }
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#school." + uid, "← " + t("schoolEvalOf", uName(u))])}<div class="notice"><b>${esc(t("needLoginSchool"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  // 大学の評価は1つの大学につき1人1件まで
  const mine = need("mysr:" + uid, async () => { const { data, error } = await sb.from("school_ratings").select("id").eq("university_id", uid).eq("user_id", S.MYID).limit(1); if (error) throw error; return data.length > 0; });
  if (mine === undefined) { app.innerHTML = LOADING(); return; }
  if (mine === true) { app.innerHTML = `${crumb(["#home", t("top")], ["#school." + uid, t("schoolEvalOf", uName(u))], [null, t("evalCrumb")])}<div class="notice"><b>${esc(t("alreadySchool"))}</b> <a href="#me">${esc(t("me"))}</a></div>`; return; }
  if (!S.form || S.form.kind !== "school" || S.form.uid !== uid) S.form = { kind: "school", uid, s: {}, text: "" };
  const f = S.form;
  app.innerHTML = `
  ${crumb(["#home", t("top")], ["#school." + uid, t("schoolEvalOf", uName(u))], [null, t("evalCrumb")])}
  <section class="title"><h1>${esc(t("srateTitle", uName(u)))}</h1><p>${esc(t("srateLead"))}</p></section>
  <form id="sf" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      ${SCATS.map(c => `<div class="q"><span class="lb">${esc(scatL(c))}</span>${marks("s-" + c[0], [1, 2, 3, 4, 5].map(n => [String(n), n, n === 1 ? t("bad") : n === 5 ? t("good") : ""]), f.s[c[0]] ? String(f.s[c[0]]) : null)}</div>`).join("")}
      <div class="q"><label class="lb" for="f-text">${esc(t("oneLine"))}<small>${esc(t("oneLineRule"))}</small></label>
        <div><div class="letter"><textarea id="f-text" maxlength="250" rows="4">${esc(f.text)}</textarea></div><div class="cnt" id="f-cnt"></div></div></div>
    </div>
    <div id="f-check"></div>
    <div class="row"><button class="btn solid" type="submit" id="f-sub">${esc(t("post"))}</button><a class="btn" href="#school.${esc(uid)}">${esc(t("cancel"))}</a><span class="msg" id="f-msg"></span></div>
  </form>`;
  for (const [k] of SCATS) bindChoice("s-" + k, v => (f.s[k] = Number(v)), true);
  const ta = $("#f-text"), cnt = () => { const n = [...ta.value].length; $("#f-cnt").textContent = t("cnt", n, 200); $("#f-cnt").classList.toggle("over", n > 200); };
  ta.oninput = () => { f.text = ta.value; f.started = true; cnt(); }; cnt();
  $("#sf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#f-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
    const miss = SCATS.filter(([k]) => !f.s[k]);
    if (miss.length) return setMsg(t("eMissing", scatL(miss[0]), miss.length), 1);
    const text = f.text.trim();
    if ([...text].length > 200) return setMsg(t("eOneLong"), 1);
    S.busy = true; const btn = $("#f-sub"); btn.disabled = true; setMsg(text ? t("aiCheckingLine") : t("posting"));
    try {
      const res = await api("post-school", { universityId: uid, scores: f.s, text, lang: S.LANG });
      if (!res.ok) { setMsg(""); checkBox($("#f-check"), res.check, ta, 200); return; }
      S.form = null; invalidate("school:" + uid, "mysr", "me"); go("school." + uid); toast(t("schoolPosted"));
    } catch (err) { setMsg(errText(err), 1); }
    finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
  };
}

/* ===================================================================
   過去問・資料
   =================================================================== */
const examTitle = x => t("examHead", x.year, t("terms")[x.term], x.kind === "その他" && x.kind_note ? x.kind_note : t("kinds")[x.kind]);
// 共有されたファイルの一覧（古い共有は写真だけ）
const examFiles = x => Array.isArray(x.files) && x.files.length ? x.files.map((f, i) => ({ path: `${x.id}/${i}.${f.e}`, ext: f.e, name: f.n || "" }))
  : Array.from({ length: x.pages || 0 }, (_, i) => ({ path: `${x.id}/${i}.jpg`, ext: "jpg", name: "" }));
const EXT_LABEL = { jpg: "photo", pdf: "PDF", docx: "Word", doc: "Word", pptx: "PowerPoint", ppt: "PowerPoint", xlsx: "Excel", xls: "Excel" };
const extLabel = e => (EXT_LABEL[e] === "photo" ? t("photo1") : EXT_LABEL[e] || e.toUpperCase());
// 「写真2枚・PDF」のように中身をまとめて書く
function examSummary(x) {
  const fs = examFiles(x), n = fs.filter(f => f.ext === "jpg").length, docs = fs.filter(f => f.ext !== "jpg");
  return [n ? t("photosN", n) : "", ...docs.map(f => extLabel(f.ext))].filter(Boolean).join("・");
}
// ダウンロードするときのファイル名（元の名前がなければ「授業名_1.pdf」のようにする）
const dlName = (x, f, i) => f.name || `${String(x.course || "exam").replace(/[\\/:*?"<>|]/g, "")}_${i + 1}.${f.ext}`;
async function signedUrls(x, opts) {
  const fs = examFiles(x);
  return Promise.all(fs.map(async (f, i) => {
    const { data } = await sb.storage.from("exams").createSignedUrl(f.path, 600, opts ? { download: dlName(x, f, i) } : undefined);
    return { ...f, i, url: data && data.signedUrl };
  }));
}
async function downloadExam(x) {
  const list = (await signedUrls(x, true)).filter(f => f.url);
  if (!list.length) return toast(t("imgFail"));
  for (const f of list) {
    const a = document.createElement("a"); a.href = f.url; a.rel = "noopener"; a.download = ""; document.body.appendChild(a); a.click(); a.remove();
    await new Promise(r => setTimeout(r, 500));
  }
}
function drawExams(p, list) {
  const el = $("#tabbody");
  if (S.AUTH !== "in") { el.innerHTML = `<div class="notice" style="margin-top:16px"><b>${esc(t("examLoginOnly"))}</b>${loginLink()}</div>`; return; }
  if (list === undefined) { el.innerHTML = LOADING(); return; }
  if (isErr(list)) { el.innerHTML = LOADFAIL(); return; }
  el.innerHTML = `${list.length ? list.map((x, i) => `
    <article class="ex${x.hidden ? " ishidden" : ""}" data-post="${esc(x.id)}">
      <div><div class="t">${x.hidden ? `<span class="mark warn">${esc(t("hiddenMark"))}</span>` : ""}${esc(examTitle(x))}</div><div class="m"><span>${esc(cName(x.course))}</span><span>${esc(examSummary(x))}</span><span>${esc(t("sharedOn", fmtDate(x.created_at)))}${x.edited_at ? `<span class="edited">${esc(t("editedMark"))}</span>` : ""}</span></div></div>
      <div class="exbtns"><button class="lnkbtn" data-open="${i}">${esc(t("view"))}</button><button class="lnkbtn" data-dl="${i}">${esc(t("download"))}</button></div>
      ${x.memo ? trP(x.id, x.memo, "note") : ""}
      <div class="ft">${x.memo ? trB(x.id, x.memo) : ""}<span class="ftr">${x.is_mine ? `<span class="mark me">${esc(t("myShare"))}</span>${x.hidden ? "" : `<button class="del edl" data-eedit="${i}">${esc(t("edit"))}</button>`}<button class="del" data-edel="${i}">${esc(t("del"))}</button>` : x.hidden ? "" : reportBtn("exam", x.id)}${S.ISADMIN ? adminHide("exams", x.id, null, x.hidden) + adminDel("exam", x.id) : ""}</span></div>
    </article>`).join("") : `<div class="notice" style="margin-top:16px">${esc(t("noExam"))}</div>`}`;
  el.querySelectorAll("[data-open]").forEach(b => (b.onclick = () => openExam(list[+b.dataset.open])));
  el.querySelectorAll("[data-dl]").forEach(b => (b.onclick = async () => { b.disabled = true; try { await downloadExam(list[+b.dataset.dl]); } finally { b.disabled = false; } }));
  // 自分の共有の編集：ファイル以外（授業名・年度・学期・種類・メモ）を直せる
  el.querySelectorAll("[data-eedit]").forEach(b => (b.onclick = () => { const x = list[+b.dataset.eedit]; S.form = { kind: "exam", pid: p.id, editId: x.id, course: x.course, year: String(x.year), term: x.term, ekind: x.kind, kindNote: x.kind_note || "", items: [], text: x.memo || "", a1: true, a2: true }; S.keepForm = true; go("exam." + p.id); }));
  el.querySelectorAll("[data-edel]").forEach(b => (b.onclick = async () => {
    if (!(await askDelete(t("cfExam")))) return;
    try { await api("delete-exam", { id: list[+b.dataset.edel].id }); invalidate("exams:" + p.id, "me"); toast(t("deleted")); render(); }
    catch { toast(t("delFail")); }
  }));
}
function openExam(x) {
  const v = modal(`<div class="in"><div class="hd"><b></b></div><div id="vpages" style="display:flex;flex-direction:column;gap:16px;color:var(--paper)"></div></div>`, "viewer");
  v.querySelector("b").textContent = `${examTitle(x)}　${x.course}`;
  const box = v.querySelector("#vpages"); box.textContent = t("loading2");
  (async () => {
    const [show, dl] = await Promise.all([signedUrls(x, false), signedUrls(x, true)]);
    if (!v.isConnected) return;
    if (!show.some(f => f.url)) { box.textContent = t("imgFail"); return; }
    box.innerHTML = "";
    show.forEach((f, i) => {
      if (!f.url) return;
      const fig = document.createElement("figure"); fig.className = "vf";
      const cap = document.createElement("figcaption");
      const nm = document.createElement("span"); nm.textContent = f.ext === "jpg" ? t("pageN", i + 1) : `${extLabel(f.ext)}　${dlName(x, f, i)}`;
      cap.appendChild(nm);
      if (dl[i] && dl[i].url) { const a = document.createElement("a"); a.className = "lnkbtn"; a.href = dl[i].url; a.rel = "noopener"; a.textContent = t("download"); cap.appendChild(a); }
      fig.appendChild(cap);
      if (f.ext === "jpg") { const im = new Image(); im.alt = t("pageN", i + 1); im.src = f.url; fig.appendChild(im); }
      // PDFは画面の中にそのまま表示する（ファイルを読み込んでから枠に出す）
      else if (f.ext === "pdf") {
        const fr = document.createElement("iframe"); fr.className = "pdfv"; fr.title = dlName(x, f, i); fig.appendChild(fr);
        fetch(f.url).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(buf => {
          const u = URL.createObjectURL(new Blob([buf], { type: "application/pdf" })); fr.src = u;
          const stop = new MutationObserver(() => { if (!v.isConnected) { URL.revokeObjectURL(u); stop.disconnect(); } }); stop.observe(document.body, { childList: true });
        }).catch(() => { fr.replaceWith(Object.assign(document.createElement("p"), { className: "vnote", textContent: t("pdfFail") })); });
      }
      // Word・PowerPoint・Excel はブラウザで表示できないので、ダウンロードして開いてもらう
      else { const nt = document.createElement("p"); nt.className = "vnote"; nt.textContent = t("officeNote"); fig.appendChild(nt); }
      box.appendChild(fig);
    });
  })();
}
async function compressImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("load")); i.src = url; });
    let side = 1800, q = 0.78;
    for (let k = 0; k < 10; k++) {
      const sc = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(img.naturalWidth * sc)); c.height = Math.max(1, Math.round(img.naturalHeight * sc));
      const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const d = c.toDataURL("image/jpeg", q);
      if (d.length < 500000) return d;
      side *= 0.82; q = Math.max(0.5, q - 0.06);
    }
    throw new Error("big");
  } finally { URL.revokeObjectURL(url); }
}
function renderExamForm(app, pid) {
  const p = profById(pid);
  if (p === undefined) { app.innerHTML = LOADING(); return; }
  if (!p) { app.innerHTML = notFound(); return; }
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#p." + pid, "← " + pName(p)])}<div class="notice"><b>${esc(t("needLoginExam"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  const u = uniById(p.uni) || { id: p.uni }, thisYear = new Date().getFullYear();
  if (!S.form || S.form.kind !== "exam" || S.form.pid !== pid) S.form = { kind: "exam", pid, course: "", year: String(thisYear), term: null, ekind: null, items: [], text: "", a1: false, a2: false };
  const f = S.form, rs = peek("revs:" + pid);
  const courses = Array.isArray(rs) ? [...new Set(rs.map(r => r.course))] : [];
  app.innerHTML = `
  ${crumb(["#home", t("top")], ["#u." + u.id, uName(u)], deptCrumb(p, u), ["#p." + pid, pName(p)], [null, t("examCrumb")])}
  <section class="title"><h1>${esc(f.editId ? t("editExam") : t("shareExam"))}</h1><p class="lead">${esc(f.editId ? t("editExamLead") : t("examLead", pName(p)))}</p>${f.editId ? "" : `<p class="examwarn">${esc(t("examWarn"))}</p>`}</section>
  <form id="ef" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><label class="lb" for="e-course">${esc(t("course"))}</label><div><input id="e-course" type="text" list="ecl" maxlength="60" value="${esc(f.course)}"><datalist id="ecl">${courses.map(c => `<option value="${esc(c)}"></option>`).join("")}</datalist></div></div>
      <div class="q"><label class="lb" for="e-year">${esc(t("year"))}</label><div><select id="e-year" class="selbox">${Array.from({ length: 11 }, (_, i) => thisYear - i).map(y => `<option value="${y}" ${String(y) === f.year ? "selected" : ""}>${S.LANG === "en" ? "AY" + y : y}</option>`).join("")}</select>　${esc(t("yearSuffix"))}</div></div>
      <div class="q"><span class="lb">${esc(t("term"))}</span>${chips("e-term", TERMS, f.term, o => t("terms")[o])}</div>
      <div class="q"><span class="lb">${esc(t("kind"))}</span><div style="min-width:0">${chips("e-kind", KINDS, f.ekind, o => t("kinds")[o])}
        <div id="e-knw" ${f.ekind === "その他" ? "" : "hidden"} style="margin-top:12px"><label class="lb" for="e-knote" style="display:block;margin-bottom:4px">${esc(t("eKindNoteQ"))}</label><input id="e-knote" type="text" maxlength="30" value="${esc(f.kindNote || "")}"></div></div></div>
      ${f.editId ? "" : `      <div class="q"><label class="lb" for="e-file">${esc(t("photos"))}<small>${esc(t("photosRule"))}</small></label>
        <div style="display:flex;flex-direction:column;gap:10px;min-width:0"><input id="e-file" type="file" accept="image/jpeg,image/png,image/webp,.pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,application/pdf" multiple><div class="thumbs" id="e-thumbs"></div><span class="small sub" id="e-fmsg"></span></div></div>`}
      <div class="q"><label class="lb" for="f-text">${esc(t("memo"))}<small>${esc(t("memoRule"))}</small></label>
        <div><div class="letter"><textarea id="f-text" maxlength="300" rows="4">${esc(f.text)}</textarea></div></div></div>
      <div class="q qc"><span class="lb">${esc(t("confirm"))}</span><div style="display:flex;flex-direction:column;gap:8px">
        <label class="agree"><input type="checkbox" id="e-a1" ${f.a1 ? "checked" : ""}>${esc(t("agree1"))}</label>
        <label class="agree"><input type="checkbox" id="e-a2" ${f.a2 ? "checked" : ""}>${esc(t("agree2"))}</label></div></div>
    </div>
    <div id="f-check"></div>
    <div class="row"><button class="btn solid" type="submit" id="f-sub">${esc(f.editId ? t("saveEdit") : t("share"))}</button><a class="btn" href="#p.${esc(pid)}">${esc(t("cancel"))}</a><span class="msg" id="f-msg"></span></div>
  </form>`;
  bindChoice("e-term", v => (f.term = v), true); bindChoice("e-kind", v => { f.ekind = v; $("#e-knw").hidden = v !== "その他"; if (v === "その他") $("#e-knote").focus(); }, true);
  $("#e-knote").oninput = e => { f.kindNote = e.target.value; f.started = true; };
  $("#e-course").oninput = e => { f.course = e.target.value; f.started = true; };
  $("#e-year").onchange = e => (f.year = e.target.value);
  $("#e-a1").onchange = e => (f.a1 = e.target.checked); $("#e-a2").onchange = e => (f.a2 = e.target.checked);
  const ta = $("#f-text"); ta.oninput = e => { f.text = e.target.value; f.started = true; };
  const drawThumbs = () => {
    const box = $("#e-thumbs"); if (!box) return; box.innerHTML = "";
    f.items.forEach((it, i) => {
      const w = document.createElement("div"); w.className = "th" + (it.ext === "jpg" ? "" : " doc");
      if (it.ext === "jpg") { const im = new Image(); im.src = "data:image/jpeg;base64," + it.data; im.alt = t("pageN", i + 1); w.appendChild(im); }
      else { const d = document.createElement("div"); d.className = "docchip"; const k = document.createElement("b"); k.textContent = extLabel(it.ext); const n = document.createElement("span"); n.textContent = it.name; d.append(k, n); w.appendChild(d); }
      const rm = document.createElement("button"); rm.type = "button"; rm.className = "x"; rm.textContent = "×"; rm.setAttribute("aria-label", t("removeN", i + 1));
      rm.onclick = () => { f.items.splice(i, 1); drawThumbs(); };
      w.appendChild(rm); box.appendChild(w);
    });
  };
  drawThumbs();
  const DOC_EXT = ["pdf", "docx", "pptx", "xlsx", "doc", "ppt", "xls"];
  const readB64 = file => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = rej; r.readAsDataURL(file); });
  if ($("#e-file")) $("#e-file").onchange = async e => {
    const files = [...e.target.files]; e.target.value = ""; const fm = $("#e-fmsg"); f.started = true; fm.textContent = "";
    for (const file of files) {
      if (f.items.length >= 5) { fm.textContent = t("max6"); break; }
      const ext = (file.name.split(".").pop() || "").toLowerCase();
      if (DOC_EXT.includes(ext)) {
        if (file.size > 8_000_000) { fm.textContent = t("fileTooBig"); continue; }
        if (f.items.reduce((n, x) => n + x.size, 0) + file.size > 16_000_000) { fm.textContent = t("filesTooBig"); continue; }
        try { f.items.push({ ext, name: file.name.slice(0, 100), size: file.size, data: await readB64(file) }); } catch { fm.textContent = t("badFile"); }
      } else if (/^image\//.test(file.type) || /^(jpe?g|png|webp|heic)$/.test(ext)) {
        fm.textContent = t("compressing");
        try { const d = await compressImage(file); const data = d.replace(/^data:image\/jpeg;base64,/, ""); f.items.push({ ext: "jpg", name: "", size: Math.round(data.length * 0.75), data }); fm.textContent = ""; } catch { fm.textContent = t("badImg"); }
      } else { fm.textContent = t("badFile"); }
      drawThumbs();
    }
  };
  $("#ef").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#f-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
    const course = f.course.trim(), memo = f.text.trim();
    if (!course) return setMsg(t("eCourse"), 1);
    if (!f.term) return setMsg(t("eTerm"), 1);
    if (!f.ekind) return setMsg(t("eKind"), 1);
    if (f.ekind === "その他" && !String(f.kindNote || "").trim()) return setMsg(t("eKindNote"), 1);
    if (!f.editId && !f.items.length) return setMsg(t("ePhoto"), 1);
    if (!f.a1 || !f.a2) return setMsg(t("eAgree"), 1);
    S.busy = true; const btn = $("#f-sub"); btn.disabled = true; setMsg(memo ? t("aiMemo") : f.editId ? t("posting") : t("saving", f.items.length, f.items.length));
    try {
      const res = await api("post-exam", { editId: f.editId || undefined, professorId: pid, course, year: Number(f.year), term: f.term, kind: f.ekind, memo, kindNote: f.ekind === "その他" ? String(f.kindNote || "").trim().slice(0, 30) : "", files: f.items.map(x => ({ ext: x.ext, name: x.name, data: x.data })), lang: S.LANG });
      if (!res.ok) { setMsg(""); checkBox($("#f-check"), res.check, ta, 300); return; }
      const was = f.editId; S.form = null; S.profTab = "exam"; invalidate("exams:" + pid, "me"); go("p." + pid); toast(was ? t("editedT") : t("shared"));
    } catch (err) { setMsg(errText(err), 1); }
    finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
  };
}

/* ===================================================================
   通報・確認ポップアップ
   =================================================================== */
/* ポップアップの共通の仕組み
   - どのポップアップも右上の×で閉じられる（確認の質問は×で「やめる」と同じ）。Escキーと外側のクリックでも閉じる
   - ブラウザの「戻る」を押したときは、後ろの画面を切り替えずに、まずポップアップを閉じる */
const MODALS = []; let ignorePop = 0; const REOPEN = new Map();
function modal(inner, klass) {
  const v = document.createElement("div"); v.className = klass || "modal"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true");
  v.innerHTML = inner; document.body.appendChild(v);
  const box = v.querySelector(".mbox, .in");
  if (box && !v.querySelector(".mclose")) box.insertAdjacentHTML("afterbegin", `<button type="button" class="mclose" data-close aria-label="${esc(t("close"))}">×</button>`);
  // 「進む」で開き直したときは、その履歴をそのまま使う（新しく足さない）
  const mid = S.reopenMid || Math.random().toString(36).slice(2); v._mid = mid; MODALS.push(v);
  if (S.reopenMid) S.reopenMid = null; else { try { history.pushState({ ...(history.state || {}), modalId: mid }, ""); } catch {} }
  let closed = false;
  const close = fromPop => {
    if (closed) return; closed = true;
    v.remove(); const i = MODALS.indexOf(v); if (i >= 0) MODALS.splice(i, 1);
    if (v._onClose) v._onClose();
    if (v._reopen && !v._noReopen) REOPEN.set(mid, v._reopen); else REOPEN.delete(mid);
    // ×などで閉じたときは、開いたときに足した履歴を1つ戻しておく（別の画面へ移った場合はそのまま）
    if (fromPop !== true) setTimeout(() => { if (history.state && history.state.modalId === mid) { ignorePop++; history.back(); } }, 0);
  };
  // 外側で押して外側で離したときだけ閉じる（入力欄の文字を選びながら外へ出たときに閉じないように）
  let downOut = false;
  v.addEventListener("mousedown", e => { downOut = e.target === v; });
  v.addEventListener("click", e => {
    // 必ず答えてもらうポップアップ（ユーザー名の登録）は、外側では閉じず、×だけで閉じる（閉じるとログアウト）
    if (e.target.closest("[data-close]")) { if (v.dataset.req && v._onReqClose) v._onReqClose(); else if (!v.dataset.req) close(); }
    else if (e.target === v && downOut && !v.dataset.req) close();
    downOut = false;
  });
  v.close = close;
  return v;
}
document.addEventListener("keydown", e => { if (e.key === "Escape" && MODALS.length && !MODALS[MODALS.length - 1].dataset.req) MODALS[MODALS.length - 1].close(); });
window.addEventListener("popstate", e => {
  if (ignorePop) { ignorePop--; return; }
  if (MODALS.length) { const top = MODALS[MODALS.length - 1]; if (top.dataset.req) { try { history.pushState({ ...(history.state || {}), modalId: top._mid }, ""); } catch {} return; } top.close(true); return; }
  if (S.claimStep && route().v === "faculty") { S.claimStep = false; render(); return; }
  // 「進む」でポップアップの履歴に来たら、開き直せるものは開き直す。それ以外の残った履歴は飛ばす
  if (e.state && e.state.modalId) {
    const re = REOPEN.get(e.state.modalId);
    if (re) { REOPEN.delete(e.state.modalId); S.reopenMid = e.state.modalId; re(); return; }
    ignorePop++; history.back();
  }
});
function askConfirm({ title, body, detail, ok, danger = true }) {
  return new Promise(res => {
    const v = modal(`<div class="mbox cf"><h2></h2>${detail ? `<p class="cfd"></p>` : ""}<p class="small sub"></p><div class="row"><button class="btn ${danger ? "danger" : "solid"}" id="cf-ok"></button><button class="btn" id="cf-no"></button></div></div>`);
    v.setAttribute("role", "alertdialog");
    v.querySelector("h2").textContent = title; if (detail) v.querySelector(".cfd").textContent = detail;
    v.querySelector(".small").textContent = body || ""; v.querySelector("#cf-ok").textContent = ok; v.querySelector("#cf-no").textContent = t("cancel");
    let done = false; const fin = r => { if (done) return; done = true; v.close(); res(r); };
    v.querySelector("#cf-ok").onclick = () => fin(true); v.querySelector("#cf-no").onclick = () => fin(false);
    new MutationObserver((_, o) => { if (!v.isConnected) { o.disconnect(); fin(false); } }).observe(document.body, { childList: true });
    v.querySelector("#cf-no").focus();
  });
}
const askDelete = detail => askConfirm({ title: t("cfDelTitle"), detail, body: t("cfDelBody"), ok: t("cfDelOk") });

/* いくつでも選べるチップ（押すたびに選ぶ・外すが切り替わる） */
function multiChips(id, keys, sel, label) {
  return `<div class="chips" id="${id}" role="group">${keys.map(k => `<button type="button" data-v="${esc(k)}" aria-pressed="${sel.includes(k)}">${esc(label(k))}</button>`).join("")}</div>`;
}
function bindMulti(id, onChange) {
  const box = $("#" + id); if (!box) return;
  box.querySelectorAll("button").forEach(b => (b.onclick = () => {
    b.setAttribute("aria-pressed", String(b.getAttribute("aria-pressed") !== "true"));
    onChange([...box.querySelectorAll("button")].filter(x => x.getAttribute("aria-pressed") === "true").map(x => x.dataset.v));
  }));
}
function reportBtn(kind, id) {
  if (S.AUTH !== "in") return "";
  const mine = myReports();
  if (mine && mine.has && mine.has(kind + "|" + id)) return `<span class="rep done">${esc(t("reported"))}</span>`;
  return `<button class="rep" data-rep="${esc(kind)}|${esc(id)}">${esc(t("report"))}</button>`;
}
document.addEventListener("click", e => { const b = e.target.closest("[data-rep]"); if (!b) return; const [kind, id] = b.dataset.rep.split("|"); openReport(kind, id); });
function openReport(kind, id) {
  const keys = kind === "exam" ? ["copyright", "personal", "abuse", "false", "offtopic", "other"] : ["abuse", "personal", "false", "offtopic", "other"];
  const R = t("reasons"); const picked = new Set();
  const v = modal(`<form class="mbox" novalidate>
    <h2>${esc(kind === "exam" ? t("reportTitleExam") : t("reportTitle"))}</h2><p class="small sub">${esc(t("reportLead"))}</p>
    <div class="lb small"><b>${esc(t("reasonQ"))}</b> <span class="sub">${esc(t("multiOk"))}</span></div>
    <div class="chips stack" id="rp-r">${keys.map(k => `<button type="button" data-v="${k}" aria-pressed="false">${esc(R[k])}</button>`).join("")}</div>
    <div id="rp-nw" hidden style="display:flex;flex-direction:column;gap:4px"><label class="lb small" for="rp-note"><b>${esc(t("rpOtherQ"))}</b></label>
    <textarea id="rp-note" class="ruled" maxlength="200" rows="1"></textarea></div>
    <div class="row"><button class="btn solid" type="submit">${esc(t("send"))}</button><span class="msg" id="rp-msg"></span></div></form>`);
  // 理由はいくつでも選べる。「その他」を選んだときだけ、内容を書いてもらう（必須）
  v.querySelectorAll("#rp-r button").forEach(b => (b.onclick = () => {
    const k = b.dataset.v; if (picked.has(k)) picked.delete(k); else picked.add(k);
    b.setAttribute("aria-pressed", String(picked.has(k)));
    const nw = v.querySelector("#rp-nw"); nw.hidden = !picked.has("other"); if (k === "other" && picked.has("other")) v.querySelector("#rp-note").focus();
  }));
  v.querySelector("#rp-r button").focus();
  v.querySelector("form").onsubmit = async e => {
    e.preventDefault(); const msg = v.querySelector("#rp-msg");
    if (!picked.size) { msg.textContent = t("eReason"); msg.classList.add("ng"); return; }
    const reasons = keys.filter(k => picked.has(k));
    const note = picked.has("other") ? v.querySelector("#rp-note").value.trim().slice(0, 200) : "";
    if (picked.has("other") && !note) { msg.textContent = t("eRpOther"); msg.classList.add("ng"); return; }
    const { error } = await sb.from("reports").insert({ kind, target_id: id, reason: reasons[0], reasons, note: note || null, user_id: S.MYID });
    // 1つの投稿への通報は1人1回まで（2回目は「通報済み」として扱う）
    if (error && error.code === "23505") { v.close(); invalidate("myrep"); toast(t("alreadyReported")); render(); return; }
    if (error) { msg.textContent = t("reportFail"); msg.classList.add("ng"); return; }
    v.close(); invalidate("myrep"); toast(t("reportSent")); render();
  };
}

/* ===================================================================
   評価ガイドライン・規約などのページ
   =================================================================== */
function renderGuide(app) {
  app.innerHTML = `${crumb(["#home", t("top")], [null, t("guideTitle")])}
  <article class="doc"><h1>${esc(t("guideTitle"))}</h1><p class="lead">${esc(t("guideLead"))}</p>
    ${t("guide").map(([h, items]) => `<section><h2>${esc(h)}</h2><ul>${items.map(i => `<li>${esc(i)}</li>`).join("")}</ul></section>`).join("")}
    <p><a class="btn" href="#removal">${esc(t("removalTitle"))}</a></p></article>`;
}
function renderLegal(app, key) {
  const d = LEGAL[S.LANG][key];
  const table = d.table ? `<div class="tblwrap"><table class="tbl"><thead><tr>${d.tableHead.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${d.table.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : "";
  const isList = !["help", "about", "contact"].includes(key);
  app.innerHTML = `${crumb(["#home", t("top")], [null, d.title])}
  <article class="doc"><h1>${esc(d.title)}</h1>${d.lead ? `<p class="lead">${esc(d.lead)}</p>` : ""}${table}
    ${key === "about" ? `<dl class="dl">${d.secs.map(([h, it]) => `<dt>${esc(h)}</dt><dd>${it.map(esc).join("<br>")}</dd>`).join("")}</dl>`
      : d.secs.map(([h, items]) => `<section><h2>${esc(h)}</h2>${isList && items.length > 1 ? `<ol class="${/^(第|Article)/.test(h) ? "num" : "plain"}">${items.map(i => `<li>${esc(i)}</li>`).join("")}</ol>` : items.map(i => `<p>${/^[^\s@]+@[^\s@]+\.[a-z]+$/.test(i) ? `<a class="mail" href="mailto:${esc(i)}">${esc(i)}</a>` : esc(i)}</p>`).join("")}</section>`).join("")}
    ${["terms", "privacy", "cookies", "copyright"].includes(key) ? `<p class="small sub">${esc(t("enacted"))}</p>` : ""}</article>`;
}

/* ---------- 削除依頼（ログインしていなくても送れる） ---------- */
function renderRemoval(app, pid) {
  const p = pid ? profById(pid) : null;
  if (!S.form || S.form.kind !== "removal") {
    const u = p ? uniById(p.uni) : null;
    // お名前は入れておかない（依頼する人の名前なので）。大学と先生は、先生のページから来たときだけ入れておく
    S.form = { kind: "removal", name: "", uniId: u ? u.id : "", uni: u ? uName(u) : "", role: null, scopes: [], scopeNote: "", pid: p ? p.id : "", target: p ? pName(p) : "", reason: "", agree: false, done: false };
  }
  const f = S.form;
  if (f.done) { app.innerHTML = `${crumb(["#home", t("top")], [null, t("removalTitle")])}<div class="notice"><b>${esc(t("removalDone"))}</b></div>`; return; }
  const RO = t("roles"), SC = t("scopes");
  // 削除依頼はログインした人だけ（いたずらの大量送信を防ぎ、連絡先はアカウントのメールアドレスを使う）
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#home", t("top")], ["#guidelines", t("guideTitle")], [null, t("removalTitle")])}<section class="title"><h1>${esc(t("removalTitle"))}</h1></section><div class="notice"><b>${esc(t("needLoginRemoval"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  app.innerHTML = `${crumb(["#home", t("top")], ["#guidelines", t("guideTitle")], [null, t("removalTitle")])}
  <section class="title"><h1>${esc(t("removalTitle"))}</h1></section>
  <form id="rmf" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><label class="lb" for="r-name">${esc(t("rName"))}</label><input id="r-name" type="text" maxlength="60" autocomplete="name" value="${esc(f.name)}"></div>
      <div class="q"><span class="lb">${esc(t("rRole"))}</span>${chips("r-role", Object.keys(RO), f.role, k => RO[k])}</div>
      <div class="q"><label class="lb" for="r-uni">${esc(t("rUni"))}</label><div style="position:relative;min-width:0"><input id="r-uni" type="text" maxlength="80" autocomplete="off" value="${esc(f.uni)}"><ul class="dd" id="r-udd" hidden></ul></div></div>
      <div class="q"><label class="lb" for="r-target">${esc(t("rTarget"))}</label><div style="position:relative;min-width:0"><input id="r-target" type="text" maxlength="200" autocomplete="off" value="${esc(f.target)}"><ul class="dd" id="r-pdd" hidden></ul></div></div>
      <div class="q"><span class="lb">${esc(t("rScope"))}<small>${esc(t("multiOk"))}</small></span><div>${multiChips("r-scope", Object.keys(SC), f.scopes, k => SC[k])}
        <div id="r-snw" ${f.scopes.includes("other") ? "" : "hidden"} style="margin-top:12px"><label class="lb" for="r-snote" style="display:block;margin-bottom:4px">${esc(t("rScopeNote"))}</label><textarea id="r-snote" class="ruled" maxlength="300" rows="1">${esc(f.scopeNote)}</textarea></div></div></div>
      <div class="q"><label class="lb" for="r-reason">${esc(t("rReason"))}</label><textarea id="r-reason" class="ruled" maxlength="1000" rows="1">${esc(f.reason)}</textarea></div>
      <div class="q qc"><span class="lb">${esc(t("confirm"))}</span><label class="agree"><input type="checkbox" id="r-agree" ${f.agree ? "checked" : ""}>${esc(t("rAgree"))}</label></div>
    </div>
    <div class="row"><button class="btn solid" type="submit" id="r-sub">${esc(t("send"))}</button><span class="msg" id="r-msg"></span></div>
  </form>`;
  bindChoice("r-role", v => (f.role = v), true);
  bindMulti("r-scope", list => { const had = f.scopes.includes("other"); f.scopes = list; $("#r-snw").hidden = !list.includes("other"); if (!had && list.includes("other")) $("#r-snote").focus(); });
  for (const [id, k] of [["r-name", "name"], ["r-reason", "reason"], ["r-snote", "scopeNote"]]) $("#" + id).oninput = e => { f[k] = e.target.value; f.started = true; };
  // 大学：一覧から候補を出す（一覧にない名前もそのまま送れる）
  const ui = $("#r-uni"), udd = $("#r-udd"), pi = $("#r-target"), pdd = $("#r-pdd");
  const showU = () => {
    const q = norm(ui.value); const hits = q ? allUnis().filter(u => uniMatches(u, q)).slice(0, 8) : [];
    if (!hits.length) { udd.hidden = true; return; }
    udd.innerHTML = hits.map(u => `<li><a href="#" data-uid="${esc(u.id)}"><span>${esc(uName(u))}</span><span class="sub">${esc(uPref(u))}</span></a></li>`).join(""); udd.hidden = false;
    udd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = e => { e.preventDefault(); f.uniId = a.dataset.uid; f.uni = uName(uniById(f.uniId)); ui.value = f.uni; udd.hidden = true; profsOf(f.uniId); pi.focus(); }; });
  };
  ui.oninput = () => { f.uni = ui.value; f.uniId = ""; f.started = true; showU(); }; ui.onblur = () => (udd.hidden = true); kbNav(ui, udd, showU);
  // 対象の先生：大学を選んでいればその大学の先生から、選んでいなければ全大学の先生から候補を出す
  let seq = 0;
  const pickP = p => { f.pid = p.id; f.target = pName(p); pi.value = f.target; pdd.hidden = true; if (!f.uniId && p.uni && uniById(p.uni)) { f.uniId = p.uni; f.uni = uName(uniById(p.uni)); ui.value = f.uni; } };
  const drawP = list => {
    if (!list.length) { pdd.hidden = true; return; }
    pdd.innerHTML = list.map(p => `<li><a href="#" data-pid="${esc(p.id)}"><span>${esc(pName(p))}<span class="sub">　${esc([f.uniId ? "" : uName(uniById(p.uni)), dName(p.dept, p.uni)].filter(Boolean).join("・"))}</span></span></a></li>`).join(""); pdd.hidden = false;
    pdd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = e => { e.preventDefault(); pickP(list.find(x => x.id === a.dataset.pid)); }; });
  };
  const showP = () => {
    const q = norm(pi.value), my = ++seq;
    if (!q) { pdd.hidden = true; return; }
    if (f.uniId) { const list = peek("profs:" + f.uniId); drawP(Array.isArray(list) ? list.filter(p => profMatches(p, q)).slice(0, 8) : []); return; }
    clearTimeout(pi.t);
    pi.t = setTimeout(async () => {
      const v = pi.value.normalize("NFKC").trim().replace(/[%_,()*\\]/g, "");
      if ([...v].length < 2) { if (my === seq) pdd.hidden = true; return; }
      const pats = [...new Set([v, v.split(/\s+/).reverse().join(" ")])].map(x => "%" + x.replace(/\s+/g, "%") + "%");
      const ors = pats.flatMap(pt => [`name.ilike.${pt}`, `name_en.ilike.${pt}`, `kana.ilike.${pt}`]).join(",");
      const { data } = await sb.from("professors").select("id,name,name_en,kana,dept,dept_en,university_id").eq("status", "active").or(ors).limit(8);
      if (my !== seq || !Array.isArray(data)) return;
      drawP(data.map(r => ({ id: r.id, name: r.name || "", en: r.name_en || "", kana: r.kana || "", dept: r.dept || "", deptEn: r.dept_en || "", uni: r.university_id })));
    }, 250);
  };
  pi.onfocus = () => { if (f.uniId) profsOf(f.uniId); };
  pi.oninput = () => { f.target = pi.value; f.pid = ""; f.started = true; showP(); }; pi.onblur = () => (pdd.hidden = true); kbNav(pi, pdd, showP);
  $("#r-agree").onchange = e => (f.agree = e.target.checked);
  $("#rmf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#r-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
    if (!f.name.trim()) return setMsg(t("eRName"), 1);
    if (!f.role) return setMsg(t("eRRole"), 1);
    if (!f.uni.trim()) return setMsg(t("eRUni"), 1);
    // 対象は、登録されている先生を候補から選んだときだけ（知らない先生への依頼は受け付けない）
    if (!f.pid) return setMsg(t("eRTargetPick"), 1);
    if (!f.scopes.length) return setMsg(t("eRScope"), 1);
    if (f.scopes.includes("other") && !f.scopeNote.trim()) return setMsg(t("eRScopeNote"), 1);
    if (!f.reason.trim()) return setMsg(t("eRReason"), 1);
    if (!f.agree) return setMsg(t("eRAgree"), 1);
    S.busy = true; $("#r-sub").disabled = true;
    const prof = f.pid;
    const { error } = await sb.from("removal_requests").insert({ user_id: S.MYID, name: f.name.trim().slice(0, 60), university: f.uni.trim().slice(0, 80), role: f.role, scope: f.scopes[0], scopes: f.scopes, scope_note: f.scopes.includes("other") ? f.scopeNote.trim().slice(0, 300) : null, target: f.target.trim().slice(0, 200), reason: f.reason.trim().slice(0, 1000), email: String((S.ME && S.ME.email) || "").slice(0, 120), professor_id: prof && /^[0-9a-f-]{36}$/.test(prof) ? prof : null });
    S.busy = false;
    if (error) { $("#r-sub").disabled = false; return setMsg(t("reportFail"), 1); }
    f.done = true; invalidate("me", "admin"); render(); window.scrollTo(0, 0); toast(t("removalSent"));
  };
}

/* ===================================================================
   ログイン・新規登録（Googleアカウント／メールアドレスに届くリンク）
   =================================================================== */
/* ---------- パスワード ----------
   ・10文字以上、英字と数字の両方を含む、メールアドレスの一部をそのまま使わない
   ・過去の情報流出で出回っているパスワードは使えない（Have I Been Pwned の照合サービス。
     パスワードそのものは送らず、ハッシュ値の先頭5文字だけを送って照合する方式） */
const pwRules = (pw, email) => {
  const local = String(email || "").split("@")[0].toLowerCase();
  return [
    ["pwLen", pw.length >= 10 && pw.length <= 72],
    ["pwMix", /[A-Za-z]/.test(pw) && /\d/.test(pw)],
    ["pwNoEmail", !(local.length >= 4 && pw.toLowerCase().includes(local))],
  ];
};
async function pwLeaked(pw) {
  try {
    const buf = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw));
    const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("").toUpperCase();
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);
    const r = await fetch("https://api.pwnedpasswords.com/range/" + hex.slice(0, 5), { headers: { "Add-Padding": "true" }, signal: ctl.signal });
    if (!r.ok) return false;
    const tail = hex.slice(5);
    return (await r.text()).split("\n").some(l => { const [h, n] = l.trim().split(":"); return h === tail && Number(n) > 0; });
  } catch { return false; } // 照合できないときは止めない（ほかの条件で守る）
}
const pwField = (id, ac, label) => `<label class="lb small" for="${id}"><b>${esc(label)}</b></label>
  <div class="pwrow"><input id="${id}" type="password" autocomplete="${ac}" class="box" maxlength="72" spellcheck="false" autocapitalize="off"><button type="button" class="pweye" data-eye="${id}" aria-label="${esc(t("pwShow"))}" aria-pressed="false">${esc(t("pwShowS"))}</button></div>`;
const pwRuleList = () => `<ul class="pwrules small" id="pw-rules">${["pwLen", "pwMix"].map(k => `<li data-r="${k}">${esc(t(k))}</li>`).join("")}</ul>`;
function bindPwUi(root, emailFn) {
  root.querySelectorAll("[data-eye]").forEach(b => (b.onclick = () => {
    const i = root.querySelector("#" + b.dataset.eye), show = i.type === "password";
    i.type = show ? "text" : "password"; b.setAttribute("aria-pressed", String(show)); b.textContent = show ? t("pwHideS") : t("pwShowS");
  }));
  const pw = root.querySelector("#pw-new"), list = root.querySelector("#pw-rules");
  if (pw && list) pw.addEventListener("input", () => {
    for (const [k, ok] of pwRules(pw.value, emailFn())) list.querySelector(`[data-r="${k}"]`)?.classList.toggle("ok", ok && !!pw.value);
  });
}
async function checkNewPw(pw, pw2, email, setMsg) {
  const bad = pwRules(pw, email).find(([, ok]) => !ok);
  if (bad) { setMsg(t("ePw_" + bad[0]), 1); return false; }
  if (pw !== pw2) { setMsg(t("ePwMatch"), 1); return false; }
  setMsg(t("pwChecking"));
  if (await pwLeaked(pw)) { setMsg(t("ePwLeak"), 1); return false; }
  return true;
}
const authErr = (error, su, ctx) => {
  const m = String((error && error.message) || "").toLowerCase();
  if (error) console.warn("auth error", error.name, error.status, error.code, error.message);
  // 確認コードで入った状態が消えている（別のタブでログアウトした・時間がたったなど）
  if (ctx === "pw" && error && (error.name === "AuthSessionMissingError" || m.includes("session missing") || error.code === "session_not_found" || error.code === "bad_jwt" || error.status === 401)) return t("eRecoveryLost");
  if (error && (error.status === 429 || m.includes("rate") || m.includes("too many"))) return t("tooMany");
  if (m.includes("invalid login credentials")) return t("eLogin");
  if (m.includes("email not confirmed")) return t("eNotConfirmed");
  if (m.includes("already registered") || m.includes("already been registered")) return t("eRegistered");
  if (error && error.code === "same_password" || (m.includes("different from the old") || (m.includes("same") && m.includes("password")))) return t("ePwSame");
  if (error && error.code === "otp_expired" || m.includes("expired")) return t("eCodeExpired");
  if (m.includes("token") && (m.includes("invalid") || m.includes("not found"))) return t("eCodeWrong");
  if (m.includes("weak") || m.includes("pwned") || m.includes("leaked")) return t("ePwLeak");
  if (m.includes("password should be at least") || m.includes("password is too short")) return t("ePw_pwLen");
  // どれにも当たらないとき：画面に合った言い方にし、原因を調べられるよう短い記号を添える
  const tag = error && (error.code || error.status) ? `（${error.code || error.status}）` : "";
  if (ctx === "pw") return t("ePwSaveFail") + tag;
  if (ctx === "code") return t("eCodeFail") + tag;
  return (su ? t("authFailS") : t("authFail")) + tag;
};

/* ログイン・新規登録のポップアップ（ログインしていない人がログインのリンクを押したとき・ログインが必要な画面を開いたとき） */
let authBox = null;
function openAuth(mode) {
  if (!authBox || !authBox.isConnected) {
    authBox = modal(`<div class="mbox authm"><button type="button" class="mclose" data-close aria-label="${esc(t("close"))}">×</button><div class="authin"></div></div>`, "modal authmodal");
    authBox._onClose = abandonRecovery;
    // 戻るで閉じたあと「進む」を押したら、同じポップアップ（途中の画面）をもう一度開く
    authBox._reopen = () => openAuth(S.authMode || "login");
  }
  S.authMode = mode;
  const inner = authBox.querySelector(".authin");
  renderLogin(inner, mode, true);
  const f = inner.querySelector("#lg-email, #rs-email"); if (f) f.focus({ preventScroll: true });
}
function closeAuth() { if (authBox && authBox.isConnected) { authBox._noReopen = true; authBox.close(); } authBox = null; }
/* 再設定の途中（新しいパスワードを決めていない）でポップアップを閉じたら、ログアウトする */
function abandonRecovery() { if (S.recoveryPending) { setRecoveryPending(false); pendSet("recovery", null); sb.auth.signOut({ scope: "local" }).catch(() => {}); toast(t("rsAbandoned")); } }
function autoAuth() {
  if (S.AUTH !== "guest" || (authBox && authBox.isConnected) || S.autoAuthFor === location.hash) return;
  S.autoAuthFor = location.hash; openAuth("login");
}
document.addEventListener("click", e => {
  const a = e.target.closest('a[href="#login"],a[href="#signup"],a[href="#reset"]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  if (S.AUTH === "in" || (route().v === "login" && !a.closest(".authmodal"))) return;
  e.preventDefault(); openAuth(a.getAttribute("href").slice(1));
});
// 新規登録の画面の「利用規約」「プライバシーポリシー」は、別のタブではなくその場で上に重ねて開く
document.addEventListener("click", e => {
  const a = e.target.closest("a[data-doc]");
  if (!a || e.button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault(); openDoc(a.dataset.doc);
});
function openDoc(key) {
  const v = modal(`<div class="mbox docm"><div class="doch"><button type="button" class="mclose" data-back aria-label="${esc(t("close"))}">×</button></div><div class="docb"></div></div>`, "modal docmodal");
  const body = v.querySelector(".docb"); renderLegal(body, key);
  body.querySelector(".crumb")?.remove();
  // 戻る・×・Esc・外側のクリックでは、この重ねた画面だけを閉じる（下の新規登録はそのまま）
  const back = () => v.close();
  v.addEventListener("click", e => { if (e.target === v || e.target.closest("[data-back]")) { e.stopPropagation(); back(); } }, true);
  v.querySelector("[data-back]").focus({ preventScroll: true });
}
// 別の画面に移ったら、自動で開いたポップアップは閉じる
window.addEventListener("hashchange", closeAuth);

/* ---------- Google でログイン（Google のアカウント選択 → ID トークンを Supabase に渡す） ---------- */
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || "";
const randHex = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, "0")).join("");
async function sha256Hex(s) { const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)); return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join(""); }
/* Google のアカウント選択画面を必ず出し、ID トークンを受け取って、このサイトのアドレスに戻る */
async function startGoogleSelect() {
  const nonce = randHex(16), state = randHex(12);
  try {
    sessionStorage.setItem("g.nonce", nonce); sessionStorage.setItem("g.state", state);
    sessionStorage.setItem("g.ret", location.hash && !/^#(login|signup|reset)$/.test(location.hash) ? location.hash : "#home");
  } catch {}
  const q = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID, redirect_uri: location.origin + "/", response_type: "id_token",
    scope: "openid email profile", nonce: await sha256Hex(nonce), state, prompt: "select_account",
  });
  location.assign("https://accounts.google.com/o/oauth2/v2/auth?" + q);
}
// Google から戻ってきたとき（アドレスの # 以降に id_token が付いている）
async function finishGoogleSelect() {
  const h = location.hash.slice(1);
  if (!/(^|&)(id_token|error)=/.test(h) || !/(^|&)state=/.test(h)) return;
  const q = new URLSearchParams(h);
  let nonce = "", state = "", ret = "#home";
  try { nonce = sessionStorage.getItem("g.nonce") || ""; state = sessionStorage.getItem("g.state") || ""; ret = sessionStorage.getItem("g.ret") || "#home"; ["g.nonce", "g.state", "g.ret"].forEach(k => sessionStorage.removeItem(k)); } catch {}
  history.replaceState(null, "", location.pathname + location.search + ret);   // トークンをアドレスに残さない
  if (q.get("error")) { if (q.get("error") !== "access_denied") toast(t("authFail")); return; }
  if (!state || q.get("state") !== state || !nonce) { toast(t("authFail")); return; }
  const { error } = await sb.auth.signInWithIdToken({ provider: "google", token: q.get("id_token"), nonce });
  if (error) { console.error(error); toast(t("authFail")); } else toast(t("loggedIn"));
}

function renderLogin(app, mode, inModal) {
  if (mode === "newpw") return renderNewPw(app);
  if (mode === "reset") return renderReset(app, inModal);
  const su = mode === "signup";
  // 確認コードを送ったあとは、ログインのタブに移っても、新規登録に戻ればコードの入力画面から続けられる
  if (su && !S.pendingSignup) S.pendingSignup = pendGet("signup");
  // パスワードの再設定でコードを送ったあとは、ログインを開いても、その続き（コードの入力）から始める
  if (!su && pendGet("recovery")) return renderReset(app, inModal);
  if (S.AUTH === "in") { app.innerHTML = `<section class="auth-card"><h1>${esc(su ? t("signupTitle") : t("loginTitle"))}</h1><div class="notice"><b>${esc(t("signedInAs", (S.ME && S.ME.name) || t("signedIn")))}</b></div><a class="btn" href="#home">${esc(t("backTop"))}</a></section>`; return; }
  const note = S.authNote; S.authNote = "";
  app.innerHTML = `<section class="auth-card">
    ${inModal ? `<h2 class="authh">${esc(t("brand"))}</h2>` : ""}
    <div class="tabs" role="tablist"><a role="tab" href="#login" aria-selected="${!su}">${esc(t("loginTitle"))}</a><a role="tab" href="#signup" aria-selected="${su}">${esc(t("signupTitle"))}</a></div>
    ${note ? `<div class="notice"><b>${esc(note)}</b></div>` : ""}
    <button type="button" class="btn wide gbtn" id="lg-google"><svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.8 6C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.4-.8-3-.8-4.7s.3-3.2.8-4.7l-7.8-6C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.8-6z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.8 6C6.6 42.6 14.6 48 24 48z"/></svg><span>${esc(t("google"))}</span></button>
    <div class="or"><span>${esc(t("or"))}</span></div>
    <form id="lg-form" novalidate>
      <label class="lb small" for="lg-email"><b>${esc(t("emailL"))}</b></label>
      <input id="lg-email" type="email" autocomplete="${su ? "email" : "username"}" class="box" maxlength="120" spellcheck="false" autocapitalize="off">
            ${su ? pwField("pw-new", "new-password", t("pwL")) + pwRuleList() + pwField("pw-new2", "new-password", t("pw2L"))
              + `<label class="lb small" for="lg-name"><b>${esc(t("unameL"))}</b></label><input id="lg-name" type="text" class="box" maxlength="30" autocomplete="nickname">`
              + `<label class="agree"><input type="checkbox" id="lg-agree"><span>${esc(t("agreeA"))}<a href="#terms" data-doc="terms">${esc(t("fTerms"))}</a>${esc(t("agreeB"))}<a href="#privacy" data-doc="privacy">${esc(t("fPrivacy"))}</a>${esc(t("agreeC"))}</span></label>`
              : pwField("pw-cur", "current-password", t("pwL"))}
      <button class="btn solid wide" type="submit" id="lg-send">${esc(su ? t("doSignup") : t("doLogin"))}</button>
      ${su ? `<p class="small sub">${esc(t("signupNote"))}</p>` : `<p class="small"><a href="#reset">${esc(t("forgotPw"))}</a></p>`}
      <div class="msg" id="lg-msg" aria-live="polite"></div>
    </form>
  </section>`;
  const msg = $("#lg-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const done = () => { toast(t("loggedIn")); if (inModal) closeAuth(); else go("home"); };
  const agreed = () => !su || $("#lg-agree").checked;
  if (su && S.pendingSignup && S.pendingSignup.email && Date.now() - S.pendingSignup.at < 3600e3) { renderSignupCode(app, S.pendingSignup.email, done); return; }
  if (!su && S.loginPrefill) { const lp = S.loginPrefill; S.loginPrefill = null; const em = app.querySelector("#lg-email"); if (em) em.value = lp.email || ""; setMsg(lp.note); const pc = app.querySelector("#pw-cur"); if (pc) pc.focus(); }
  bindPwUi(app, () => $("#lg-email").value);
  $("#lg-google").onclick = async () => {
    // 新規登録の画面では、Googleで登録するときも先に「同意します」を確かめる（同意は登録後に記録する）
    if (su && !agreed()) return setMsg(t("eAgreeS"), 1);
    if (su) { try { localStorage.setItem("kohyo.agreed", TERMS_VERSION); } catch {} }
    // Google のアカウント一覧を必ず出して選んでもらう（戻り先はこのサイトなので、Google の画面に Supabase のアドレスが出ない）
    if (GOOGLE_CLIENT_ID && window.crypto && crypto.subtle) return startGoogleSelect();
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
    if (error) setMsg(t("authFail"), 1);
  };
  $("#lg-form").onsubmit = async e => {
    e.preventDefault();
    if (S.busy) return;
    const em = $("#lg-email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return setMsg(t("eEmail"), 1);
    if (su) {
      if (!$("#lg-name").value.trim()) return setMsg(t("eUname"), 1);
      if (!agreed()) return setMsg(t("eAgreeS"), 1);
    }
    const btn = $("#lg-send"); S.busy = true; btn.disabled = true;
    try {
      if (!su) {
        const pw = $("#pw-cur").value;
        if (!pw) return setMsg(t("ePwEmpty"), 1);
        busyOn(app.querySelector("#lg-form"), t("loggingIn"));
        const { error } = await sb.auth.signInWithPassword({ email: em, password: pw });
        busyOff(app.querySelector("#lg-form"));
        if (error) {
          setMsg(authErr(error), 1);
          if (/not confirmed/i.test(error.message || "")) {
            msg.insertAdjacentHTML("beforeend", ` <button type="button" class="btn sm" id="lg-resend">${esc(t("enterCode"))}</button>`);
            $("#lg-resend").onclick = async () => { if (codeLeft() > 0) return codeWaitMsg(msg); const r = await sb.auth.resend({ type: "signup", email: em }); if (r.error && !/after|seconds|rate/i.test(r.error.message || "")) return setMsg(authErr(r.error), 1); codeMark(); S.pendingSignup = { email: em, at: Date.now() }; pendSet("signup", S.pendingSignup); renderSignupCode(app, em, done); };
          }
          return;
        }
        $("#pw-cur").value = "";
        done();
        return;
      }
      const pw = $("#pw-new").value, pw2 = $("#pw-new2").value;
      if (codeLeft() > 0) return codeWaitMsg(msg);
      busyOn(app.querySelector("#lg-form"), t("pwChecking"));
      const okPw = await checkNewPw(pw, pw2, em, setMsg);
      busyOff(app.querySelector("#lg-form"));
      if (!okPw) return;
      busyOn(app.querySelector("#lg-form"), t("sendingCode"));
      try { localStorage.setItem("kohyo.agreed", TERMS_VERSION); } catch {}
      const uname = $("#lg-name").value.trim().slice(0, 30);
      const { data, error } = await sb.auth.signUp({ email: em, password: pw, options: { emailRedirectTo: location.origin + location.pathname, data: { display_name: uname } } });
      busyOff(app.querySelector("#lg-form"));
      if (error) return setMsg(authErr(error, 1), 1);
      codeMark();
      // すでに登録済みのアドレスでは、登録済みかどうかを外に漏らさないよう、Supabase は空の結果を返す
      if (data && data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) return setMsg(t("eRegistered"), 1);
      $("#pw-new").value = $("#pw-new2").value = "";
      if (data && data.session) { done(); return; }
      // メールで届いた6桁の確認コードを入力してもらう
      S.pendingSignup = { email: em, at: Date.now() }; pendSet("signup", S.pendingSignup);
      renderSignupCode(app, em, done);
    } finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
  };
}
/* ユーザー名の登録（必須）。外側では閉じない。×で閉じたときは、名前がないまま使えないのでログアウトする */
function askName() {
  if (!S.ME || S.ME.hasName || MODALS.some(m => m.dataset.req)) return;
  const v = modal(`<form class="mbox cf" novalidate><h2>${esc(t("nameNeedT"))}</h2><p class="small">${esc(t("nameNeedL"))}</p>
    <label class="lb small" for="nm-in"><b>${esc(t("unameL"))}</b></label><input id="nm-in" class="box" maxlength="30" autocomplete="nickname">
    <div class="row"><button class="btn solid" type="submit">${esc(t("nameSave"))}</button><span class="msg" id="nm-msg"></span></div></form>`);
  v.dataset.req = "1";
  v._onReqClose = async () => { v.dataset.req = ""; v.close(); await sb.auth.signOut().catch(() => {}); };
  const inp = v.querySelector("#nm-in"); inp.focus();
  v.querySelector("form").onsubmit = async e => {
    e.preventDefault();
    const name = inp.value.replace(/\s+/g, " ").trim();
    const msg = v.querySelector("#nm-msg");
    if (!name || [...name].length > 30) { msg.textContent = t("eUname"); msg.classList.add("ng"); return; }
    const { error } = await sb.auth.updateUser({ data: { display_name: name } });
    if (error) { msg.textContent = t("reportFail"); msg.classList.add("ng"); return; }
    S.ME.name = name; S.ME.hasName = true; v.dataset.req = ""; v.close(); toast(t("nameSaved")); renderAuth(); render();
  };
}
const SIGNUP_LINK_FALLBACK = false;
/* 確認や送信のあいだは、画面の上に「確認しています…」を重ねて、押せない・待っていることがわかるようにする */
function busyOn(root, text) {
  const card = root.closest(".auth-card") || root; let o = card.querySelector(":scope > .busyov");
  if (!o) { o = document.createElement("div"); o.className = "busyov"; o.setAttribute("role", "status"); o.innerHTML = `<div class="lbar" aria-hidden="true"><i></i></div><p></p>`; card.appendChild(o); }
  o.querySelector("p").textContent = text;
}
function busyOff(root) { const card = root.closest(".auth-card") || root; const o = card.querySelector(":scope > .busyov"); if (o) o.remove(); }
/* 読点（、）と文の終わり（。）で改行する。改行した「、」は消し、「。」は残す（確認コードの画面の短い説明文） */
const brComma = s => esc(s).replace(/、(?=.)/g, "<br>").replace(/。(?=.)/g, "。<br>");
const PEND = { signup: "kohyo.pendingSignup", recovery: "kohyo.pendingReset" };
const pendGet = type => { try { const v = JSON.parse(sessionStorage.getItem(PEND[type]) || "null"); return v && Date.now() - v.at < 3600e3 ? v : null; } catch { return null; } };
const pendSet = (type, v) => { try { v ? sessionStorage.setItem(PEND[type], JSON.stringify(v)) : sessionStorage.removeItem(PEND[type]); } catch {} };
/* 確認コードの送信は、どの画面・どのメールアドレスでも、前の送信から120秒あける（ログインに戻って送り直しても、待ち時間は続く） */
const CODE_GAP = 120e3;
const codeLeft = () => { let at = 0; try { at = Number(localStorage.getItem("kohyo.codeAt") || 0); } catch {} return Math.max(0, Math.ceil((at + CODE_GAP - Date.now()) / 1000)); };
const codeMark = () => { try { localStorage.setItem("kohyo.codeAt", String(Date.now())); } catch {} };
// 待っているあいだは「あと○秒」を数えて出す。送れるようになったら消す
function codeWaitMsg(msgEl) {
  const my = (msgEl._wait = (msgEl._wait || 0) + 1);
  const f = () => { if (!msgEl.isConnected || msgEl._wait !== my) return; const l = codeLeft(); if (l > 0) { msgEl.textContent = t("cWaitSend", l); msgEl.classList.add("ng"); setTimeout(f, 1000); } else { msgEl.textContent = ""; msgEl.classList.remove("ng"); } };
  f();
}
// 確認コードの入力の間違い。Supabase は「違う」と「期限切れ」を同じ返事にするので、送ってからの時間で分ける（期限は1時間）
const codeErr = (error, sentAt) => {
  const m = String((error && error.message) || "").toLowerCase();
  if (error && (error.status === 429 || m.includes("rate") || m.includes("too many"))) return t("tooMany");
  if ((error && error.code === "otp_expired") || m.includes("expired") || m.includes("invalid") || m.includes("not found")) return sentAt && Date.now() - sentAt > 3600e3 ? t("eCodeExpired") : t("eCodeWrong");
  return authErr(error, 0, "code");
};
/* 新規登録：メールで届いた6桁の確認コードを入力して、登録を完了する */
function renderSignupCode(app, email, done) { renderEmailCode(app, "signup", email, done); }
/* メールで届いた6桁の確認コードを入力する画面（新規登録・パスワードの再設定で共通） */
function renderEmailCode(app, type, email, onOk) {
  const form = app.querySelector("#lg-form, #rs-form"); if (!form) return;
  // コードの入力中は、Googleのボタンなどは隠して入力に集中できるようにする
  app.querySelectorAll("#lg-google, .auth-card .or, .auth-card .switch").forEach(x => (x.hidden = true));
  form.innerHTML = `<div class="codelead"><p>${brComma(t("codeSentTo"))}<b class="nobr" style="display:block"></b></p>${type === "signup" ? `<p>${brComma(t("suCodeHow"))}</p>` : ""}<p>${brComma(t("spamNote"))}</p></div>
    <label class="lb small" for="su-code"><b>${esc(t("cCodeL"))}</b></label>
    <div class="coderow"><input id="su-code" class="box codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" spellcheck="false"><button class="btn solid" type="submit" id="su-ok">${esc(t("cCodeBtn"))}</button></div>
    <p class="small coderow2"><button type="button" class="linkbtn" id="su-resend"></button></p>
    <div class="msg" id="su-msg" aria-live="polite"></div>`;
  // やめる・別のメールアドレスにするリンクは、ほかの画面の「ログインに戻る」と同じく一番下に置く
  const card = form.closest(".auth-card");
  if (card) { card.querySelectorAll(".codeback").forEach(x => x.remove()); card.insertAdjacentHTML("beforeend", `<p class="small switch codeback"><button type="button" class="linkbtn" id="su-restart">${esc(t(type === "signup" ? "suRestart" : "rsRestart"))}</button></p>`); }
  form.querySelector(".codelead b").textContent = email;
  const inp = form.querySelector("#su-code"), msg = form.querySelector("#su-msg"), rs = form.querySelector("#su-resend");
  const setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const pend = pendGet(type); let sentAt = (pend && pend.email === email && pend.at) || Date.now();
  const tick = () => { if (!rs.isConnected) return; const left = codeLeft(); rs.disabled = left > 0; rs.textContent = left > 0 ? t("cResendIn", left) : t("cResend"); if (left > 0) setTimeout(tick, 1000); };
  tick();
  // 別のメールアドレスにするとき・やめるときだけ、最初の画面に戻る
  (card || form).querySelector("#su-restart").onclick = () => { pendSet(type, null); if (type === "signup") S.pendingSignup = null; renderLogin(app, type === "signup" ? "signup" : "login", !!app.closest(".authm")); };
  rs.onclick = async () => {
    if (codeLeft() > 0) return tick();
    rs.disabled = true; busyOn(form, t("sending"));
    const r = type === "signup" ? await sb.auth.resend({ type: "signup", email }) : await sb.auth.resetPasswordForEmail(email);
    busyOff(form);
    if (r.error) setMsg(authErr(r.error), 1); else { codeMark(); sentAt = Date.now(); pendSet(type, { email, at: sentAt }); setMsg(t("cResent")); }
    tick();
  };
  // 6桁を入れても自動では確かめない（「確認する」を押したときに確かめる）
  inp.oninput = () => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); };
  inp.focus({ preventScroll: true });
  form.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    if (!/^\d{6}$/.test(inp.value)) return setMsg(t("eCode"), 1);
    S.busy = true; busyOn(form, t("verifying"));
    if (type === "recovery") setRecoveryPending(true);
    const { error } = await sb.auth.verifyOtp({ email, token: inp.value, type });
    if (error && type === "recovery") setRecoveryPending(false);
    S.busy = false; busyOff(form);
    if (error) { inp.select(); return setMsg(codeErr(error, sentAt), 1); }
    pendSet(type, null); if (type === "signup") S.pendingSignup = null;
    onOk();
  };
}
/* パスワードを忘れたとき：再設定用のメールを送る */
function renderReset(app, inModal) {
  app.innerHTML = `<section class="auth-card"><h1 class="${inModal ? "authh" : ""}">${esc(t("resetTitle"))}</h1>
    <form id="rs-form" novalidate><p class="rslead">${esc(t("rsLead"))}</p><label class="lb small" for="rs-email"><b>${esc(t("emailL"))}</b></label>
    <input id="rs-email" type="email" autocomplete="email" class="box" maxlength="120">
    <button class="btn solid wide" type="submit" id="rs-send">${esc(t("rsSendCode"))}</button><div class="msg" id="rs-msg" aria-live="polite"></div></form>
    <p class="small switch"><a href="#login" data-rsback>${esc(t("backLogin"))}</a></p></section>`;
  const msg = $("#rs-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const form = app.querySelector("#rs-form");
  app.querySelector("[data-rsback]").addEventListener("click", () => pendSet("recovery", null), true);
  // コードの確認が済んだら、そのまま新しいパスワードを決める
  const ok = () => renderRecoveryPw(app, inModal, pendGet("recovery") ? pendGet("recovery").email : "");
  const pend = pendGet("recovery");
  if (pend) return renderEmailCode(app, "recovery", pend.email, ok);
  form.onsubmit = async e => {
    e.preventDefault();
    const em = $("#rs-email").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return setMsg(t("eEmail"), 1);
    if (codeLeft() > 0) return codeWaitMsg(msg);
    busyOn(form, t("sendingCode"));
    const { error } = await sb.auth.resetPasswordForEmail(em, { redirectTo: location.origin + location.pathname });
    busyOff(form);
    if (error && (error.status === 429 || /rate/i.test(error.message || ""))) return setMsg(t("tooMany"), 1);
    codeMark();
    // 登録の有無は知らせない（他人のアドレスが登録済みか探れないように）。登録がなければコードは届かない
    pendSet("recovery", { email: em, at: Date.now() });
    renderEmailCode(app, "recovery", em, ok);
  };
}
/* パスワードの再設定：確認コードのあとに、その場で新しいパスワードを決める。
   決めずに閉じたり読み込み直したりしたら、ログアウトする（メールだけでログインできてしまわないように） */
function setRecoveryPending(on) { S.recoveryPending = on; try { on ? sessionStorage.setItem("kohyo.recovering", "1") : sessionStorage.removeItem("kohyo.recovering"); } catch {} }
function renderRecoveryPw(app, inModal, pendEmail) {
  app.innerHTML = `<section class="auth-card"><h1 class="${inModal ? "authh" : ""}">${esc(t("newPwTitle"))}</h1>
    <form id="np-form" novalidate>${pwField("pw-new", "new-password", t("pwNewL"))}${pwRuleList()}${pwField("pw-new2", "new-password", t("pw2L"))}
    <button class="btn solid wide" type="submit" id="np-send">${esc(t("newPwSave"))}</button><div class="msg" id="np-msg" aria-live="polite"></div></form>
    <p class="small switch"><a href="#login" id="np-back">${esc(t("backLogin"))}</a></p></section>`;
  // 「ログインに戻る」：新しいパスワードを決めずにやめる（コードで入った状態は消す）
  app.querySelector("#np-back").onclick = async e => {
    e.preventDefault(); if (S.busy) return;
    await sb.auth.signOut({ scope: "local" }).catch(() => {}); setRecoveryPending(false); pendSet("recovery", null);
    S.loginPrefill = pendEmail ? { email: pendEmail } : null; renderLogin(app, "login", inModal);
  };
  const form = app.querySelector("#np-form"), msg = app.querySelector("#np-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const email = pendEmail || "";
  bindPwUi(app, () => email);
  app.querySelector("#pw-new").focus();
  form.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const pw = app.querySelector("#pw-new").value, pw2 = app.querySelector("#pw-new2").value;
    S.busy = true;
    try {
      busyOn(form, t("pwChecking"));
      const okPw = await checkNewPw(pw, pw2, email, setMsg);
      if (!okPw) { busyOff(form); return; }
      busyOn(form, t("saving2"));
      const { error } = await sb.auth.updateUser({ password: pw });
      if (error) { busyOff(form); return setMsg(authErr(error, 0, "pw"), 1); }
      // 新しいパスワードを保存したら、いったんログアウトして、ログインの画面で新しいパスワードを入れてもらう
      await sb.auth.signOut().catch(() => {});
      setRecoveryPending(false); pendSet("recovery", null);
      busyOff(form);
      S.loginPrefill = { email, note: t("rsDoneLogin") };
      renderLogin(app, "login", inModal);
    } finally { S.busy = false; }
  };
}
/* 新しいパスワードを決める（再設定メールから戻ったとき・マイページから変更するとき） */
function renderNewPw(app) {
  if (S.AUTH !== "in") { app.innerHTML = `<section class="auth-card"><h1>${esc(t("newPwTitle"))}</h1><div class="notice"><b>${esc(t("newPwNeedLink"))}</b></div><a class="btn" href="#reset">${esc(t("resetTitle"))}</a></section>`; return; }
  app.innerHTML = `<section class="auth-card"><h1>${esc(t("newPwTitle"))}</h1>
    <form id="np-form" novalidate>${pwField("pw-new", "new-password", t("pwNewL"))}${pwRuleList()}${pwField("pw-new2", "new-password", t("pw2L"))}
    <button class="btn solid wide" type="submit" id="np-send">${esc(t("newPwSave"))}</button><div class="msg" id="np-msg" aria-live="polite"></div></form>
    <p class="small switch"><a href="#login" id="np-back">${esc(t("backLogin"))}</a></p></section>`;
  $("#np-back").onclick = async e => { e.preventDefault(); await sb.auth.signOut().catch(() => {}); go("login"); };
  const msg = $("#np-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const email = (S.SESSION && S.SESSION.user && S.SESSION.user.email) || "";
  bindPwUi(app, () => email);
  $("#np-form").onsubmit = async e => {
    e.preventDefault();
    const pw = $("#pw-new").value, pw2 = $("#pw-new2").value;
    $("#np-send").disabled = true;
    try {
      const form = app.querySelector("#np-form");
      busyOn(form, t("pwChecking"));
      const okPw = await checkNewPw(pw, pw2, email, setMsg);
      if (!okPw) { busyOff(form); return; }
      busyOn(form, t("saving2"));
      const { error } = await sb.auth.updateUser({ password: pw });
      busyOff(form);
      if (error) return setMsg(authErr(error, 0, "pw"), 1);
      $("#pw-new").value = $("#pw-new2").value = "";
      toast(t("newPwDone")); go("me");
    } finally { const b = $("#np-send"); if (b) b.disabled = false; }
  };
}
function renderConsent(app) {
  app.innerHTML = `<section class="auth-card"><h1>${esc(t("consentTitle"))}</h1><p>${esc(t("consentLead"))}</p>
    <label class="agree"><input type="checkbox" id="cs-agree"><span>${esc(t("agreeA"))}<a href="#terms" data-doc="terms">${esc(t("fTerms"))}</a>${esc(t("agreeB"))}<a href="#privacy" data-doc="privacy">${esc(t("fPrivacy"))}</a>${esc(t("agreeC"))}</span></label>
    <div class="row"><button class="btn solid" id="cs-ok">${esc(t("consentOk"))}</button><button class="btn" id="cs-out">${esc(t("signOut"))}</button></div><div class="msg" id="cs-msg"></div></section>`;
  $("#cs-ok").onclick = async () => {
    if (!$("#cs-agree").checked) { $("#cs-msg").textContent = t("eAgreeS"); $("#cs-msg").classList.add("ng"); return; }
    const { error } = await sb.from("consents").upsert({ user_id: S.MYID, terms_version: TERMS_VERSION });
    if (error) { $("#cs-msg").textContent = t("postFail"); return; }
    S.CONSENTED = true; render();
  };
  $("#cs-out").onclick = () => sb.auth.signOut();
}

/* ===================================================================
   教員の方へ（本人確認と返信）
   =================================================================== */
function renderFaculty(app) {
  const head = `${crumb(["#home", t("top")], [null, t("facTitle")])}<section class="title"><h1>${esc(t("facTitle"))}</h1></section>`;
  // できること（短く）
  const perks = `<section class="facbox"><h2>${esc(t("facLead"))}</h2><ul class="perks2">${t("facPerks").map(x => `<li>${esc(x)}</li>`).join("")}</ul></section>`;
  // ログインしていない人だけ：本人確認の流れと、ログインの入口
  if (S.AUTH !== "in") {
    app.innerHTML = head + perks + `<section class="facbox"><h2>${esc(t("facHow"))}</h2><ol class="steps">${t("facSteps").map(x => `<li>${esc(x)}</li>`).join("")}</ol>
      <div class="row"><a class="btn" href="#login">${esc(t("loginBtn"))}</a><a class="btn solid" href="#signup">${esc(t("signupBtn"))}</a></div></section>`;
    return;
  }
  // 申請を送った直後と、コードの確認が終わった直後は、読み込みを待たずにすぐ画面を出す
  if (S.claimStep && S.claimLocal) return renderClaimCode(app, head, S.claimLocal);
  if (S.claimDoneLocal) { app.innerHTML = head + perks + `<div class="notice"><b>${esc(t("claimPending"))}</b></div>`; return; }
  const vps = myVerified(), claims = need("myclaims", L.myClaims);
  if (vps === undefined || claims === undefined) { app.innerHTML = head + LOADING(); return; }
  if (Array.isArray(vps) && vps.length) {
    const pid = vps[0], p = profById(pid), rs = reviewsOf(pid);
    if (!p || !Array.isArray(rs)) { app.innerHTML = head + LOADING(); return; }
    const s = statsOf(rs), replies = need("replies:" + pid, () => L.replies(pid)) || {};
    app.innerHTML = `${crumb(["#home", t("top")], [null, t("facTitle")])}
    <section class="title"><h1>${esc(t("dashTitle", pName(p)))}</h1></section>
    <div class="figs"><div><b>${s.n ? s.q.toFixed(1) : "—"}</b><span>${esc(t("ov"))}</span></div><div><b>${s.n}</b><span>${esc(t("count"))}</span></div><div><b>${s.n && s.again != null ? s.again + "%" : "—"}</b><span>${esc(t("again"))}</span></div><div><b>${s.n ? s.d.toFixed(1) : "—"}</b><span>${esc(t("diff"))}</span></div></div>
    <div class="row"><a class="btn" href="#p.${esc(pid)}">${esc(t("openPage"))}</a></div>
    <section><div class="tabs"><button aria-selected="true">${esc(t("recent"))}</button></div>
      ${rs.slice(0, 30).map(r => `<article class="adm"><div class="l1"><b>${esc(r.course)}</b><span class="sq ${cls(r.q)}" style="width:40px;height:32px;font-size:14px">${r.q.toFixed(1)}</span><span class="sub small">${fmtDate(r.at)}</span></div>${r.text ? trP("fd_" + r.id, r.text, "quote") : ""}${replyHTML(r, replies[r.id], true)}</article>`).join("")}
    </section>`;
    return;
  }
  const c = Array.isArray(claims) ? claims[0] : null;
  if (c && c.status === "pending" && c.email_verified_at) { app.innerHTML = head + perks + `<div class="notice"><b>${esc(t("claimPending"))}</b></div>`; return; }
  if (!S.form || S.form.kind !== "claim") {
    S.form = { kind: "claim", uni: S.lastUni || "", pid: "", pq: "", email: "", title: "", agree: false };
    // メールアドレスを変えるときは、前の申請の大学・ページを引き継ぐ
    if (c && c.status === "pending") { const p = profById(c.professor_id); Object.assign(S.form, { uni: c.university_id, pid: p ? c.professor_id : "", pq: p ? pName(p) : "", title: c.title || "", email: c.email || "" }); }
  }
  const f = S.form;
  app.innerHTML = head + perks + `
  ${c && c.status === "rejected" ? `<div class="notice"><b>${esc(t("claimRejected"))}</b></div>` : ""}
  <section class="facbox"><h2>${esc(t("claimTitle"))}</h2><p class="faclead">${esc(t("claimLead"))}</p>
  <form id="cf" novalidate style="display:flex;flex-direction:column;gap:20px">
    <div class="sheet">
      <div class="q"><label class="lb" for="c-uni-q">${esc(t("cUni"))}</label><div style="position:relative;min-width:0"><input id="c-uni-q" type="text" autocomplete="off" value="${esc(f.uni ? uName(uniById(f.uni)) : "")}"><ul class="dd" id="c-udd" hidden></ul></div></div>
      <div class="q"><label class="lb" for="c-prof">${esc(t("cProf"))}</label><div style="position:relative;min-width:0"><input id="c-prof" type="text" autocomplete="off" value="${esc(f.pq)}"><ul class="dd" id="c-dd" hidden></ul></div></div>
      <div class="q"><label class="lb" for="c-title">${esc(t("cTitle"))}</label><input id="c-title" type="text" maxlength="40" value="${esc(f.title)}"></div>
      <div class="q"><label class="lb" for="c-email">${esc(t("cEmail"))}</label><div><input id="c-email" type="email" maxlength="120" autocomplete="email" value="${esc(f.email)}"></div></div>
      <div class="q qc"><span class="lb">${esc(t("confirm"))}</span><label class="agree"><input type="checkbox" id="c-agree" ${f.agree ? "checked" : ""}>${esc(t("cAgree"))}</label></div>
    </div>
    <div class="row"><button class="btn solid" type="submit" id="c-sub">${esc(t("claimSend"))}</button><span class="msg" id="c-msg"></span></div>
  </form></section>`;
  const ui = $("#c-uni-q"), udd = $("#c-udd"), pi = $("#c-prof"), dd = $("#c-dd");
  const showU = () => {
    const q = norm(ui.value); const hits = q ? allUnis().filter(u => uniMatches(u, q)).slice(0, 8) : [];
    if (!hits.length) { udd.hidden = true; return; }
    udd.innerHTML = hits.map(u => `<li><a href="#" data-uid="${esc(u.id)}"><span>${esc(uName(u))}</span><span class="sub">${esc(uPref(u))}</span></a></li>`).join(""); udd.hidden = false;
    udd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = e => { e.preventDefault(); f.uni = a.dataset.uid; ui.value = uName(uniById(f.uni)); udd.hidden = true; f.pid = ""; f.pq = ""; pi.value = ""; profsOf(f.uni); }; });
  };
  ui.oninput = () => { f.uni = ""; f.started = true; showU(); }; ui.onblur = () => (udd.hidden = true); kbNav(ui, udd, showU);
  const showC = () => {
    const q = norm(pi.value); const list = f.uni ? peek("profs:" + f.uni) : null;
    const hits = q && Array.isArray(list) ? list.filter(p => profMatches(p, q)).slice(0, 8) : [];
    if (!hits.length) { dd.hidden = true; return; }
    dd.innerHTML = hits.map(p => `<li><a href="#" data-pid="${esc(p.id)}"><span>${esc(pName(p))}<span class="sub">　${esc(dName(p.dept, p.uni))}</span></span></a></li>`).join(""); dd.hidden = false;
    dd.querySelectorAll("a").forEach(a => { a.onmousedown = e => e.preventDefault(); a.onclick = e => { e.preventDefault(); const p = list.find(x => x.id === a.dataset.pid); f.pid = p.id; f.pq = pName(p); pi.value = f.pq; dd.hidden = true; }; });
  };
  pi.onfocus = () => { if (f.uni) profsOf(f.uni); };
  pi.oninput = () => { f.pq = pi.value; f.pid = ""; f.started = true; showC(); }; pi.onblur = () => (dd.hidden = true); kbNav(pi, dd, showC);
  $("#c-email").oninput = e => (f.email = e.target.value); $("#c-title").oninput = e => (f.title = e.target.value);
  $("#c-agree").onchange = e => (f.agree = e.target.checked);
  if (S.claimErr) { const m = $("#c-msg"); m.textContent = S.claimErr; m.classList.add("ng"); S.claimErr = ""; }
  $("#cf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const msg = $("#c-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
    if (!f.uni) return setMsg(t("eCUni"), 1);
    if (!f.pid) return setMsg(t("eCProf"), 1);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setMsg(t("eCEmail"), 1);
    if (!f.agree) return setMsg(t("eCAgree"), 1);
    if (codeLeft() > 0) return codeWaitMsg(msg);
    // 待たせないよう、送信の返事を待たずに確認コードの画面へ切り替える（失敗したら入力画面に戻して理由を出す）。
    // 入力した内容は残しておき、ブラウザの「戻る」で入力画面に戻れるように履歴を1つ足す
    S.busy = true; S.claimStep = true; S.claimLocal = { id: null, email: f.email.trim(), sending: true };
    try { history.pushState({ ...(history.state || {}), claimCode: true }, ""); } catch {}
    window.scrollTo(0, 0); render();
    try {
      const res = await api("claim-start", { universityId: f.uni, professorId: f.pid, email: f.email.trim().slice(0, 120), title: f.title.trim().slice(0, 40), lang: S.LANG });
      S.busy = false; S.codeSentAt = Date.now(); codeMark();
      if (S.claimStep) { S.claimLocal = { id: res.claimId, email: res.email || f.email.trim() }; render(); }
    } catch (er) {
      S.busy = false; const back = S.claimStep; S.claimStep = false; S.claimLocal = null; S.claimErr = claimErrText(er);
      if (back && history.state && history.state.claimCode) { ignorePop++; history.back(); }
      render();
    }
  };
}
const claimErrText = e => { const c = e && e.code; return c === "code_wrong" ? t("eCodeWrong") : c === "code_expired" ? t("eCodeExpired") : c === "too_soon" ? t("cWaitSend", codeLeft() || 120) : (t("claimErr")[c] || errText(e)); };
/* 本人確認：メールで届いた6桁のコードを入力する */
function renderClaimCode(app, head, c) {
  app.innerHTML = `${head}<section class="facbox"><h2>${esc(t("cCodeTitle"))}</h2>
  <form id="ccf" class="codebox" novalidate>
    <div class="codelead"><p id="cc-lead"></p><p>${brComma(t("cCodeHow"))}</p><p>${brComma(t("spamNote"))}</p></div>
    <label class="lb small" for="cc-code"><b>${esc(t("cCodeL"))}</b></label>
    <div class="coderow"><input id="cc-code" class="box codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" spellcheck="false"><button class="btn solid" type="submit" id="cc-sub">${esc(t("cCodeBtn"))}</button></div>
    <p class="small coderow2"><button type="button" class="linkbtn" id="cc-resend"></button></p>
    <div class="msg" id="cc-msg" aria-live="polite"></div>
  </form></section>`;
  // メールアドレスは途中で折り返さないよう、1つのまとまりとして入れる
  const lead = $("#cc-lead"), em = document.createElement("b"); em.className = "nobr"; em.textContent = c.email;
  em.style.display = "block"; lead.append(document.createTextNode(t(c.sending ? "codeSendingTo" : "codeSentTo")), em);
  const inp = $("#cc-code"), msg = $("#cc-msg"), rs = $("#cc-resend"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  inp.oninput = () => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); };
  inp.focus({ preventScroll: true });
  // 再送は2分あけてから（短い間に何通も送られないように）
  const tick = () => {
    if (!rs.isConnected) return;
    const left = c.sending ? 120 : codeLeft();
    rs.disabled = left > 0; rs.textContent = left > 0 ? t("cResendIn", left) : t("cResend");
    if (left > 0 && !c.sending) setTimeout(tick, 1000);
  };
  tick();
  rs.onclick = async () => {
    if (!c.id || codeLeft() > 0) return tick();
    rs.disabled = true;
    try { await api("claim-start", { resend: true, claimId: c.id, lang: S.LANG }); codeMark(); S.codeSentAt = Date.now(); setMsg(t("cResent")); }
    catch (er) { setMsg(claimErrText(er), 1); }
    tick();
  };
  $("#ccf").onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    if (!c.id) return setMsg(t("cStillSending"));
    if (!/^\d{6}$/.test(inp.value)) return setMsg(t("eCode"), 1);
    S.busy = true; $("#cc-sub").disabled = true;
    try { await api("claim-verify", { claimId: c.id, code: inp.value }); }
    catch (er) { S.busy = false; $("#cc-sub").disabled = false; inp.select(); return setMsg(claimErrText(er), 1); }
    // 確認できたら、すぐに「審査中」の表示へ（読み込みは裏で）
    S.busy = false; S.claimStep = false; S.claimLocal = null; S.claimDoneLocal = true;
    if (history.state && history.state.claimCode) { ignorePop++; history.back(); }
    invalidate("myclaims"); toast(t("cCodeOk")); render();
  };
}

/* 管理者用：投稿や先生のページを非表示にする（いつでも「非表示中」から戻せる） */
function adminHide(table, id, label, unhide) {
  return `<button class="btn sm${unhide ? "" : " danger"}" data-ahide="${table}|${esc(id)}|${unhide ? 0 : 1}">${esc(label || (unhide ? t("unhide") : t("adminHide")))}</button>`;
}
/* 管理者の対応は、どこから操作しても「対応の記録」（admin_log）に残し、その投稿への通報は片付ける。
   管理画面の「対応待ち」は残っている通報、「対応済み」はこの記録だけを見る */
const KIND_OF = { reviews: "review", school_ratings: "school", exams: "exam", professors: "prof" };
async function snapOf(kind, id) {
  const pn = async pid => { if (!pid) return ""; const { data } = await sb.from("professors").select("name,name_en").eq("id", pid).maybeSingle(); return data ? pName({ name: data.name || "", en: data.name_en || "" }) : ""; };
  try {
    if (kind === "review") { const { data: r } = await sb.from("reviews").select("professor_id,course,body,user_id").eq("id", id).maybeSingle(); if (r) return { title: `${await pn(r.professor_id)}　${r.course}`, body: r.body || "", author: r.user_id, pid: r.professor_id }; }
    if (kind === "school") { const { data: r } = await sb.from("school_ratings").select("university_id,body,user_id").eq("id", id).maybeSingle(); if (r) return { title: uName(uniById(r.university_id)) || "", body: r.body || "", author: r.user_id }; }
    if (kind === "exam") { const { data: r } = await sb.from("exams").select("professor_id,course,memo,user_id").eq("id", id).maybeSingle(); if (r) return { title: `${await pn(r.professor_id)}　${r.course}`, body: r.memo || "", author: r.user_id, pid: r.professor_id }; }
    if (kind === "prof") { const { data: r } = await sb.from("professors").select("name,name_en,university_id,dept").eq("id", id).maybeSingle(); if (r) return { title: `${pName({ name: r.name || "", en: r.name_en || "" })}（${uName(uniById(r.university_id))} ${r.dept || ""}）`, body: "" }; }
  } catch {}
  return { title: "", body: "" };
}
async function logAdmin(kind, id, action, snap, extra) {
  if (!kind) return;
  const R = t("reasons");
  const { data: reps } = await sb.from("reports").select("reason,reasons,note").eq("kind", kind).eq("target_id", id);
  const list = reps || [];
  const reasons = [extra, ...list.map(r => (r.reasons || [r.reason]).map(k => R[k] || k).join("・") + (r.note ? `：${r.note}` : ""))].filter(Boolean).join(" / ").slice(0, 1000);
  await sb.from("admin_log").insert({ kind, target_id: id, action, title: String(snap.title || "").slice(0, 300), body: String(snap.body || "").slice(0, 2000), n_reports: list.length, reasons: reasons || null, author_id: snap.author || null, professor_id: snap.pid || (kind === "prof" ? id : null) });
}
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-ahide]"); if (!b || !S.ISADMIN) return;
  const [table, id, on] = b.dataset.ahide.split("|");
  if (on === "1" && !(await askConfirm({ title: t("cfHide"), body: t("cfHideBody"), ok: t("cfHideOk") }))) return;
  const kind = KIND_OF[table], snap = kind ? await snapOf(kind, id) : null;
  const shown = table === "professors" || table === "universities" ? "active" : "published";
  const { error } = await sb.from(table).update({ status: on === "1" ? "hidden" : shown }).eq("id", id);
  if (error) return toast(t("reportFail"));
  // 先生のページを非表示にしたときは、その先生への削除依頼の理由も記録に残す（対応済みにするかは管理者が決める）
  let extra = "";
  if (on === "1" && table === "professors") {
    const { data: rqs } = await sb.from("removal_requests").select("id,reason").eq("professor_id", id).eq("status", "open");
    if (rqs && rqs.length) extra = rqs.map(r => `${t("removalTitle")}：${String(r.reason || "").slice(0, 200)}`).join(" / ");
  }
  if (kind) await logAdmin(kind, id, on === "1" ? "hidden" : "restored", snap, extra);
  invalidate("admin", "revs", "school", "exams", "profs", "prof", "unis", "myrep", "myrev", "hrevs", "hexams", "hschool");
  toast(on === "1" ? t("hiddenDone") : t("unhiddenDone"));
  if (on === "1" && table === "professors" && route().v === "prof") go("home"); else render();
});

/* 管理者用：投稿を削除する（元に戻せない）。過去問・資料はファイルもまとめて消す */
const TBL = { review: "reviews", school: "school_ratings", exam: "exams" };
function adminDel(kind, id) { return `<button class="btn sm danger" data-adel="${kind}|${esc(id)}">${esc(t("adminDel"))}</button>`; }
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-adel]"); if (!b || !S.ISADMIN) return;
  const [kind, id] = b.dataset.adel.split("|");
  if (!(await askConfirm({ title: t("cfAdminDel"), body: t("cfAdminDelBody"), ok: t("cfDelOk") }))) return;
  const snap = await snapOf(kind, id);
  let ok = true;
  if (kind === "exam") { try { await api("delete-exam", { id }); } catch { ok = false; } }
  else ok = !(await sb.from(TBL[kind]).delete().eq("id", id)).error;
  if (!ok) return toast(t("delFail"));
  await logAdmin(kind, id, "deleted", snap);
  invalidate("admin", "revs", "school", "exams", "profs", "prof", "myrev", "mysr", "me", "myrep", "hrevs", "hexams", "hschool");
  toast(t("deleted")); render();
});

/* 自分が追加した先生・大学の削除（ほかの人のレビューなどがある場合は削除依頼で対応） */
async function deleteOwn(kind, id, uni) {
  if (!(await askDelete(kind === "prof" ? t("cfProfDel") : t("cfUniDel")))) return;
  const { data, error } = await sb.rpc(kind === "prof" ? "delete_own_professor" : "delete_own_university", kind === "prof" ? { pid: id } : { uid: id });
  if (error) { toast(error.code === "PGRST202" || /function/i.test(error.message || "") ? t("needMigration") : t("delFail")); return; }
  const msg = { ok: null, has_others: t("delHasOthers"), has_exams: t("delHasExams"), has_profs: t("delHasProfs"), not_owner: t("delNotOwner"), not_found: t("delFail") }[data];
  if (msg) { toast(msg); return; }
  invalidate("me", "profs", "prof", "unis", "revs");
  toast(t("deleted"));
  if (kind === "prof" && route().v === "prof") go(uni ? "u." + uni : "home"); else render();
}

/* ===================================================================
   マイページ・退会
   =================================================================== */
async function loadMe() {
  // Supabase は1回に最大1000件しか返さないので、1000件ずつ続けて読み、全件をそろえる
  const q = async (tb, cols) => {
    const all = [];
    for (let from = 0; from < 100000; from += 1000) {
      const r = await sb.from(tb).select(cols).eq(tb === "professors" || tb === "universities" ? "created_by" : "user_id", S.MYID).order("created_at", { ascending: false }).order("id").range(from, from + 999);
      if (r.error) return r;
      all.push(...r.data);
      if (r.data.length < 1000) return { data: all, error: null };
    }
    return { data: all, error: null };
  };
  // 追加した先生・大学は数万件になることがあるので、件数と最初の100件だけ読む（残りは「さらに読み込む」で）
  const [rv, sc, ex, pf, un, rp, rr] = await Promise.all([
    q("reviews", "id,professor_id,course,quality,status,created_at"), q("school_ratings", "id,university_id,status,created_at,rep,loc,car,fac,net,food,club,life,safe,happy"),
    q("exams", "id,professor_id,course,year,status,created_at"), mePage("professors", 0), mePage("universities", 0),
    q("reports", "id,kind,target_id,reason,reasons,note,status,created_at"), q("removal_requests", "id,name,target,scope,scopes,scope_note,status,created_at,professor_id"),
  ]);
  for (const x of [rv, sc, ex, pf, un, rp, rr]) if (x.error) throw x.error;
  // 通報した投稿の見出し（公開中のものだけ読める。非表示・削除済みは「見られない投稿」と出す）
  const repIds = k => [...new Set(rp.data.filter(r => r.kind === k).map(r => r.target_id))];
  const [rtR, rtE, rtS] = await Promise.all([
    repIds("review").length ? sb.from("reviews_public").select("id,professor_id,course").in("id", repIds("review")) : { data: [] },
    repIds("exam").length ? sb.from("exams_public").select("id,professor_id,course").in("id", repIds("exam")) : { data: [] },
    repIds("school").length ? sb.from("school_ratings_public").select("id,university_id").in("id", repIds("school")) : { data: [] },
  ]);
  // 通報・削除依頼の結果（非表示・削除・変更なし・確認中）。非表示や削除で見られなくなった投稿も、先生と授業名はここから出す
  const oc = {};
  { const { data } = await sb.rpc("my_request_outcomes"); (data || []).forEach(o => (oc[o.kind + "|" + o.id] = o)); }
  const repT = {};
  rp.data.forEach(r => { const o = oc["report|" + r.id]; if (o && (o.professor_id || o.university_id)) repT[r.kind + "|" + r.target_id] = o.university_id ? { uni: o.university_id } : { pid: o.professor_id, course: o.course }; });
  (rtR.data || []).forEach(r => (repT["review|" + r.id] = { pid: r.professor_id, course: r.course }));
  (rtE.data || []).forEach(r => (repT["exam|" + r.id] = { pid: r.professor_id, course: r.course }));
  (rtS.data || []).forEach(r => (repT["school|" + r.id] = { uni: r.university_id }));
  const pids = [...new Set([...rv.data, ...ex.data, ...Object.values(repT)].map(r => r.pid || r.professor_id).filter(Boolean))];
  const names = {};
  const chunks = []; for (let i = 0; i < pids.length; i += 200) chunks.push(pids.slice(i, i + 200));
  (await Promise.all(chunks.map(c => sb.from("professors").select("id,name,name_en").in("id", c)))).forEach(({ data }) => (data || []).forEach(p => (names[p.id] = { name: p.name || "", en: p.name_en || "" })));
  return { rv: rv.data, sc: sc.data, ex: ex.data, pf: pf.data, nPf: pf.count ?? pf.data.length, un: un.data, nUn: un.count ?? un.data.length, nRep: rp.data.length, reps: rp.data, repT, nRem: rr.data.length, rems: rr.data, names, oc };
}
const ME_PAGE = 100;
function mePage(tb, from) {
  const cols = tb === "professors" ? "id,name,name_en,university_id,created_at" : "id,name,name_en,created_at";
  return sb.from(tb).select(cols, from ? undefined : { count: "exact" }).eq("created_by", S.MYID).order("created_at", { ascending: false }).order("id").range(from, from + ME_PAGE - 1);
}
function renderMe(app) {
  if (S.AUTH !== "in") { app.innerHTML = `${crumb(["#home", t("top")], [null, t("me")])}<div class="notice"><b>${esc(t("needLoginRate"))}</b>${loginLink()}</div>`; autoAuth(); return; }
  const d = need("me", loadMe), claims = need("myclaims", L.myClaims), vps = myVerified(), favs = need("favs", L.favs);
  if (d === undefined || favs === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(d)) { app.innerHTML = LOADFAIL(); return; }
  const c = Array.isArray(claims) ? claims[0] : null;
  const ST = { pending: t("stPending"), approved: t("stApproved"), rejected: t("stRejected") };
  const none = `<p class="sub small">${esc(t("meNone"))}</p>`;
  const sec = (title, n, body) => `<section class="mesec"><h2>${esc(title)} <span class="sub">${n}</span></h2>${body}</section>`;
  // 一覧は最初の5件だけ見せ、残りは「もっと見る」で開く
  //   tb・total を渡した一覧は、読み込んだ分より多くあれば「さらに読み込む」を出す（開いた状態は覚えておく）
  const ML = 5, mlist = (items, tb, total) => {
    const open = tb && S.meOpen && S.meOpen[tb];
    const rest = total ? total - items.length : 0;
    return `<ul class="melist">${items.map((h, i) => (i < ML || open ? h : h.replace(/^<li/, '<li hidden data-more'))).join("")}</ul>${items.length > ML ? `<button class="btn sm memore" type="button"${tb ? ` data-tb="${tb}"` : ""}>${esc(open ? t("showLess") : t("showMore", items.length - ML))}</button>` : ""}${open && rest > 0 ? ` <button class="btn sm" type="button" data-memore="${tb}">${esc(t("loadMoreN", rest))}</button>` : ""}`;
  };
  // 追加した先生・大学：20件までは「もっと見る」で全部、20件を超えたら最新5件と名前の検索だけにする
  const addedRow = { professors: p => `<li><a href="#p.${esc(p.id)}">${esc(S.LANG === "en" ? p.name_en || p.name : p.name || p.name_en)}</a><span class="sub small">${esc(uniById(p.university_id) ? uName(uniById(p.university_id)) : "")}</span><button class="del" data-odel="prof|${esc(p.id)}">${esc(t("del"))}</button></li>`,
    universities: u => `<li><a href="#u.${esc(u.id)}">${esc(S.LANG === "en" ? u.name_en || u.name : u.name)}</a><button class="del" data-odel="uni|${esc(u.id)}">${esc(t("del"))}</button></li>` };
  // 追加した先生・大学：20件までは「もっと見る」で全部。20件を超えたときだけ、最新5件と名前の検索（管理画面の検索と同じ形）
  const addedList = (tb, items, total) => total <= 20 ? mlist(items.map(addedRow[tb]), tb, total)
    : `<div class="mesearch"><p class="small">${esc(t("meSearchL"))}</p><input id="ms-${tb}" class="line" type="search" data-msearch="${tb}" maxlength="60" autocomplete="off" aria-label="${esc(t("meSearchL"))}" placeholder="${esc(t("meSearchPh"))}" style="font-size:16px;border-bottom-width:1px"><p class="sub small" data-mnote="${tb}">${esc(t("meLatest5b"))}</p></div><ul class="melist" data-mlist="${tb}">${items.slice(0, ML).map(addedRow[tb]).join("")}</ul>`;
  const pn = id => { const x = d.names[id]; return x ? pName(x) : "—"; };
  const KN = { review: t("kindReview"), school: t("kindSchool"), exam: t("kindExam"), reply: t("replyFrom") };
  // 結果：確認中／非表示になりました／削除されました／確認しました（変更なし）／対応しました
  const ocMark = (key, done) => { const o = (d.oc || {})[key], v = o ? o.outcome : done ? "kept" : "open"; return `<span class="mark ${v === "open" ? "warn" : "ok"}">${esc(t("oc_" + v))}</span>`; };
  const R = t("reasons"), SCP = t("scopes") || {};
  const detail = (label, text) => `<span class="mereq-d"><b>${esc(label)}</b>${esc(text)}</span>`;
  const reqRows = [
    ...(d.reps || []).map(r => { const tg = d.repT[r.kind + "|" + r.target_id];
      const label = tg ? (tg.uni ? uName(uniById(tg.uni)) : `${pn(tg.pid)}　${tg.course}`) : t("repGone");
      const href = tg ? (tg.uni ? "#school." + tg.uni : "#p." + tg.pid) : "";
      const o = (d.oc || {})["report|" + r.id], gone = o && o.outcome === "deleted";
      const why = (r.reasons || [r.reason]).map(k => R[k] || k).join(S.LANG === "en" ? ", " : "、") + (r.note ? `（${str(r.note, 80)}）` : "");
      return { at: r.created_at, done: r.status === "done", html: `<li class="mereq"><div class="mereq-h">${href && !gone ? `<a href="${href}">${esc(label)}</a>` : `<span>${esc(label)}</span>`}${ocMark("report|" + r.id, r.status === "done")}</div><span class="sub small">${esc(t("report"))}・${esc(KN[r.kind] || "")}・${fmtDate(r.created_at)}</span>${detail(t("meReqWhy"), why)}</li>` }; }),
    ...d.rems.map(r => { const o = (d.oc || {})["removal|" + r.id], gone = o && o.outcome === "deleted";
      const what = (r.scopes || [r.scope]).map(k => SCP[k] || "").filter(Boolean).join(S.LANG === "en" ? ", " : "、") + (r.scope_note ? `（${str(r.scope_note, 80)}）` : "");
      return { at: r.created_at, done: r.status === "done", html: `<li class="mereq"><div class="mereq-h">${r.professor_id && !gone ? `<a href="#p.${esc(r.professor_id)}">${esc(str(r.target, 60))}</a>` : `<span>${esc(str(r.target, 60))}</span>`}${ocMark("removal|" + r.id, r.status === "done")}</div><span class="sub small">${esc(t("removalTitle"))}・${fmtDate(r.created_at)}</span>${detail(t("meReqWhat"), what)}</li>` }; }),
  ].sort((a, b) => (a.done - b.done) || (a.at < b.at ? 1 : -1)).map(x => x.html);
  const hiddenMark = r => (r.status === "hidden" ? `・<span class="sub">${esc(t("adminHidden"))}</span>` : "");
  const me = S.ME || {}, google = me.provider === "google";
  const favList = Array.isArray(favs) ? favs : [];
  const prov = google ? t("meLoginGoogle") : t("meLoginEmail");
  const dt = v => { const x = new Date(v); return v && !isNaN(x) ? `${fmtDate(v)} ${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}` : "—"; };
  const stat = (n, l) => `<div class="mestat"><b>${n.toLocaleString()}</b><span>${esc(l)}</span></div>`;
  app.innerHTML = `${crumb(["#home", t("top")], [null, t("me")])}
  <section class="title"><h1>${esc(t("me"))}</h1></section>
  <section class="mesec"><h2>${esc(t("meProfile"))}</h2>
  <dl class="dl medl">
    <dt>${esc(t("meName"))}</dt><dd><div class="meedit" id="me-namebox"><span id="me-name"></span><button type="button" class="linkbtn" id="me-name-edit">${esc(t("meNameEdit"))}</button></div></dd>
    <dt>${esc(t("meEmail"))}</dt><dd><div class="meedit"><span id="me-email"></span>${google ? "" : `<button type="button" class="linkbtn" id="me-email-edit">${esc(t("meEmailChange"))}</button>`}</div>${me.newEmail ? `<p class="small sub" id="me-newemail"></p>` : ""}</dd>
    <dt>${esc(t("meLoginBy"))}</dt><dd>${esc(prov)}</dd>
    <dt>${esc(t("pwL"))}</dt><dd><div class="meedit">${google && !me.hasPw ? `<span class="sub">${esc(t("mePwNone"))}</span><button type="button" class="linkbtn" id="me-pw-set">${esc(t("mePwSet"))}</button>` : `<span>••••••••••</span><button type="button" class="linkbtn" id="me-pw-edit">${esc(t("mePwChange"))}</button>`}</div></dd>
    <dt>${esc(t("meSince"))}</dt><dd>${esc(me.created ? fmtDate(me.created) : "—")}</dd>
    <dt>${esc(t("meLast"))}</dt><dd>${esc(dt(me.last))}</dd>
    ${c && !(c.status === "pending" && !c.email_verified_at) ? `<dt>${esc(t("meClaim"))}</dt><dd>${esc(ST[c.status] || "")}</dd>` : ""}
  </dl></section>
  <section class="mesec"><h2>${esc(t("meStats"))}</h2><div class="mestats">${stat(d.rv.length, t("meReviews"))}${stat(d.sc.length, t("meSchools"))}${stat(d.ex.length, t("meExams"))}${stat(d.nPf, t("meAddedProfs"))}${stat(d.nUn, t("meAddedUnis"))}</div></section>
  ${sec(t("meFavs"), favList.length, favList.length ? mlist(favList.map(f => { const pr = f.professors; const u = pr && uniById(pr.university_id); return `<li><a href="#p.${esc(f.professor_id)}">${esc(pr ? pName({ name: pr.name, en: pr.name_en }) : "—")}</a><span class="sub small">${esc([pr && pr.dept ? dName(pr.dept, pr.university_id) : "", u ? uName(u) : ""].filter(Boolean).join("・"))}</span><button class="del" data-unfav="${esc(f.professor_id)}">${esc(t("unfav"))}</button></li>`; })) : `<p class="sub small">${esc(t("meFavsNone"))}</p>`)}
  ${sec(t("meReviews"), d.rv.length, d.rv.length ? mlist(d.rv.map(r => `<li><a href="#p.${esc(r.professor_id)}">${esc(pn(r.professor_id))}</a><span class="sub small">${esc(r.course)}・${Number(r.quality).toFixed(1)}・${fmtDate(r.created_at)}${hiddenMark(r)}</span><button class="del" data-mdel="review|${esc(r.id)}">${esc(t("del"))}</button></li>`)) : none)}
  ${sec(t("meSchools"), d.sc.length, d.sc.length ? mlist(d.sc.map(r => { const u = uniById(r.university_id); const avg = SCATS.reduce((a, [k]) => a + r[k], 0) / SCATS.length; return `<li><a href="#school.${esc(r.university_id)}">${esc(u ? uName(u) : "—")}</a><span class="sub small">${avg.toFixed(1)}・${fmtDate(r.created_at)}${hiddenMark(r)}</span><button class="del" data-mdel="school|${esc(r.id)}">${esc(t("del"))}</button></li>`; })) : none)}
  ${sec(t("meExams"), d.ex.length, d.ex.length ? mlist(d.ex.map(x => `<li><a href="#p.${esc(x.professor_id)}">${esc(pn(x.professor_id))}</a><span class="sub small">${esc(x.course)}・${x.year}${hiddenMark(x)}</span><button class="del" data-mdel="exam|${esc(x.id)}">${esc(t("del"))}</button></li>`)) : none)}
  ${sec(t("meAddedUnis"), d.nUn, d.un.length ? addedList("universities", d.un, d.nUn) : none)}
  ${sec(t("meAddedProfs"), d.nPf, d.pf.length ? addedList("professors", d.pf, d.nPf) : none)}
  ${sec(t("meRequests"), d.nRep + d.nRem, `<p class="small">${esc(t("meReported", d.nRep))}　${esc(t("meRemovals", d.nRem))}</p>${d.nRep + d.nRem ? mlist(reqRows) : ""}`)}
  <section class="mesec"><h2>${esc(t("signOut"))}</h2><div class="mebtn"><button class="btn" id="me-out">${esc(t("signOut"))}</button><button class="btn" id="me-out-others">${esc(t("signOutOthers"))}</button></div><p class="sub small">${esc(t("signOutOthersNote"))}</p></section>
  <section class="mesec danger"><h2>${esc(t("leaveTitle"))}</h2><div class="mebtn"><button class="btn" id="me-leave">${esc(t("leave"))}</button></div></section>`;
  $("#me-name").textContent = (S.ME && S.ME.name) || t("signedIn");
  app.querySelectorAll(".memore").forEach(b => (b.onclick = () => {
    const ul = b.previousElementSibling, rest = [...ul.querySelectorAll("[data-more]")];
    const open = rest.some(li => li.hidden);
    rest.forEach(li => (li.hidden = !open));
    b.textContent = open ? t("showLess") : t("showMore", rest.length);
    if (b.dataset.tb) { S.meOpen = { ...(S.meOpen || {}), [b.dataset.tb]: open }; render(); }
  }));
  app.querySelectorAll("[data-memore]").forEach(b => (b.onclick = async () => {
    const tb = b.dataset.memore, key = tb === "professors" ? "pf" : "un";
    b.disabled = true; b.textContent = t("loading");
    const { data, error } = await mePage(tb, d[key].length);
    if (error) { b.disabled = false; return toast(t("loadFail")); }
    d[key].push(...data); render();
  }));
  app.querySelectorAll("[data-mdel]").forEach(b => (b.onclick = async () => {
    const [kind, id] = b.dataset.mdel.split("|");
    if (!(await askDelete(kind === "review" ? t("cfReview") : kind === "school" ? t("cfSchool") : t("cfExam")))) return;
    let ok = true;
    if (kind === "review") ok = !(await sb.from("reviews").delete().eq("id", id)).error;
    else if (kind === "school") ok = !(await sb.from("school_ratings").delete().eq("id", id)).error;
    else try { await api("delete-exam", { id }); } catch { ok = false; }
    if (!ok) return toast(t("delFail"));
    invalidate("me", "myrev", "mysr", "revs", "profs", "school", "exams"); toast(t("deleted")); render();
  }));
  const bindOdel = root => root.querySelectorAll("[data-odel]").forEach(b => (b.onclick = () => { const [k, id] = b.dataset.odel.split("|"); deleteOwn(k, id); }));
  bindOdel(app);
  app.querySelectorAll("[data-msearch]").forEach(inp => {
    const tb = inp.dataset.msearch, ul = app.querySelector(`[data-mlist="${tb}"]`), note = app.querySelector(`[data-mnote="${tb}"]`);
    const key = tb === "professors" ? "pf" : "un"; let seq = 0;
    inp.oninput = () => {
      clearTimeout(inp.t); const my = ++seq;
      inp.t = setTimeout(async () => {
        const v = inp.value.normalize("NFKC").trim().replace(/[%_,()*\\]/g, "");
        if (!v) { ul.innerHTML = d[key].slice(0, ML).map(addedRow[tb]).join(""); note.textContent = t("meLatest5b"); bindOdel(ul); return; }
        const pat = "%" + v.replace(/\s+/g, "%") + "%";
        const ors = [`name.ilike.${pat}`, `name_en.ilike.${pat}`].concat(tb === "professors" ? [`kana.ilike.${pat}`] : []).join(",");
        const cols = tb === "professors" ? "id,name,name_en,university_id,created_at" : "id,name,name_en,created_at";
        const { data, error } = await sb.from(tb).select(cols).eq("created_by", S.MYID).or(ors).order("created_at", { ascending: false }).limit(20);
        if (my !== seq) return;
        if (error) { note.textContent = t("loadFail"); return; }
        ul.innerHTML = data.map(addedRow[tb]).join(""); bindOdel(ul);
        note.textContent = data.length ? t("meFound", data.length) : t("noResults");
      }, 300);
    };
  });
  $("#me-out").onclick = () => doLogout();
  $("#me-leave").onclick = openLeave;
  $("#me-email").textContent = me.email || "—";
  const ne = $("#me-newemail");
  if (ne) { ne.textContent = t("meEmailPending", me.newEmail) + " "; const cb = document.createElement("button"); cb.type = "button"; cb.className = "linkbtn"; cb.textContent = t("emEnterCode"); cb.onclick = () => openEmailCode(me.newEmail); ne.appendChild(cb); }
  const ee = $("#me-email-edit"); if (ee) ee.onclick = openEmailChange;
  const pe = $("#me-pw-edit"); if (pe) pe.onclick = openPwChange;
  const ps = $("#me-pw-set"); if (ps) ps.onclick = openPwSet;
  $("#me-out-others").onclick = async () => {
    if (!(await askConfirm({ title: t("signOutOthers"), body: t("signOutOthersNote"), ok: t("signOutOthersOk"), danger: false }))) return;
    const { error } = await sb.auth.signOut({ scope: "others" });
    toast(error ? t("signOutOthersFail") : t("signOutOthersDone"));
  };
  app.querySelectorAll("[data-unfav]").forEach(b => (b.onclick = () => toggleFav(b.dataset.unfav, false)));
  $("#me-name-edit").onclick = () => editName();

}
/* マイページ：表示名の変更（Google の名前とは別に保存するので、次に Google でログインしても上書きされない） */
function editName() {
  const box = $("#me-namebox"); if (!box) return;
  box.innerHTML = `<form class="meform" id="me-nameform" novalidate><input id="me-namein" class="box" maxlength="30" autocomplete="nickname"><button class="btn sm solid" type="submit">${esc(t("meNameSave"))}</button><button class="btn sm" type="button" id="me-namecancel">${esc(t("cancel"))}</button></form><div class="msg ng small" id="me-namemsg"></div>`;
  const inp = $("#me-namein"); inp.value = (S.ME && S.ME.name) || ""; inp.focus(); inp.select();
  $("#me-namecancel").onclick = () => render();
  $("#me-nameform").onsubmit = async e => {
    e.preventDefault();
    const v = inp.value.replace(/\s+/g, " ").trim();
    if (!v || [...v].length > 30) { $("#me-namemsg").textContent = t("eMeName"); return; }
    const { data, error } = await sb.auth.updateUser({ data: { display_name: v } });
    if (error) { $("#me-namemsg").textContent = t("postFail"); return; }
    if (data && data.user) setMe(data.user);
    renderAuth(); toast(t("meNameSaved")); render();
  };
}
/* マイページ：メールアドレスの変更（新しいアドレスに確認のメールを送る） */
/* マイページ：パスワードの変更（メールアドレスで登録した人だけ）。今のパスワードで本人か確かめてから変える */
/* 気になる先生の保存（マイページの「保存した先生」に出る） */
function favBtn(pid) {
  const favs = need("favs", L.favs); if (!Array.isArray(favs)) return "";
  const on = favs.some(f => f.professor_id === pid);
  return `<button type="button" class="btn favbtn" data-fav="${esc(pid)}" aria-pressed="${on}">${esc(on ? t("favOn") : t("favOff"))}</button>`;
}
async function toggleFav(pid, on) {
  if (S.busy || !S.MYID) return; S.busy = true;
  try {
    const { error } = on ? await sb.from("favorites").insert({ user_id: S.MYID, professor_id: pid }) : await sb.from("favorites").delete().eq("user_id", S.MYID).eq("professor_id", pid);
    if (error && !(on && error.code === "23505")) return toast(t("saveFail"));
    invalidate("favs"); toast(on ? t("favAdded") : t("favRemoved")); render();
  } finally { S.busy = false; }
}
document.addEventListener("click", e => { const b = e.target.closest("[data-fav]"); if (b) toggleFav(b.dataset.fav, b.getAttribute("aria-pressed") !== "true"); });
/* Google で登録した人が、メールアドレスとパスワードでもログインできるように、パスワードを設定する */
function openPwSet() {
  const v = modal(`<form class="mbox auth-card" novalidate><h2>${esc(t("mePwSet"))}</h2><p class="small sub">${esc(t("mePwSetLead"))}</p>
    ${pwField("pw-new", "new-password", t("pwNewL"))}${pwRuleList()}${pwField("pw-new2", "new-password", t("pw2L"))}
    <button class="btn solid wide" type="submit">${esc(t("newPwSave"))}</button><div class="msg" id="ps-msg" aria-live="polite"></div></form>`);
  const form = v.querySelector("form"), msg = v.querySelector("#ps-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const email = (S.ME && S.ME.email) || "";
  bindPwUi(v, () => email);
  v.querySelector("#pw-new").focus();
  form.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const pw = v.querySelector("#pw-new").value, pw2 = v.querySelector("#pw-new2").value;
    S.busy = true;
    try {
      busyOn(form, t("pwChecking"));
      const okPw = await checkNewPw(pw, pw2, email, setMsg);
      if (!okPw) { busyOff(form); return; }
      busyOn(form, t("saving2"));
      const { data, error } = await sb.auth.updateUser({ password: pw, data: { has_pw: true } });
      busyOff(form);
      if (error) return setMsg(authErr(error, 0, "pw"), 1);
      if (data && data.user) setMe(data.user);
      v.close(); toast(t("mePwSetDone")); invalidate("me"); render();
    } finally { S.busy = false; }
  };
}
function openPwChange() {
  const v = modal(`<form class="mbox auth-card" novalidate><h2>${esc(t("mePwChange"))}</h2>
    ${pwField("pw-cur", "current-password", t("pwCurL"))}
    ${pwField("pw-new", "new-password", t("pwNewL"))}${pwRuleList()}${pwField("pw-new2", "new-password", t("pw2L"))}
    <button class="btn solid wide" type="submit">${esc(t("newPwSave"))}</button><div class="msg" id="cp-msg" aria-live="polite"></div></form>`);
  const form = v.querySelector("form"), msg = v.querySelector("#cp-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const email = (S.ME && S.ME.email) || "";
  bindPwUi(v, () => email);
  v.querySelector("#pw-cur").focus();
  form.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const cur = v.querySelector("#pw-cur").value, pw = v.querySelector("#pw-new").value, pw2 = v.querySelector("#pw-new2").value;
    if (!cur) return setMsg(t("ePwEmpty"), 1);
    if (cur === pw) return setMsg(t("ePwSame"), 1);
    S.busy = true;
    try {
      busyOn(form, t("verifying"));
      const chk = await sb.auth.signInWithPassword({ email, password: cur });
      if (chk.error) { busyOff(form); return setMsg(t("eCurPw"), 1); }
      busyOn(form, t("pwChecking"));
      const okPw = await checkNewPw(pw, pw2, email, setMsg);
      if (!okPw) { busyOff(form); return; }
      busyOn(form, t("saving2"));
      const { error } = await sb.auth.updateUser({ password: pw });
      busyOff(form);
      if (error) return setMsg(authErr(error, 0, "pw"), 1);
      v.close(); toast(t("newPwDone"));
    } finally { S.busy = false; }
  };
}
function openEmailChange() {
  // 一般的なサイトと同じく、メールアドレスを変えるときは、今のパスワードで本人であることを確かめる
  const v = modal(`<form class="mbox auth-card" novalidate><h2>${esc(t("emChangeTitle"))}</h2>
    <label class="lb small" for="em-new"><b>${esc(t("emNewL"))}</b></label><input id="em-new" type="email" class="box" autocomplete="email" maxlength="120" spellcheck="false" autocapitalize="off">
    ${pwField("pw-cur", "current-password", t("pwCurL"))}
    <button class="btn solid wide" type="submit" id="em-send">${esc(t("emSend"))}</button><div class="msg" id="em-msg" aria-live="polite"></div></form>`);
  const f = v.querySelector("form"), msg = v.querySelector("#em-msg"), setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const myEmail = (S.ME && S.ME.email) || "";
  bindPwUi(v, () => myEmail);
  v.querySelector("#em-new").focus();
  f.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const em = v.querySelector("#em-new").value.trim(), cur = v.querySelector("#pw-cur").value;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return setMsg(t("eEmail"), 1);
    if (em.toLowerCase() === myEmail.toLowerCase()) return setMsg(t("emSame"), 1);
    if (!cur) return setMsg(t("ePwEmpty"), 1);
    const btn = v.querySelector("#em-send"); btn.disabled = true; S.busy = true;
    let error;
    try {
      busyOn(f, t("verifying"));
      const chk = await sb.auth.signInWithPassword({ email: myEmail, password: cur });
      if (chk.error) { busyOff(f); return setMsg(t("eCurPw"), 1); }
      busyOn(f, t("sending"));
      ({ error } = await sb.auth.updateUser({ email: em }, { emailRedirectTo: location.origin + location.pathname }));
      busyOff(f);
    } finally { S.busy = false; if (btn.isConnected) btn.disabled = false; }
    if (error) return setMsg(authErr(error), 1);
    codeMark(); emailCodeStep(v, f, em, myEmail);
  };
}
/* メールアドレスの変更：新しいメールアドレスに届いた6桁の確認コードを入力する（新規登録・パスワードの再設定と同じ形）
   Supabase の「Secure email change」がオンのときは、今のメールアドレスにもコードが届くので、2つ目のコードも入力してもらう */
function emailCodeStep(v, f, newEmail, oldEmail) {
  let sentAt = Date.now(), second = false;
  f.classList.add("auth-card");
  f.innerHTML = `<h2>${esc(t("emChangeTitle"))}</h2>
    <div class="codelead"><p class="ec-lead"></p><p><b class="nobr" style="display:block"></b></p><p>${brComma(t("spamNote"))}</p></div>
    <label class="lb small" for="ec-code"><b>${esc(t("cCodeL"))}</b></label>
    <div class="coderow"><input id="ec-code" class="box codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" spellcheck="false"><button class="btn solid" type="submit" id="ec-ok">${esc(t("cCodeBtn"))}</button></div>
    <p class="small coderow2"><button type="button" class="linkbtn" id="ec-resend"></button></p>
    <div class="msg" id="ec-msg" aria-live="polite"></div>`;
  const lead = f.querySelector(".ec-lead"), to = f.querySelector(".codelead b"), inp = f.querySelector("#ec-code"), msg = f.querySelector("#ec-msg"), rs = f.querySelector("#ec-resend");
  const setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const paint = () => { lead.innerHTML = brComma(second ? t("emCode2") : t("codeSentTo")); to.textContent = second ? oldEmail : newEmail; };
  paint();
  const tick = () => { if (!rs.isConnected) return; const left = codeLeft(); rs.disabled = left > 0; rs.textContent = left > 0 ? t("cResendIn", left) : t("cResend"); if (left > 0) setTimeout(tick, 1000); };
  tick();
  rs.onclick = async () => {
    if (codeLeft() > 0) return tick();
    rs.disabled = true; busyOn(f, t("sending"));
    const r = await sb.auth.resend({ type: "email_change", email: newEmail });
    busyOff(f);
    if (r.error) setMsg(authErr(r.error), 1); else { codeMark(); sentAt = Date.now(); setMsg(t("cResent")); }
    tick();
  };
  inp.oninput = () => { inp.value = inp.value.replace(/\D/g, "").slice(0, 6); };
  inp.focus({ preventScroll: true });
  f.onsubmit = async e => {
    e.preventDefault(); if (S.busy) return;
    const code = inp.value;
    if (!/^\d{6}$/.test(code)) return setMsg(t("eCode"), 1);
    S.busy = true; busyOn(f, t("verifying"));
    try {
      // どちらのメールアドレスに届いたコードでも確かめられるように、新しい方→今の方の順に試す
      let r = await sb.auth.verifyOtp({ email: newEmail, token: code, type: "email_change" });
      if (r.error && oldEmail) { const r2 = await sb.auth.verifyOtp({ email: oldEmail, token: code, type: "email_change" }); if (!r2.error) r = r2; }
      if (r.error) { busyOff(f); inp.select(); return setMsg(codeErr(r.error, sentAt), 1); }
      const { data } = await sb.auth.getUser();
      busyOff(f);
      const nowEmail = String((data && data.user && data.user.email) || "").toLowerCase();
      if (nowEmail === newEmail.toLowerCase()) {
        invalidate("me"); v.close(); toast(t("emChanged"));
        if (data && data.user && S.ME) { setMe(data.user); renderAuth(); }
        if (route().v === "me") render();
        return;
      }
      // もう一方のメールアドレスのコードがまだ（Secure email change がオンのとき）
      second = true; inp.value = ""; paint(); setMsg(t("emCode2Note")); inp.focus();
    } finally { S.busy = false; busyOff(f); }
  };
}
/* マイページの「確認コードを入力する」：変更の途中から続ける */
function openEmailCode(newEmail) {
  const v = modal(`<form class="mbox auth-card" novalidate></form>`);
  emailCodeStep(v, v.querySelector("form"), newEmail, (S.ME && S.ME.email) || "");
}
function openLeave() {
  // 退会の前に、本人であることを確かめる（一般的なサイトと同じ）。
  // パスワードがある人は今のパスワード、Google だけで登録した人はメールに届く確認コード。
  // サーバーでも「直前（10分以内）に本人確認したログイン」でなければ退会させない
  const me = S.ME || {}, email = me.email || "", usePw = !!me.hasPw;
  const v = modal(`<form class="mbox auth-card" novalidate><h2>${esc(t("leaveTitle"))}</h2><p>${esc(t("leaveLead2"))}</p>
    ${usePw ? pwField("lv-pw", "current-password", t("leavePwL"))
      : `<label class="lb small" for="lv-code"><b>${esc(t("leaveCodeL"))}</b></label>
    <div class="coderow"><input id="lv-code" class="box codein" inputmode="numeric" autocomplete="one-time-code" maxlength="6" spellcheck="false"><button type="button" class="btn" id="lv-send">${esc(t("leaveSendCode"))}</button></div>
    <p class="small sub" id="lv-sent" hidden></p>`}
    <label class="lb small" for="lv-word"><b>${esc(t("leaveTypeL", t("leaveWord")))}</b></label><input id="lv-word" type="text" class="box" autocomplete="off" maxlength="20" spellcheck="false">
    <div class="row"><button class="btn danger" type="submit" id="lv-go" disabled>${esc(t("leaveConfirm"))}</button></div><div class="msg" id="lv-msg" aria-live="polite"></div></form>`);
  const form = v.querySelector("form"), word = v.querySelector("#lv-word"), go2 = v.querySelector("#lv-go"), msg = v.querySelector("#lv-msg");
  const setMsg = (m, ng) => { msg.textContent = m; msg.classList.toggle("ng", !!ng); };
  const okWord = () => word.value.normalize("NFKC").trim() === t("leaveWord");
  const proof = () => (usePw ? v.querySelector("#lv-pw").value : v.querySelector("#lv-code").value);
  const sync = () => (go2.disabled = !okWord() || !proof());
  word.oninput = sync;
  if (usePw) { bindPwUi(v, () => email); v.querySelector("#lv-pw").addEventListener("input", sync); v.querySelector("#lv-pw").focus(); }
  else {
    const code = v.querySelector("#lv-code"), send = v.querySelector("#lv-send"), sent = v.querySelector("#lv-sent");
    code.oninput = () => { code.value = code.value.replace(/\D/g, "").slice(0, 6); sync(); };
    const tick = () => { if (!send.isConnected) return; const left = codeLeft(); send.disabled = left > 0; send.textContent = left > 0 ? t("cResendIn", left) : t("leaveSendCode"); if (left > 0) setTimeout(tick, 1000); };
    tick();
    send.onclick = async () => {
      if (codeLeft() > 0 || S.busy) return;
      S.busy = true; busyOn(form, t("sending"));
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
      busyOff(form); S.busy = false;
      if (error) return setMsg(authErr(error), 1);
      codeMark(); tick(); sent.hidden = false; sent.textContent = t("leaveCodeSent", email); setMsg(""); code.focus();
    };
    send.focus();
  }
  form.onsubmit = async e => {
    e.preventDefault(); if (!okWord() || !proof() || S.busy) return;
    S.busy = true; v.dataset.req = "1";
    try {
      // 1) 本人確認（新しいログインになり、サーバーはその時刻で「直前に確認した」かを確かめる）
      busyOn(form, t("verifying"));
      const r = usePw ? await sb.auth.signInWithPassword({ email, password: proof() })
        : await sb.auth.verifyOtp({ email, token: proof(), type: "email" });
      if (r.error) { busyOff(form); v.dataset.req = ""; return setMsg(usePw ? t("eCurPw") : codeErr(r.error, Date.now()), 1); }
      if (r.data && r.data.session) S.SESSION = r.data.session;
      // 2) 退会（投稿もすべて削除）
      busyOn(form, t("leaving"));
      await api("delete-account", { deletePosts: true });
      try { localStorage.removeItem("kohyo.uni"); } catch {}
      // 先に完了の画面へ移ってから、ログアウトする（ログインのポップアップを出さない）
      S.byeDone = true; v.dataset.req = ""; v.close(); go("bye");
      await sb.auth.signOut({ scope: "local" }).catch(() => {});
    } catch (err) { busyOff(form); v.dataset.req = ""; setMsg(err && err.code === "reauth_required" ? t("eReauth") : t("postFail"), 1); }
    finally { S.busy = false; }
  };
}
function renderBye(app) {
  if (!S.byeDone) { go("home"); return; }
  app.innerHTML = `<section class="title"><h1>${esc(t("leaveTitle"))}</h1></section><div class="notice"><b>${esc(t("leaveDone"))}</b></div><div class="row"><a class="btn" href="#home">${esc(t("backTop"))}</a></div>`;
}

/* ===================================================================
   管理（管理者だけ）
   =================================================================== */
async function loadAdmin() {
  const [rep, rem, cl, lg, hp, hr, hs, he] = await Promise.all([
    sb.from("reports").select("*").order("created_at", { ascending: false }).limit(1000),
    sb.from("removal_requests").select("*").order("created_at", { ascending: false }).limit(500),
    // 本人確認は、確認コードの入力まで終わった申請だけ（途中の申請は管理画面に出さない）
    sb.from("faculty_claims").select("*").not("email_verified_at", "is", null).order("created_at", { ascending: false }).limit(300),
    sb.from("admin_log").select("*").order("created_at", { ascending: false }).limit(1000),
    sb.from("professors").select("id,name,name_en,university_id,dept").eq("status", "hidden").order("name").limit(500),
    sb.from("reviews").select("id,professor_id,course,body").eq("status", "hidden").limit(300),
    sb.from("school_ratings").select("id,university_id,body").eq("status", "hidden").limit(300),
    sb.from("exams").select("id,professor_id,course,memo").eq("status", "hidden").limit(300),
  ]);
  for (const x of [rep, rem, cl, lg, hp, hr, hs, he]) if (x.error) throw x.error;
  const rpids = [...new Set(rem.data.map(r => r.professor_id).filter(Boolean))], pst = {};
  if (rpids.length) ((await sb.from("professors").select("id,status").in("id", rpids)).data || []).forEach(p => (pst[p.id] = p.status));
  const ids = k => [...new Set(rep.data.filter(r => r.kind === k).map(r => r.target_id))];
  const get = async (tb, cols, list) => (list.length ? (await sb.from(tb).select(cols).in("id", list)).data || [] : []);
  const [tr, ts, te] = await Promise.all([
    get("reviews", "id,professor_id,course,body,status,user_id,created_at", ids("review")), get("school_ratings", "id,university_id,body,status,user_id,created_at", ids("school")),
    get("exams", "id,professor_id,course,memo,status,user_id,created_at", ids("exam")),
  ]);
  // 通報された投稿を書いた人（名前とメールアドレス。管理者だけが見られる）
  // 本人確認を申し込んだアカウントも（どのログインアカウントが「本人」になるのかを、確認に使った大学のメールアドレスと分けて見せる）
  const uids = [...new Set([...tr, ...ts, ...te].map(r => r.user_id).concat(lg.data.map(l => l.author_id), cl.data.map(c => c.user_id)).filter(Boolean))], users = {};
  if (uids.length) { const { data: us } = await sb.rpc("admin_user_info", { ids: uids }); (us || []).forEach(u => (users[u.id] = u)); }
  const pids = [...new Set([...tr, ...te, ...cl.data, ...rem.data, ...hr.data, ...he.data].map(r => r.professor_id).filter(Boolean))];
  const names = {};
  if (pids.length) ((await sb.from("professors").select("id,name,name_en").in("id", pids)).data || []).forEach(p => (names[p.id] = { name: p.name || "", en: p.name_en || "" }));
  // 通報された投稿の編集前の内容（管理者だけが見られる）
  const eids = [...new Set(rep.data.filter(r => r.kind === "review" || r.kind === "exam").map(r => r.target_id))], edits = {};
  if (eids.length) ((await sb.from("post_edits").select("target_id,before,created_at").in("target_id", eids).order("created_at", { ascending: false })).data || []).forEach(e => (edits[e.target_id] || (edits[e.target_id] = [])).push(e));
  const nm = pid => (names[pid] ? pName(names[pid]) : "");
  const targets = {};
  tr.forEach(r => (targets["review|" + r.id] = { text: r.body, title: `${nm(r.professor_id)}　${r.course}`, href: "#p." + r.professor_id, hidden: r.status === "hidden", table: "reviews", author: r.user_id, at: r.created_at }));
  ts.forEach(r => (targets["school|" + r.id] = { text: r.body || "", title: uName(uniById(r.university_id)), href: "#school." + r.university_id, hidden: r.status === "hidden", table: "school_ratings", author: r.user_id, at: r.created_at }));
  te.forEach(r => (targets["exam|" + r.id] = { text: r.memo || "", title: `${nm(r.professor_id)}　${r.course}`, href: "#p." + r.professor_id, hidden: r.status === "hidden", table: "exams", author: r.user_id, at: r.created_at }));
  const hidden = [
    ...hp.data.map(p => ({ id: p.id, kind: "prof", table: "professors", title: `${pName({ name: p.name || "", en: p.name_en || "" })}（${uName(uniById(p.university_id))} ${p.dept || ""}）`, text: "", href: "#p." + p.id })),
    ...hr.data.map(r => ({ id: r.id, kind: "review", table: "reviews", title: `${nm(r.professor_id)}　${r.course}`, text: r.body || "", href: "#p." + r.professor_id })),
    ...hs.data.map(r => ({ id: r.id, kind: "school", table: "school_ratings", title: uName(uniById(r.university_id)), text: r.body || "", href: "#school." + r.university_id })),
    ...he.data.map(r => ({ id: r.id, kind: "exam", table: "exams", title: `${nm(r.professor_id)}　${r.course}`, text: r.memo || "", href: "#p." + r.professor_id })),
  ];
  return { reports: rep.data, removals: rem.data, claims: cl.data, targets, log: lg.data, hidden, pst, names, edits, users };
}
/* 管理画面の部品：どの欄も同じ形のカードで表示する */
const fmtDT = s => { if (!s) return ""; const d = new Date(s); return isNaN(d) ? "" : `${fmtDate(s)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
const PERIOD = { all: 0, d1: 1, d7: 7, d30: 30 };
function admFilter(key, list, getTime, getKind) {
  const f = (S.admF || (S.admF = {}))[key] || (S.admF[key] = { kind: "all", period: "all", sort: "new" });
  const since = PERIOD[f.period] ? Date.now() - PERIOD[f.period] * 864e5 : 0;
  let out = list.filter(x => (f.kind === "all" || !getKind || getKind(x) === f.kind) && (!since || new Date(getTime(x)).getTime() >= since));
  out = out.sort((a, b) => f.sort === "count" && a.n != null ? b.n - a.n || new Date(getTime(b)) - new Date(getTime(a)) : (new Date(getTime(b)) - new Date(getTime(a))) * (f.sort === "old" ? -1 : 1));
  return out;
}
function admTools(key, kinds, withCount) {
  const f = S.admF[key];
  const sel = (name, opts) => `<label class="admsel"><span>${esc(t("admF_" + name))}</span><select data-admf="${key}|${name}">${opts.map(([v, l]) => `<option value="${v}" ${f[name] === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  return `<div class="admtools">${kinds ? sel("kind", [["all", t("admAll")], ...kinds]) : ""}${sel("period", [["all", t("admAll")], ["d1", t("admD1")], ["d7", t("admD7")], ["d30", t("admD30")]])}${sel("sort", [["new", t("admNew")], ["old", t("admOld")], ...(withCount ? [["count", t("admMany")]] : [])])}</div>`;
}
const admCard = ({ st, stCls, kind, title, href, meta, body, rows, warn, acts }) => `<article class="adc">
  <div class="adc-h">${st ? `<span class="mk2 ${stCls || ""}">${esc(st)}</span>` : ""}${kind ? `<span class="adc-k">${esc(kind)}</span>` : ""}${href ? `<a href="${href}">${esc(title || "—")}</a>` : `<span>${esc(title || "—")}</span>`}</div>
  ${meta ? `<div class="adc-m">${meta}</div>` : ""}
  ${body ? `<p class="adc-b">${esc(body)}</p>` : ""}
  ${rows && rows.length ? `<dl class="adc-d">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}
  ${warn ? `<div class="adc-w">${esc(warn)}</div>` : ""}
  ${acts ? `<div class="adc-a">${acts}</div>` : ""}
</article>`;
function renderAdmin(app) {
  if (!S.ISADMIN) { app.innerHTML = `<div class="notice"><b>${esc(t("adminOnly"))}</b></div>`; return; }
  const d = need("admin", loadAdmin);
  if (d === undefined) { app.innerHTML = LOADING(); return; }
  if (isErr(d)) { app.innerHTML = LOADFAIL(); return; }
  const R = t("reasons"), K = { review: t("kindReview"), school: t("kindSchool"), exam: t("kindExam"), reply: t("replyFrom"), prof: t("adminProfPage") };
  const RO = t("roles"), SC = t("scopes"), ST = { pending: t("stPending"), approved: t("stApproved"), rejected: t("stRejected") };
  const AC = { hidden: t("acHidden"), deleted: t("acDeleted"), kept: t("acKept"), restored: t("acRestored"), done: t("acDone"), reopened: t("acReopened") };
  // どの投稿か：投稿日と、公開中なら「この投稿を開く」（ページを開いて、その投稿の位置に移って目立たせる）
  const postRef = (g, tg) => {
    if (!tg) return esc(t("stGone"));
    const when = tg.at ? esc(t("admPostedOn", fmtDT(tg.at))) : "";
    return `${when}${tg.hidden ? "" : `　<a href="${tg.href}" data-jump="${esc(g.kind)}|${esc(g.id)}">${esc(t("admOpenPost"))}</a>`}`;
  };
  const who = uid => { const u = uid && d.users[uid]; return u ? `${esc(u.name || t("admNoName"))}　<span class="sel sub">${esc(u.email || "")}</span>` : esc(t("admAuthorGone")); };
  S.admTab = S.admTab || {}; S.admF = S.admF || {};
  const tabOf = k => (S.admTab[k] || "open");
  const tabs = (k, title, items) => `<h2 class="admh">${esc(title)}</h2><div class="tabs admtabs" role="tablist">${items.map(([v, l, n]) => `<button role="tab" data-admtab="${k}|${v}" aria-selected="${tabOf(k) === v}">${esc(l)} ${n}</button>`).join("")}</div>`;
  const none = k => `<div class="notice adc-none">${esc(t(k))}</div>`;
  const logOf = (kind, id) => d.log.filter(l => l.target_id === id && (!kind || l.kind === kind));
  // 管理者の操作の経歴（古い順に「→」でつなぐ）。通報も削除依頼も同じ形
  const history = list => list.length ? list.slice().sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).map(l => `${esc(AC[l.action] || l.action)}（${fmtDT(l.created_at)}）`).join("　→　") : "";

  // ---- 本人確認（確認コードの入力まで終わった申請だけ） ----
  const clOpen = d.claims.filter(c => c.status === "pending"), clDone = d.claims.filter(c => c.status !== "pending");
  const clList = admFilter("claims", tabOf("claims") === "done" ? clDone : clOpen, c => c.created_at);
  const claimsHTML = clList.length ? clList.map(c => { const u = uniById(c.university_id), n = d.names[c.professor_id]; return admCard({
    st: ST[c.status], stCls: c.status === "approved" ? "ok" : c.status === "pending" ? "warn" : "",
    title: `${n ? pName(n) : "—"}（${u ? uName(u) : ""}）`, href: "#p." + esc(c.professor_id),
    meta: `${esc(t("admRecv"))} ${fmtDT(c.created_at)}${c.decided_at ? `　${esc(t("admDecided"))} ${fmtDT(c.decided_at)}` : ""}`,
    rows: [[t("cAccount"), who(c.user_id)], [t("cEmailUsed"), `<span class="sel">${esc(str(c.email, 120))}</span>`], ...(c.title ? [[t("cTitle"), esc(str(c.title, 40))]] : [])],
    acts: c.status === "pending" ? `<button class="btn sm solid" data-cl="ok|${esc(c.id)}">${esc(t("approve"))}</button><button class="btn sm" data-cl="ng|${esc(c.id)}">${esc(t("reject"))}</button>`
      : c.status === "approved" ? `<button class="btn sm danger" data-cl="ng|${esc(c.id)}">${esc(t("revokeApprove"))}</button>`
      : `<button class="btn sm" data-cl="ok|${esc(c.id)}">${esc(t("approve"))}</button>`,
  }); }).join("") : none(tabOf("claims") === "done" ? "admNoneDone" : "noClaims");

  // ---- 通報（投稿ごとにまとめる。未対応・対応済みは管理者が決める） ----
  const groups = {};
  for (const r of d.reports) { const k = r.kind + "|" + r.target_id; (groups[k] || (groups[k] = { kind: r.kind, id: r.target_id, list: [] })).list.push(r); }
  const all = Object.values(groups).map(g => {
    g.n = g.list.length; g.open = g.list.some(r => r.status !== "done");
    g.first = g.list.reduce((m, r) => (r.created_at < m ? r.created_at : m), g.list[0].created_at);
    g.last = g.list.reduce((m, r) => (r.created_at > m ? r.created_at : m), g.list[0].created_at);
    g.doneAt = g.list.reduce((m, r) => (r.done_at && (!m || r.done_at > m) ? r.done_at : m), null);
    return g;
  });
  const rpOpen = all.filter(g => g.open), rpDone = all.filter(g => !g.open);
  const rpList = admFilter("reports", tabOf("reports") === "done" ? rpDone : rpOpen, g => g.last, g => g.kind);
  const reportsHTML = rpList.length ? rpList.map(g => {
    const tg = d.targets[g.kind + "|" + g.id], lg = logOf(g.kind, g.id), snap = lg.find(l => l.title) || lg[0];
    const author = tg ? tg.author : (lg.find(l => l.author_id) || {}).author_id;
    const state = !tg ? t("stGone") : tg.hidden ? t("stHiddenNow") : t("stShownNow");
    const rows = [[t("admState"), `<span class="mk2 ${!tg || tg.hidden ? "warn" : "ok"}">${esc(state)}</span>`], [t("admPost"), postRef(g, tg)], [t("admAuthor"), who(author)],
      ...g.list.slice().sort((a, b) => (a.created_at < b.created_at ? -1 : 1)).map(r => [fmtDT(r.created_at), esc((r.reasons || [r.reason]).map(k => R[k] || k).join("・")) + (r.note ? `<br>${esc(str(r.note, 200))}` : "")]),
      ...(lg.length ? [[t("admHistory"), history(lg)]] : []),
      ...(d.edits[g.id] || []).map(e => [t("admBefore", fmtDT(e.created_at)), esc([e.before.course, e.before.body || e.before.memo || ""].filter(Boolean).join("　"))])];
    return admCard({
      st: g.open ? t("admOpen") : t("admDone"), stCls: g.open ? "warn" : "ok", kind: K[g.kind] || g.kind,
      title: tg ? tg.title : snap ? snap.title : t("targetGone"), href: tg ? tg.href : "",
      meta: `${esc(t("nReports", g.n))}　${esc(t("admRecv"))} ${fmtDT(g.last)}${g.doneAt && !g.open ? `　${esc(t("admDoneAt"))} ${fmtDT(g.doneAt)}` : ""}`,
      rows,
      acts: `${tg ? (tg.hidden ? adminHide(tg.table, g.id, null, true) : adminHide(tg.table, g.id)) : ""}${tg && TBL[g.kind] ? adminDel(g.kind, g.id) : ""}<button class="btn sm ${g.open ? "solid" : ""}" data-gst="${esc(g.kind)}|${esc(g.id)}|${g.open ? "done" : "open"}|${esc(tg ? tg.title : snap ? snap.title : "")}">${esc(g.open ? t("markDone") : t("markOpen"))}</button>`,
    });
  }).join("") : none(tabOf("reports") === "done" ? "admNoneDone" : "noReports");

  // ---- 削除依頼 ----
  const rmOpen = d.removals.filter(r => r.status !== "done"), rmDone = d.removals.filter(r => r.status === "done");
  const rmList = admFilter("removals", tabOf("removals") === "done" ? rmDone : rmOpen, r => r.created_at, r => (r.scopes || [r.scope])[0]);
  const removalsHTML = rmList.length ? rmList.map(r => {
    const ps = r.professor_id ? d.pst[r.professor_id] : null;
    const lg = [...(r.professor_id ? logOf("prof", r.professor_id).filter(l => l.created_at >= r.created_at) : []), ...logOf("removal", r.id)];
    return admCard({
      st: r.status === "done" ? t("admDone") : t("admOpen"), stCls: r.status === "done" ? "ok" : "warn", kind: (r.scopes || [r.scope]).map(k => SC[k] || k).join("・"),
      title: str(r.target, 200), href: r.professor_id ? "#p." + esc(r.professor_id) : "",
      meta: `${esc(t("admRecv"))} ${fmtDT(r.created_at)}${r.done_at && r.status === "done" ? `　${esc(t("admDoneAt"))} ${fmtDT(r.done_at)}` : ""}`,
      body: str(r.reason, 1000),
      rows: [[t("rName"), `${esc(str(r.name, 60))}（${esc(RO[r.role] || "")}）`], [t("rUni"), esc(str(r.university, 80))], ...(r.scope_note ? [[SC.other, esc(str(r.scope_note, 300))]] : []),
        [t("rEmail"), `<span class="sel">${esc(str(r.email, 120))}</span>`], ...(ps ? [[t("admState"), `<span class="mk2 ${ps === "hidden" ? "warn" : "ok"}">${esc(ps === "hidden" ? t("stHiddenNow") : t("stShownNow"))}</span>`]] : []),
        ...(lg.length ? [[t("admHistory"), history(lg)]] : [])],
      acts: `${ps ? (ps === "hidden" ? adminHide("professors", r.professor_id, null, true) : adminHide("professors", r.professor_id, t("adminHidePage"))) : ""}<button class="btn sm ${r.status === "done" ? "" : "solid"}" data-rst="${esc(r.id)}|${r.status === "done" ? "open" : "done"}">${esc(r.status === "done" ? t("markOpen") : t("markDone"))}</button>`,
    });
  }).join("") : none(tabOf("removals") === "done" ? "admNoneDone" : "noRemovals");

  // ---- 非表示にしたもの（種類ごとに切り替え） ----
  const HK = [["prof", t("adminProfPage")], ["review", t("kindReview")], ["school", t("kindSchool")], ["exam", t("kindExam")]];
  if (!HK.some(([k]) => k === tabOf("hidden"))) S.admTab.hidden = "prof";
  const hdAll = d.hidden.map(h => { const lg = logOf(h.kind, h.id).find(l => l.action === "hidden"); return { ...h, at: lg ? lg.created_at : "", lg }; });
  const hdList = admFilter("hidden", hdAll.filter(h => h.kind === tabOf("hidden")), h => h.at || "1970-01-01");
  const hiddenHTML = hdList.length ? hdList.map(h => admCard({
    st: t("stHiddenNow"), stCls: "warn", kind: K[h.kind], title: h.title, href: h.href,
    meta: h.at ? `${esc(t("admHiddenAt"))} ${fmtDT(h.at)}` : "", body: h.text,
    rows: h.lg && h.lg.reasons ? [[t("admReasons"), esc(h.lg.reasons)]] : [],
    acts: adminHide(h.table, h.id, null, true),
  })).join("") : none("noHiddenProfs");

  app.innerHTML = `${crumb(["#home", t("top")], [null, t("adminTitle")])}
  <section class="title"><h1>${esc(t("adminTitle"))}</h1></section>
  <section><h2 class="admh">${esc(t("adminSearch"))}</h2>
    <p class="small">${esc(t("adminSearchLead"))}</p>
    <input id="adm-q" class="line" type="search" autocomplete="off" placeholder="${esc(t("adminSearchPh"))}" style="font-size:16px;border-bottom-width:1px">
    <div class="small" id="adm-res"></div>
  </section>
  <section>${tabs("claims", t("adminClaims"), [["open", t("admOpen"), clOpen.length], ["done", t("admDone"), clDone.length]])}${admTools("claims")}${claimsHTML}</section>
  <section>${tabs("reports", t("adminReports"), [["open", t("admOpen"), rpOpen.length], ["done", t("admDone"), rpDone.length]])}${admTools("reports", [["review", K.review], ["exam", K.exam], ["school", K.school], ["reply", K.reply]], true)}${reportsHTML}</section>
  <section>${tabs("removals", t("adminRemovals"), [["open", t("admOpen"), rmOpen.length], ["done", t("admDone"), rmDone.length]])}${admTools("removals", Object.keys(SC).map(k => [k, SC[k]]))}${removalsHTML}</section>
  <section>${tabs("hidden", t("hiddenProfsTitle"), HK.map(([k, l]) => [k, l, hdAll.filter(h => h.kind === k).length]))}${admTools("hidden")}${hiddenHTML}</section>
  <section><h2 class="admh">${esc(t("importTitle"))}</h2>
    <p class="small">${esc(t("importLead"))}</p>
    <div class="row"><input type="file" id="imp-file" accept=".csv,text/csv"><label class="agree"><input type="checkbox" id="imp-short">${esc(t("importShort"))}</label></div>
    <div class="row"><button class="btn sm solid" id="imp-run" disabled>${esc(t("importRun"))}</button><span class="msg" id="imp-msg"></span></div>
  </section>
  <section><h2 class="admh">${esc(t("pimpTitle"))}</h2>
    <p class="small">${esc(t("pimpLead"))}</p>
    <p class="small sub">${esc(t("pimpCols"))}</p>
    <div class="row"><input type="file" id="pimp-file" accept=".csv,text/csv" multiple></div>
    <div class="row"><button class="btn sm solid" id="pimp-run" disabled>${esc(t("importRun"))}</button><span class="msg" id="pimp-msg"></span></div>
    <div class="small" id="pimp-detail"></div>
  </section>
  <section><h2 class="admh">${esc(t("uimpTitle"))}</h2>
    <p class="small">${esc(t("uimpLead"))}</p>
    <div class="row"><input type="file" id="uimp-file" accept=".csv,text/csv"></div>
    <div class="row"><button class="btn sm solid" id="uimp-run" disabled>${esc(t("importRun"))}</button><span class="msg" id="uimp-msg"></span></div>
    <div class="small" id="uimp-detail"></div>
  </section>`;
  app.querySelectorAll("[data-admtab]").forEach(b => (b.onclick = () => { const [k, v] = b.dataset.admtab.split("|"); S.admTab[k] = v; render(); }));
  app.querySelectorAll("[data-admf]").forEach(sl => (sl.onchange = () => { const [k, n] = sl.dataset.admf.split("|"); S.admF[k][n] = sl.value; render(); }));
  app.querySelectorAll("[data-gst]").forEach(b => (b.onclick = async () => {
    const [kind, id, st, ...tt] = b.dataset.gst.split("|");
    const { error } = await sb.from("reports").update({ status: st, done_at: st === "done" ? new Date().toISOString() : null }).eq("kind", kind).eq("target_id", id);
    if (error) return toast(t("reportFail"));
    await sb.from("admin_log").insert({ kind, target_id: id, action: st === "done" ? "done" : "reopened", title: tt.join("|").slice(0, 300) });
    invalidate("admin", "myrep"); toast(st === "done" ? t("movedDone") : t("movedOpen")); render();
  }));
  app.querySelectorAll("[data-hide]").forEach(b => (b.onclick = async () => {
    const [table, id, on] = b.dataset.hide.split("|");
    if (on === "1" && !(await askConfirm({ title: t("cfHide"), body: t("cfHideBody"), ok: t("cfHideOk") }))) return;
    const { error } = await sb.from(table).update({ status: on === "1" ? "hidden" : "published" }).eq("id", id);
    if (error) return toast(t("reportFail"));
    invalidate("admin", "revs", "school", "exams", "profs", "prof"); toast(on === "1" ? t("hiddenDone") : t("unhiddenDone")); render();
  }));
  app.querySelectorAll("[data-cl]").forEach(b => (b.onclick = async () => {
    const [dcs, id] = b.dataset.cl.split("|"), c = d.claims.find(x => x.id === id); if (!c) return;
    const ok = dcs === "ok" ? await askConfirm({ title: t("cfApprove"), body: t("cfApproveBody"), ok: t("cfApproveOk"), danger: false })
      : c.status === "approved" ? await askConfirm({ title: t("cfRevoke"), body: t("cfRevokeBody"), ok: t("revokeApprove") })
      : await askConfirm({ title: t("cfReject"), body: "", ok: t("cfRejectOk") });
    if (!ok) return;
    // 先に申請を「承認」にしてから、本人確認済みの印を付ける（データベースが、承認済みの申請がない印を受け付けないため）。
    // 承認を取り消す・却下するときは、データベースが印を自動で外す
    const r2 = await sb.from("faculty_claims").update({ status: dcs === "ok" ? "approved" : "rejected", decided_at: new Date().toISOString() }).eq("id", id);
    if (r2.error) return toast(t("reportFail"));
    if (dcs === "ok") { const r = await sb.from("faculty_verified").upsert({ professor_id: c.professor_id, user_id: c.user_id }); if (r.error) return toast(t("reportFail")); }
    invalidate("admin", "profs", "prof"); toast(dcs === "ok" ? t("approved") : t("rejectedT")); render();
  }));

  app.querySelectorAll("[data-rst]").forEach(b => (b.onclick = async () => {
    const [id, st] = b.dataset.rst.split("|"), rq = d.removals.find(x => x.id === id);
    const { error } = await sb.from("removal_requests").update({ status: st, done_at: st === "done" ? new Date().toISOString() : null }).eq("id", id);
    if (error) return toast(t("reportFail"));
    await sb.from("admin_log").insert({ kind: "removal", target_id: id, action: st === "done" ? "done" : "reopened", title: String(rq ? rq.target || "" : "").slice(0, 300) });
    invalidate("admin"); render();
  }));
  app.querySelectorAll("[data-jump]").forEach(a => (a.onclick = () => {
    const [kind, id] = a.dataset.jump.split("|");
    S.focusPost = id; if (kind === "exam") S.profTab = "exam"; else if (kind === "review") { S.profTab = "rev"; S.profCourse = ""; }
  }));
  setupImport(); setupProfImport(); setupUniEnImport(); setupAdminSearch();
}
/* 管理画面の「この投稿を開く」：ページが描かれたら、その投稿まで移って枠で目立たせる（見つからなければ知らせる） */
function focusPostLater() {
  // 描き直されても、しばらくは目立たせたままにする（データが後から届いて画面が作り直されるため）
  const hl = S.focusHL;
  if (hl && Date.now() < hl.until) setTimeout(() => { const el = [...document.querySelectorAll("[data-post]")].find(x => x.dataset.post === hl.id); if (el) { el.classList.add("focuspost"); if (Date.now() < hl.until - 4000) el.scrollIntoView({ block: "center" }); } }, 0);
  const id = S.focusPost; if (!id) return;
  let n = 0;
  const f = () => {
    if (S.focusPost !== id) return;
    const el = [...document.querySelectorAll("[data-post]")].find(x => x.dataset.post === id);
    if (el) {
      S.focusPost = null; S.focusHL = { id, until: Date.now() + 6000 };
      el.scrollIntoView({ block: "center" }); el.classList.add("focuspost");
      setTimeout(() => document.querySelectorAll(".focuspost").forEach(x => x.classList.remove("focuspost")), 6000);
      return;
    }
    if (++n < 40) setTimeout(f, 150); else { S.focusPost = null; toast(t("admPostNotFound")); }
  };
  setTimeout(f, 100);
}
/* 管理者：全大学の先生を名前（日本語・ふりがな・英語）で探す。非表示の先生も出す */
function setupAdminSearch() {
  const q = $("#adm-q"), out = $("#adm-res"); let seq = 0;
  q.oninput = () => {
    clearTimeout(q.t);
    q.t = setTimeout(async () => {
      const v = q.value.normalize("NFKC").trim().replace(/[%_,()*\\]/g, "");
      if ([...v].length < 2) { out.innerHTML = ""; return; }
      const my = ++seq; out.textContent = t("loading");
      // 「山田 太郎」「Taro Yamada」「Yamada Taro」どれでも当たるように、空白を%にする
      const pats = [...new Set([v, v.split(/\s+/).reverse().join(" ")])].map(x => "%" + x.replace(/\s+/g, "%") + "%");
      const ors = pats.flatMap(pt => [`name.ilike.${pt}`, `name_en.ilike.${pt}`, `kana.ilike.${pt}`]).join(",");
      const { data, error } = await sb.from("professors").select("id,name,name_en,kana,dept,university_id,status").or(ors).order("name_en").limit(100);
      if (my !== seq) return;
      if (error) { out.textContent = t("reportFail"); return; }
      if (!data.length) { out.textContent = t("adminSearchNone"); return; }
      out.innerHTML = `<div class="sub" style="margin:8px 0">${esc(t("adminSearchN", data.length))}</div><ul class="melist">${data.map(p => `<li><a href="#p.${esc(p.id)}">${esc(pName({ name: p.name || "", en: p.name_en || "" }))}</a><span class="sub small">${esc([p.name && p.name_en ? (S.LANG === "en" ? p.name : p.name_en) : "", uName(uniById(p.university_id)), dName(p.dept, p.university_id)].filter(Boolean).join("・"))}${p.status === "hidden" ? `・${esc(t("adminHidden"))}` : ""}</span></li>`).join("")}</ul>`;
    }, 250);
  };
}
/* 大学の英語名をCSV（大学名または学校コード, 英語名）でまとめて登録する */
function setupUniEnImport() {
  const fi = $("#uimp-file"), run = $("#uimp-run"), msg = $("#uimp-msg"), det = $("#uimp-detail");
  let plan = [];
  fi.onchange = async () => {
    const file = fi.files[0]; run.disabled = true; plan = []; det.innerHTML = ""; msg.classList.remove("ng"); if (!file) return;
    const rows = await readCsvFile(file), clean = v => String(v || "").normalize("NFKC").replace(/\s+/g, " ").trim();
    const hi = rows.findIndex(r => r.some(c => /英語|english/i.test(clean(c))));
    const head = hi >= 0 ? rows[hi].map(clean) : [];
    const ei = head.findIndex(h => /英語|english/i.test(h)), ui = head.findIndex(h => /大学|学校|university|code|コード/i.test(h) && !/英語|english/i.test(h));
    if (hi < 0 || ei < 0 || ui < 0) { msg.textContent = t("uimpNoHeader"); msg.classList.add("ng"); return; }
    const unis = allUnis(), byId = new Map(unis.map(u => [u.id, u])), unknown = [], bad = []; let same = 0;
    const seen = new Set();
    for (const r of rows.slice(hi + 1)) {
      const key = clean(r[ui]), en = clean(r[ei]); if (!key) continue;
      const u = byId.get(key) || unis.find(x => norm(x.name) === norm(key));
      if (!u) { unknown.push(key); continue; }
      // CSVの英語名は大学の公式表記をそのまま使う（SOKENDAI のような大文字もそのまま）
      if (!/[A-Za-z]{2}/.test(en) || hasJa(en)) { bad.push(key); continue; }
      if (u.en === en) { same++; continue; }
      if (seen.has(u.id)) continue; seen.add(u.id);
      plan.push({ id: u.id, name: u.name, pref: u.pref, kana: u.kana || null, name_en: en.slice(0, 120) });
    }
    const ex = list => list.slice(0, 5).map(esc).join("、") + (list.length > 5 ? "…" : "");
    msg.textContent = t("uimpParsed", plan.length);
    det.innerHTML = [unknown.length ? `<div>${esc(t("uimpUnknown", unknown.length))}　<span class="sub">${ex(unknown)}</span></div>` : "", same ? `<div>${esc(t("uimpSame", same))}</div>` : "", bad.length ? `<div>${esc(t("uimpBad", bad.length))}　<span class="sub">${ex(bad)}</span></div>` : ""].join("");
    run.disabled = !plan.length;
  };
  run.onclick = async () => {
    run.disabled = true;
    for (let i = 0; i < plan.length; i += 200) {
      msg.textContent = t("importing", Math.min(i + 200, plan.length), plan.length);
      const { error } = await sb.from("universities").upsert(plan.slice(i, i + 200), { onConflict: "id" });
      if (error) { msg.textContent = t("reportFail") + " " + error.message; msg.classList.add("ng"); run.disabled = false; return; }
    }
    msg.textContent = t("uimpDone", plan.length); det.innerHTML = ""; fi.value = ""; plan = [];
    invalidate("unis"); render();
  };
}
/* 文部科学省の学校コードCSVから大学を取り込む */
function setupImport() {
  const fi = $("#imp-file"), run = $("#imp-run"), msg = $("#imp-msg"); let rows = [];
  fi.onchange = async () => {
    const file = fi.files[0]; if (!file) return;
    const buf = await file.arrayBuffer();
    let text = new TextDecoder("utf-8").decode(buf);
    if (text.includes("�")) text = new TextDecoder("shift_jis").decode(buf);
    rows = parseCsv(text.replace(/^﻿/, ""));
    const n = pickUnis(rows, $("#imp-short").checked).length;
    msg.textContent = n ? t("importParsed", n) : t("importNone"); run.disabled = !n;
  };
  $("#imp-short").onchange = () => { if (rows.length) { const n = pickUnis(rows, $("#imp-short").checked).length; msg.textContent = n ? t("importParsed", n) : t("importNone"); run.disabled = !n; } };
  run.onclick = async () => {
    const list = pickUnis(rows, $("#imp-short").checked); run.disabled = true;
    for (let i = 0; i < list.length; i += 200) {
      msg.textContent = t("importing", Math.min(i + 200, list.length), list.length);
      const { error } = await sb.from("universities").upsert(list.slice(i, i + 200), { onConflict: "id", ignoreDuplicates: false });
      if (error) { msg.textContent = t("reportFail") + " " + error.message; run.disabled = false; return; }
    }
    msg.textContent = t("importDone", list.length); invalidate("unis"); render();
  };
}
/* 先生の一覧（CSV）を大学ごとに一括で追加する */
async function readCsvFile(file) {
  const buf = await file.arrayBuffer();
  let text = new TextDecoder("utf-8").decode(buf);
  if (text.includes("\uFFFD")) text = new TextDecoder("shift_jis").decode(buf);
  return parseCsv(text.replace(/^\uFEFF/, ""));
}
// 開いたままのページが古い版のままだと、新しく受け付けるようにした学部名などが通らない。
// 公開中の最新の画面ファイルと、いま動いている画面ファイルを見比べて、違えば再読み込みをお願いする
async function appIsStale() {
  try {
    const cur = [...document.querySelectorAll('script[type="module"][src]')].map(s => new URL(s.src, location.href).pathname);
    if (!cur.length) return false;
    const html = await (await fetch("/", { cache: "no-store" })).text();
    const live = [...html.matchAll(/<script[^>]+type="module"[^>]+src="([^"]+)"/g)].map(m => new URL(m[1], location.href).pathname);
    return live.length > 0 && live.join() !== cur.join();
  } catch { return false; }
}
function setupProfImport() {
  const fi = $("#pimp-file"), run = $("#pimp-run"), msg = $("#pimp-msg"), det = $("#pimp-detail");
  let plan = [], upds = [];
  fi.onchange = async () => {
    const files = [...fi.files]; run.disabled = true; plan = []; upds = []; det.innerHTML = ""; if (!files.length) return;
    msg.classList.remove("ng"); msg.textContent = t("loading");
    if (await appIsStale()) {
      msg.textContent = t("staleApp"); msg.classList.add("ng");
      det.innerHTML = `<button type="button" class="btn sm" id="pimp-reload">${esc(t("reloadNow"))}</button>`;
      $("#pimp-reload").onclick = () => location.reload();
      return;
    }
    try {
      // 複数のファイルは順に読み、同じ先生が別のファイルにいても1回だけ追加する（登録済みの名簿をファイル間で共有）
      const st = { existing: {}, upd: new Map() }, unknown = new Set(), bad = [], perFile = [];
      let dup = 0;
      for (const [i, file] of files.entries()) {
        if (files.length > 1) msg.textContent = t("pimpReading", i + 1, files.length);
        const res = await planProfImport(await readCsvFile(file), st);
        if (res.error) { perFile.push(`<div class="ng">${esc(file.name)}：${esc(t(res.error))}</div>`); continue; }
        plan.push(...res.add); res.unknown.forEach(x => unknown.add(x)); bad.push(...res.bad); dup += res.dup;
        if (files.length > 1) perFile.push(`<div>${esc(file.name)}：${esc(t("pimpParsed", res.add.length))}</div>`);
      }
      upds = [...st.upd.values()];
      const unk = [...unknown];
      msg.textContent = (files.length > 1 ? t("pimpFiles", files.length) + "　" : "") + t("pimpParsed", plan.length) + (upds.length ? "　" + t("pimpUpd", upds.length) : "");
      const ex = list => list.slice(0, 5).map(esc).join("、") + (list.length > 5 ? "…" : "");
      det.innerHTML = [
        perFile.length ? `<div class="pimpfiles">${perFile.join("")}</div>` : "",
        unk.length ? `<div>${esc(t("pimpUnknown", unk.length))}　<span class="sub">${ex(unk)}</span></div>` : "",
        dup ? `<div>${esc(t("pimpDup", dup))}</div>` : "",
        bad.length ? `<div>${esc(t("pimpBad", bad.length))}　<span class="sub">${ex(bad)}</span></div>` : "",
      ].join("");
      run.disabled = !plan.length && !upds.length;
    } catch (e) { console.error(e); msg.textContent = t("reportFail"); msg.classList.add("ng"); }
  };
  run.onclick = async () => {
    run.disabled = true;
    for (let i = 0; i < plan.length; i += 200) {
      msg.textContent = t("pimpSaving", Math.min(i + 200, plan.length), plan.length);
      const { error } = await sb.from("professors").insert(plan.slice(i, i + 200).map(x => ({ ...x, created_by: S.MYID })));
      if (error) { msg.textContent = t("reportFail") + " " + error.message; msg.classList.add("ng"); return; }
    }
    for (let i = 0; i < upds.length; i += 200) {
      msg.textContent = t("pimpUpdating", Math.min(i + 200, upds.length), upds.length);
      const { error } = await sb.from("professors").upsert(upds.slice(i, i + 200), { onConflict: "id" });
      if (error) { msg.textContent = t("reportFail") + " " + error.message; msg.classList.add("ng"); return; }
    }
    msg.textContent = t("pimpDone", plan.length) + (upds.length ? "　" + t("pimpUpdDone", upds.length) : ""); det.innerHTML = ""; fi.value = "";
    invalidate("profs", "prof"); plan = []; upds = [];
  };
}
// 「経済学部 経済学科」のような書き方から学部だけを取り出す
// ローマ字の名前を「先頭だけ大文字・あとは小文字」に整える（スペースやハイフンの後ろも大文字）
// keepMixed：CSVの取り込みでは McEown のような大学公式の大文字・小文字の混在をそのまま残す
function fmtRoman(v, keepMixed) {
  return String(v || "").normalize("NFKC").replace(/[’‘`]/g, "'").replace(/[^A-Za-z' .\-]/g, "").replace(/\s+/g, " ").replace(/^ /, "")
    .split(/([ \-])/).map(w => (w === " " || w === "-" ? w : keepMixed && /[a-z]/.test(w.slice(1)) && /[A-Z]/.test(w.slice(1)) && /^[A-Z]/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join("");
}
// 入力中に整えるとき、カーソルの位置がずれないようにする
function liveFormat(el, fn) {
  const pos = el.selectionStart, before = el.value, after = fn(before);
  if (after === before) return;
  const shift = before.length - after.length; el.value = after;
  try { const p = Math.max(0, (pos || 0) - shift); el.setSelectionRange(p, p); } catch {}
}
const toHira = v => String(v || "").normalize("NFKC").replace(/[\u30a1-\u30f6]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
// アルファベットの氏名として使えるか（2文字以上で、ローマ字を含む）
const isRoman = v => [...String(v || "").trim()].length >= 2 && /[A-Za-z]/.test(v) && !/[\u3040-\u30ff\u3400-\u9fff]/.test(v);
function facultyOnly(d) { const m = String(d || "").replace(/[\s　]+/g, " ").trim().match(/^(.*?(学部|学群|学域|学環))/); return m ? m[1].trim() : String(d || "").replace(/[\s　]+/g, " ").trim(); }
/* ===== 入力の「型」 =====
   学部欄：ふつうは「〜学部」。学部のない大学は、学群・学域・学類・学環・学府・研究科・研究院・教育部・センターなど、
   その大学の組織名の形ならそのまま通す。短期大学は「〜学科」も通す。どれにも当てはまらなければ、直し方を添えてエラーにする */
// 「〜系」（筑波大学の医学医療系など）と「〜教育院」（九州大学の基幹教育院など）も大学の正式な組織名として通す
const FAC_END = /(学部|学群|学域|学類|学環|系|学府|研究科|研究院|学術院|教育院|教育部|教養部|教育課程|課程|センター|研究所|機構|学院|学校)$/;
const FAC_EN = /\b(Faculty|School|College|Institute|Cent(er|re)|Division|Department|Program(me)?)\b/i;
function checkDept(raw, u, known) {
  const d = facultyOnly(String(raw || "").normalize("NFKC"));
  if (!d) return { err: "eDept" };
  if (!hasJa(d)) {
    if (FAC_EN.test(d)) return { value: fmtUniEn(d) };
    return { err: "eDeptNeedSuffix", fix: "Faculty of " + fmtUniEn(d) };
  }
  const j = d.replace(/[\s　]+/g, "");
  const short = /短期大学/.test(u?.name || ""), grad = /大学院大学$/.test(u?.name || "");
  if (FAC_END.test(j) || (short && /学科$/.test(j))) return { value: j };
  if (/(学科|専攻|コース|講座|研究室|プログラム|ゼミ)$/.test(j)) return { err: "eDeptSub" };
  // 「経済」→ この大学に登録済みの「経済学部」などがあればそれを、なければ「経済学部」を勧める
  const stem = j.replace(/学?部$/, "").replace(/学$/, "");
  const cands = [stem + "学部", stem + "学群", stem + "学域", stem + "学類", stem + "研究科", stem + "学科"];
  const hit = cands.find(c => (known || []).includes(c));
  return { err: "eDeptNeedSuffix", fix: hit || stem + (short ? "学科" : grad ? "研究科" : "学部") };
}
const isFaculty = d => !checkDept(d).err;
// 日本語の氏名・読み・大学名に使える文字
const JA_NAME = /^[\u3400-\u9fff\uf900-\ufaff々〆ヶぁ-ゖァ-ヺー・]+$/;
const KANA = /^[ぁ-ゖー・ ]+$/;
const UNI_JA = /^[\u3400-\u9fff\uf900-\ufaff々ヶぁ-ゖァ-ヺー・A-Za-z0-9＆&]+$/;
// 英語の大学名：各単語の先頭だけ大文字、of・the・and などの短い語は（先頭以外）小文字
const SMALLW = new Set(["of", "the", "and", "for", "in", "at", "on", "to", "de", "du"]);
function fmtUniEn(v) {
  let first = true;
  return String(v || "").normalize("NFKC").replace(/[’‘`]/g, "'").replace(/[^A-Za-z0-9' .,&\-]/g, "").replace(/\s+/g, " ").replace(/^ /, "")
    .split(/([ \-])/).map(w => {
      if (w === " " || w === "-" || !w) return w;
      const lw = w.toLowerCase(), out = !first && SMALLW.has(lw.replace(/[.,]$/, "")) ? lw : lw.charAt(0).toUpperCase() + lw.slice(1);
      first = false; return out;
    }).join("");
}
// 欄のすぐ下にエラーを出す。直し方（fix）があれば「〜にする」ボタンを添える
function fieldErr(el, text, fix, noFocus) {
  clearErr(el);
  el.classList.add("bad"); el.setAttribute("aria-invalid", "true");
  const box = document.createElement("div"); box.className = "ferr"; box.setAttribute("role", "alert");
  box.innerHTML = `<span>${esc(text)}</span>${fix ? ` <button type="button" class="btn sm">${esc(t("fixTo", fix))}</button>` : ""}`;
  if (fix) { const bt = box.querySelector("button"); bt.onmousedown = e => e.preventDefault(); bt.onclick = () => { el.value = fix; clearErr(el); el.focus(); }; }
  (el.closest(".namepair") || el).insertAdjacentElement("afterend", box);
  el.addEventListener("input", () => clearErr(el), { once: true });
  if (!noFocus) el.focus();
}
function clearErr(el) {
  el.classList.remove("bad"); el.removeAttribute("aria-invalid");
  const host = el.closest(".namepair") || el, n = host.nextElementSibling;
  if (n && n.classList.contains("ferr")) n.remove();
}
async function planProfImport(rows, st = { existing: {}, upd: new Map() }) {
  const clean = v => String(v || "").trim();
  let hi = -1;
  for (let i = 0; i < Math.min(10, rows.length); i++) if (rows[i].some(c => /氏名|名前|教員名|^name$/i.test(clean(c)))) { hi = i; break; }
  if (hi < 0) return { error: "pimpNoHeader" };
  const head = rows[hi].map(clean);
  const find = (re, not) => head.findIndex(h => re.test(h) && !(not && not.test(h)));
  const ui = find(/大学|学校|university|school/i, /学部|学科/);
  const ki = find(/ふりがな|フリガナ|よみ|ヨミ|かな|カナ|kana/i);
  const ei = find(/英|english|roman|ローマ字/i, /学部|所属|faculty|dept|department/i);
  const dei = find(/(学部|所属|faculty|dept|department).*(英|english)|(英|english).*(学部|所属|faculty|dept)/i);
  const ni = find(/氏名|名前|教員名|^name$/i, /ふりがな|フリガナ|よみ|ヨミ|かな|カナ|kana|英|english|roman|ローマ字/i);
  const di = find(/学部|学科|研究科|所属|部局|dept|department|faculty/i, /英|english/i);
  if (ui < 0 || (ni < 0 && ei < 0) || di < 0) return { error: "pimpNoHeader" };
  const unis = allUnis(), byId = new Map(unis.map(u => [u.id, u]));
  const existing = st.existing, upd = st.upd, add = [], unknown = new Set(), bad = []; let dup = 0;
  for (const r of rows.slice(hi + 1)) {
    if (!r.some(c => clean(c))) continue;
    const uv = clean(r[ui]);
    const u = byId.get(uv) || unis.find(x => sameUni(x, [uv]));
    if (!u) { if (uv) unknown.add(uv); continue; }
    const name = ni >= 0 ? clean(r[ni]).replace(/\s+/g, " ").slice(0, 40) : "";
    const en = ei >= 0 ? fmtRoman(clean(r[ei]), true).slice(0, 60) : "";
    const kana = ki >= 0 ? clean(r[ki]).slice(0, 40) : "";
    const dept = facultyOnly(clean(r[di])).slice(0, 60);
    const deptEnV = dei >= 0 ? clean(r[dei]).normalize("NFKC").replace(/\s+/g, " ").slice(0, 120) : "";
    if (!isRoman(en) || !dept || !isFaculty(dept)) { bad.push(name || en || uv); continue; }
    if (!existing[u.id]) { let list = peek("profs:" + u.id); if (!Array.isArray(list)) list = await L.profs(u.id); existing[u.id] = [...list]; }
    const names = [name, en].filter(Boolean);
    // 日本語名が両方あるときは日本語名で照合する（英語名が同じでも漢字が違えば別人：山本 直希／山本 直樹）
    const hit = existing[u.id].find(p => (p.name && name ? norm(p.name) === norm(name) : sameProf(p, names)));
    if (hit) {
      // 登録済みの先生に英語名・ふりがながまだなければ、書き足す
      if (hit.id && !upd.has(hit.id) && ((!hit.en && en) || (!hit.kana && kana) || (!hit.deptEn && deptEnV && hit.dept === dept))) {
        upd.set(hit.id, { id: hit.id, university_id: u.id, name: hit.name || name || null, name_en: hit.en || en || null, kana: hit.kana || kana || null, dept: hit.dept || dept, dept_en: hit.deptEn || (hit.dept === dept ? deptEnV : "") || null });
      } else dup++;
      continue;
    }
    const row = { university_id: u.id, name: name || null, name_en: en || null, kana: kana || null, dept, dept_en: deptEnV || null };
    add.push(row);
    existing[u.id].push({ name, en, kana });
  }
  return { add, unknown: [...unknown], bad, dup };
}
function parseCsv(text) {
  const out = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
function pickUnis(rows, withShort) {
  if (!rows.length) return [];
  const CODE = /^[A-Z]\d{12}$/;
  const clean = v => String(v || "").replace(/^\uFEFF/, "").trim();
  // 見出しの行を探す（ファイルの先頭に説明の行があっても大丈夫なように、最初の15行から探す）
  let hi = -1;
  for (let i = 0; i < Math.min(15, rows.length); i++) if (rows[i].some(c => /学校名/.test(clean(c)))) { hi = i; break; }
  const head = hi >= 0 ? rows[hi].map(clean) : [];
  const col = (test, not) => head.findIndex(h => test.test(h) && !(not && not.test(h)));
  const ni = col(/学校名/, /ふりがな|フリガナ|かな|カナ|英|旧/);
  const pi = col(/都道府県/), ai = col(/所在地|住所/), ei = col(/廃止/);
  const prefOf = v => { v = clean(v); if (!v) return ""; const m = v.match(/^(\d{1,2})(?!\d)/); if (m) return (PREFS[Number(m[1]) - 1] || [])[0] || ""; return (PREFS.find(([j]) => v.startsWith(j) || v === j.replace(/[都道府県]$/, "")) || [])[0] || ""; };
  // 見出しが見つからないときは、中身から学校名らしい列を推測する
  const guessName = r => r.map(clean).find(c => /大学|短期大学/.test(c) && !/\d/.test(c) && !/^[A-Z]\d/.test(c) && !/[()（）]/.test(c)) || "";
  const types = withShort ? ["F1", "F2"] : ["F1"];
  const list = [];
  for (const r of rows.slice(hi + 1)) {
    const code = r.map(clean).find(c => CODE.test(c)) || "";
    if (!code || !types.includes(code.slice(0, 2))) continue;
    if (ei >= 0 && clean(r[ei])) continue;
    let name = ni >= 0 ? clean(r[ni]) : "";
    if (!name || /^[A-Z]\d/.test(name)) name = guessName(r);
    if (!name) continue;
    let pref = pi >= 0 ? prefOf(r[pi]) : "";
    if (!pref && ai >= 0) pref = prefOf(r[ai]);
    if (!pref) pref = (PREFS[Number(code.slice(2, 4)) - 1] || [])[0] || "";
    if (!pref) continue;
    list.push({ id: code, name, pref });
  }
  const seen = new Set(); return list.filter(x => (seen.has(x.id) ? false : seen.add(x.id)));
}

/* ===================================================================
   起動
   =================================================================== */
function setMe(u) {
  const md = u.user_metadata || {};
  S.ME = {
    name: md.display_name || md.full_name || md.name || u.email || "", hasName: !!String(md.display_name || md.full_name || md.name || "").trim(), provider: (u.app_metadata && u.app_metadata.provider) || "email",
    email: u.email || "", newEmail: u.new_email || "", created: u.created_at || "", last: u.last_sign_in_at || "",
    // パスワードを持っているか（メールで登録した人、または Google で登録したあとにパスワードを設定した人）
    hasPw: ((u.app_metadata && u.app_metadata.providers) || []).includes("email") || !!md.has_pw,
  };
}
async function applySession(session) {
  S.SESSION = session; S.MYID = session ? session.user.id : null;
  if (!session) { S.AUTH = "guest"; S.ME = null; S.ISADMIN = false; S.CONSENTED = true; }
  else {
    setMe(session.user);
    S.AUTH = "in";
    const [{ data: adm }, { data: cons }] = await Promise.all([sb.rpc("is_admin"), sb.from("consents").select("terms_version").eq("user_id", S.MYID).maybeSingle()]);
    // 管理者とわかる前に「見つからない」と覚えた先生のページは、読み直す（非表示の先生を開けるように）
    if (!!adm !== S.ISADMIN) invalidate("prof");
    S.ISADMIN = !!adm;
    S.CONSENTED = !!cons;
    if (!cons) {
      let pre = null; try { pre = localStorage.getItem("kohyo.agreed") || sessionStorage.getItem("kohyo.agreed"); } catch {}
      if (pre === TERMS_VERSION) { const { error } = await sb.from("consents").upsert({ user_id: S.MYID, terms_version: TERMS_VERSION }); if (!error) S.CONSENTED = true; }
    }
    try { localStorage.removeItem("kohyo.agreed"); sessionStorage.removeItem("kohyo.agreed"); } catch {}
  }
  invalidate("myver", "myrep", "myclaims", "me", "admin", "revs", "replies", "exams", "school", "hrevs", "hexams", "hschool", "myrev", "favs");
  renderAuth(); render();
}
function applyTheme(v) {
  const r = document.documentElement;
  if (v === "light" || v === "dark") r.dataset.theme = v; else delete r.dataset.theme;
}
/* 複数行の入力欄には、いつも文字数を出す（個別に数えている欄はそのまま） */
function autoCounters() {
  document.querySelectorAll("textarea:not([data-cnt])").forEach(ta => {
    ta.dataset.cnt = "1";
    // 1行（手紙のカードは2行）から始まり、書いた分だけ下に伸びる
    const grow = () => { if (!ta.offsetParent) return; ta.style.height = "auto"; ta.style.height = ta.scrollHeight + ta.offsetHeight - ta.clientHeight + "px"; };
    ta.addEventListener("input", grow); ta.addEventListener("focus", grow); requestAnimationFrame(grow);
    if (!ta.hasAttribute("maxlength")) return;
    const host = ta.closest(".letter") || ta, nx = host.nextElementSibling;
    if (nx && nx.classList.contains("cnt")) return;
    // 入力欄が表の列に直接置かれているときは、文字数を同じ列に並べるために包む
    if (host.parentElement && host.parentElement.classList.contains("q")) { const w = document.createElement("div"); w.style.minWidth = "0"; host.before(w); w.appendChild(host); }
    const max = +ta.getAttribute("maxlength"), c = document.createElement("div"); c.className = "cnt";
    const up = () => { c.textContent = t("cnt", [...ta.value].length, max); };
    host.after(c); up(); ta.addEventListener("input", up);
  });
}
new MutationObserver(() => autoCounters()).observe(document.documentElement, { childList: true, subtree: true });
async function boot() {
  startLineBreaks();
  // パスワードの再設定で、新しいパスワードを決めないまま読み込み直したときは、ログアウトしておく
  try { if (sessionStorage.getItem("kohyo.recovering")) { sessionStorage.removeItem("kohyo.recovering"); await sb.auth.signOut({ scope: "local" }).catch(() => {}); } } catch {}
  initBar(); paintStatic(); renderAuth();
  if (!configured) { render(); return; }
  if (GOOGLE_CLIENT_ID && /(^|&)(id_token|error)=/.test(location.hash.slice(1))) await finishGoogleSelect();
  render();
  checkAdblock(S.LANG);   // 広告を始めたら有効になる（ふだんは何もしない）
  const fromLink = /[?&](code|error)=/.test(location.search);
  const { data } = await sb.auth.getSession();
  if (fromLink) history.replaceState(null, "", location.pathname + location.hash);
  // メールのリンクから戻ったとき
  //  ・パスワード再設定のリンク → 新しいパスワードを決める画面へ
  //  ・登録確認のリンクを、登録したときとは別のブラウザ（メールアプリ内のブラウザなど）で開いた → 確認は済んでいるのでパスワードでログインしてもらう
  let wantReset = false; try { const r = Number(localStorage.getItem("kohyo.reset") || 0); wantReset = r && Date.now() - r < 3600e3; } catch {}
  if (fromLink && data.session && wantReset) { try { localStorage.removeItem("kohyo.reset"); } catch {} location.hash = "newpw"; }
  else if (fromLink && data.session) { location.hash = "home"; }
  else if (fromLink && !data.session) { S.authNote = t("linkOtherBrowser"); location.hash = "login"; }
  await applySession(data.session);
  sb.auth.onAuthStateChange((ev, session) => {
    // パスワードの再設定の途中（確認コードは合ったが、まだ新しいパスワードで入り直していない）は、ログインした扱いにしない
    if (S.recoveryPending && ev !== "SIGNED_OUT") return;
    if (ev === "PASSWORD_RECOVERY") { try { localStorage.removeItem("kohyo.reset"); } catch {} applySession(session).then(() => go("newpw")); return; }
    if (ev === "SIGNED_IN" || ev === "SIGNED_OUT" || ev === "USER_UPDATED") {
      if ((session && session.user.id) !== S.MYID || ev === "SIGNED_OUT") applySession(session);
      else if (ev === "USER_UPDATED" && session) { S.SESSION = session; setMe(session.user); renderAuth(); if (route().v === "me" && !document.querySelector(".modal")) render(); }
    }
    else if (ev === "TOKEN_REFRESHED") S.SESSION = session;
  });
}
boot();
