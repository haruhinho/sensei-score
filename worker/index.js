// Cloudflare Workers 用の入口。
// /api/... は functions/api/ の処理に回し、それ以外は dist/ の画面ファイルを返す。
import * as postReview from "../functions/api/post-review.js";
import * as postSchool from "../functions/api/post-school.js";
import * as postReply from "../functions/api/post-reply.js";
import * as postExam from "../functions/api/post-exam.js";
import * as deleteExam from "../functions/api/delete-exam.js";
import * as summarize from "../functions/api/summarize.js";
import * as translate from "../functions/api/translate.js";
import * as deleteAccount from "../functions/api/delete-account.js";
import * as claimStart from "../functions/api/claim-start.js";
import * as claimVerify from "../functions/api/claim-verify.js";

const ROUTES = {
  "post-review": postReview, "post-school": postSchool, "post-reply": postReply, "post-exam": postExam,
  "delete-exam": deleteExam, summarize, translate, "delete-account": deleteAccount,
  "claim-start": claimStart, "claim-verify": claimVerify,
};

// 画面に付けるセキュリティのためのヘッダー
//  - 他のサイトの枠（iframe）の中に表示させない（クリックをだます攻撃を防ぐ）
//  - 読み込めるスクリプト・通信先を、このサイト・Supabase・Google Fonts・Google のログインボタンなどに限る
const CSP = [
  "default-src 'self'",
  "script-src 'self' https://accounts.google.com/gsi/client",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style",
  "frame-src https://accounts.google.com/gsi/",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob: https://*.supabase.co",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.pwnedpasswords.com https://accounts.google.com/gsi/",
  "frame-ancestors 'none'", "base-uri 'self'", "object-src 'none'", "form-action 'self'",
].join("; ");
const SEC_HEADERS = {
  "Content-Security-Policy": CSP,
  "X-Frame-Options": "DENY",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
};
function withSecurity(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(SEC_HEADERS)) r.headers.set(k, v);
  return r;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      const mod = ROUTES[url.pathname.slice(5).replace(/\/$/, "")];
      if (!mod) return Response.json({ ok: false, code: "not_found" }, { status: 404 });
      if (request.method !== "POST") return Response.json({ ok: false, code: "method_not_allowed" }, { status: 405 });
      return withSecurity(await mod.onRequestPost({ request, env, waitUntil: p => ctx.waitUntil(p) }));
    }
    return withSecurity(await env.ASSETS.fetch(request));
  },
  // 週に1回：Brevo のキーで送信の記録を読む（メールは送らない）。90日使われないとキーが無効になるのを防ぐ
  async scheduled(event, env, ctx) {
    if (!env.BREVO_API_KEY) return;
    ctx.waitUntil(fetch("https://api.brevo.com/v3/smtp/statistics/aggregatedReport?days=1", {
      headers: { "api-key": env.BREVO_API_KEY, accept: "application/json" },
    }).then(async r => { if (!r.ok) console.error("brevo keepalive failed", r.status, (await r.text()).slice(0, 200)); })
      .catch(e => console.error("brevo keepalive error", e)));
  },
};
