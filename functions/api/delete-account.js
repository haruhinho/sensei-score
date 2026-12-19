// 退会する（希望すれば投稿もすべて削除）
import { handler, json, fail, readJson, requireUser, db, storage } from "../../server/lib.js";
import { examPaths } from "../../server/exam-files.js";

export const onRequestPost = handler(async ({ request, env }) => {
  const user = await requireUser(request, env);
  // 本人確認：直前（10分以内）にパスワードまたは確認コードでログインし直したときだけ退会できる。
  // （ログインしたままのパソコンを他人が使った場合などに、勝手に退会させられないように）
  // トークンの署名は requireUser（Supabase に問い合わせ）で確かめ済みなので、ここでは中身の時刻だけを見る
  const token = (request.headers.get("authorization") || "").slice(7);
  let authAt = 0;
  try {
    const p = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    authAt = Math.max(0, ...(Array.isArray(p.amr) ? p.amr : []).map(a => Number(a && a.timestamp) || 0));
  } catch {}
  if (!authAt || Date.now() / 1000 - authAt > 600) return fail("reauth_required", 403);
  const b = await readJson(request, 1_000);
  const uid = user.id;
  if (b.deletePosts === true) {
    const ex = await db(env, `exams?user_id=eq.${uid}&select=id,pages,files`);
    for (const e of ex) {
      const prefixes = examPaths(e.id, e);
      await storage(env, "object/exams", { method: "DELETE", body: JSON.stringify({ prefixes }), contentType: "application/json" }).catch(() => {});
    }
    for (const t of ["replies", "reviews", "school_ratings", "exams"]) await db(env, `${t}?user_id=eq.${uid}`, { method: "DELETE", prefer: "return=minimal" });
  }
  // 返信は先生本人のものなので、退会時は常に削除する
  await db(env, `replies?user_id=eq.${uid}`, { method: "DELETE", prefer: "return=minimal" });
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  const headers = { apikey: key };
  if (key.startsWith("eyJ")) headers.Authorization = "Bearer " + key;
  const r = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/users/${uid}`, { method: "DELETE", headers });
  if (!r.ok) { console.error("delete user failed", r.status, await r.text()); return json({ ok: false, code: "delete_failed" }, 500); }
  return json({ ok: true });
});
