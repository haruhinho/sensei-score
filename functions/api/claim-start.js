// 教員の本人確認：申請を作り、申請したメールアドレスに6桁の確認コードを送る（再送にも使う）
import { handler, json, fail, readJson, requireUser, db, str, isUuid, sendMail, sha256hex, isFreeMail } from "../../server/lib.js";

const CODE_MIN = 15;             // コードの有効期限（分）
const GAP_SEC = 60;              // 同じ人が続けて送れる間隔
const PER_USER_DAY = 6, PER_EMAIL_DAY = 5;

export const pepper = env => env.CODE_PEPPER || env.SUPABASE_SERVICE_ROLE_KEY;
export const codeHash = (env, claimId, code) => sha256hex(`${claimId}:${code}:${pepper(env)}`);

export const onRequestPost = handler(async ({ request, env }) => {
  const user = await requireUser(request, env);
  const b = await readJson(request, 4_000);
  const lang = b.lang === "en" ? "en" : "ja";
  let claim, draft;

  if (b.resend) {
    // 再送：自分の、まだメールを確認していない申請だけ
    if (!isUuid(b.claimId)) return fail("invalid");
    const rows = await db(env, `faculty_claims?id=eq.${b.claimId}&user_id=eq.${user.id}&status=eq.pending&select=*`);
    if (!rows.length || rows[0].email_verified_at) return fail("not_found", 404);
    claim = rows[0];
  } else {
    const uni = str(b.universityId, 40), pid = b.professorId, email = str(b.email, 120).toLowerCase(), title = str(b.title, 40);
    if (!/^[\w-]{1,40}$/.test(uni) || !isUuid(pid)) return fail("invalid");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("invalid_email");
    if (isFreeMail(email)) return fail("free_mail");
    const prof = await db(env, `professors?id=eq.${pid}&university_id=eq.${encodeURIComponent(uni)}&select=id`);
    if (!prof.length) return fail("not_found", 404);
    if ((await db(env, `faculty_verified?professor_id=eq.${pid}&select=professor_id`)).length) return fail("already_verified", 409);
    const mine = await db(env, `faculty_claims?user_id=eq.${user.id}&status=neq.rejected&select=id,status,email_verified_at`);
    if (mine.some(c => c.status === "approved")) return fail("already_verified", 409);
    if (mine.some(c => c.status === "pending" && c.email_verified_at)) return fail("claim_pending", 409);
    if ((await db(env, `faculty_claims?email=ilike.${encodeURIComponent(email)}&status=eq.approved&select=id`)).length) return fail("email_used", 409);
    // まだメールを確認していない前の申請は取り下げて、新しく作り直す
    const stale = mine.filter(c => c.status === "pending" && !c.email_verified_at).map(c => c.id);
    if (stale.length) await db(env, `faculty_claims?id=in.(${stale.join(",")})`, { method: "DELETE", prefer: "return=minimal" });
    claim = null;
    draft = { user_id: user.id, university_id: uni, professor_id: pid, email, title: title || null, status: "pending" };
  }

  // 送りすぎを防ぐ
  const email = claim ? claim.email : draft.email;
  const day = new Date(Date.now() - 864e5).toISOString(), gap = new Date(Date.now() - GAP_SEC * 1000).toISOString();
  const byUser = await db(env, `faculty_code_log?user_id=eq.${user.id}&sent_at=gt.${day}&select=sent_at&order=sent_at.desc`);
  if (byUser.length && new Date(byUser[0].sent_at) > new Date(gap)) return fail("too_soon", 429);
  if (byUser.length >= PER_USER_DAY) return fail("rate_limited", 429);
  const byEmail = await db(env, `faculty_code_log?email=eq.${encodeURIComponent(email)}&sent_at=gt.${day}&select=id`);
  if (byEmail.length >= PER_EMAIL_DAY) return fail("rate_limited", 429);

  if (!claim) claim = (await db(env, "faculty_claims", { method: "POST", prefer: "return=representation", body: draft }))[0];

  const n = new Uint32Array(1); crypto.getRandomValues(n);
  const code = String(n[0] % 1_000_000).padStart(6, "0");
  await db(env, "faculty_email_codes?on_conflict=claim_id", {
    method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
    body: { claim_id: claim.id, code_hash: await codeHash(env, claim.id, code), expires_at: new Date(Date.now() + CODE_MIN * 60e3).toISOString(), tries: 0, sent_at: new Date().toISOString() },
  });

  const [p] = await db(env, `professors?id=eq.${claim.professor_id}&select=name,name_en`);
  const [u] = await db(env, `universities?id=eq.${encodeURIComponent(claim.university_id)}&select=name,name_en`);
  const ja = `Sensei 評価で、このメールアドレスを使った教員の本人確認の申請がありました。

申請されたページ：${p?.name || ""}（${u?.name || ""}）
確認コード：${code}

画面にこの6桁のコードを入力すると、メールアドレスの確認が完了します。コードの有効期限は${CODE_MIN}分です。
コードは誰にも教えないでください。運営からコードを聞くことはありません。

心当たりがない場合は、このメールを無視してください。コードが入力されなければ、申請は承認されません。`;
  const en = `Someone requested professor verification on Sensei Score using this email address.

Page: ${p?.name_en || p?.name || ""} (${u?.name_en || u?.name || ""})
Verification code: ${code}

Enter this 6-digit code on the site to confirm your email. It expires in ${CODE_MIN} minutes.
Never share this code. The site team will never ask you for it.

If this wasn't you, ignore this email. Without the code, the request cannot be approved.`;
  try {
    await sendMail(env, {
      to: email,
      subject: lang === "en" ? "[Sensei Score] Your verification code" : "【Sensei 評価】本人確認の確認コード",
      text: lang === "en" ? en + "\n\n----\n\n" + ja : ja + "\n\n----\n\n" + en,
    });
  } catch (e) {
    if (!b.resend) await db(env, `faculty_claims?id=eq.${claim.id}`, { method: "DELETE", prefer: "return=minimal" }).catch(() => {});
    throw e;
  }
  await db(env, "faculty_code_log", { method: "POST", prefer: "return=minimal", body: { user_id: user.id, email } });
  return json({ ok: true, claimId: claim.id, email, minutes: CODE_MIN });
});
