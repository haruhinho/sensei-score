// 教員の本人確認：メールで届いた6桁のコードを確かめ、合っていれば申請を「メール確認済み」にする
import { handler, json, fail, readJson, requireUser, db, isUuid } from "../../server/lib.js";
import { codeHash } from "./claim-start.js";

const MAX_TRIES = 5;

export const onRequestPost = handler(async ({ request, env }) => {
  const user = await requireUser(request, env);
  const b = await readJson(request, 1_000);
  const code = String(b.code || "").replace(/\D/g, "");
  if (!isUuid(b.claimId) || code.length !== 6) return fail("code_wrong");
  const [claim] = await db(env, `faculty_claims?id=eq.${b.claimId}&user_id=eq.${user.id}&status=eq.pending&select=id,email_verified_at`);
  if (!claim) return fail("not_found", 404);
  if (claim.email_verified_at) return json({ ok: true });
  const [row] = await db(env, `faculty_email_codes?claim_id=eq.${claim.id}&select=*`);
  if (!row || new Date(row.expires_at) < new Date()) return fail("code_expired");
  if (row.tries >= MAX_TRIES) return fail("too_many_tries", 429);
  if ((await codeHash(env, claim.id, code)) !== row.code_hash) {
    // 失敗の回数を先に数えてから答える（何度も試して当てられないように）
    await db(env, `faculty_email_codes?claim_id=eq.${claim.id}`, { method: "PATCH", prefer: "return=minimal", body: { tries: row.tries + 1 } });
    return row.tries + 1 >= MAX_TRIES ? fail("too_many_tries", 429) : fail("code_wrong", 400, { left: MAX_TRIES - row.tries - 1 });
  }
  await db(env, `faculty_claims?id=eq.${claim.id}`, { method: "PATCH", prefer: "return=minimal", body: { email_verified_at: new Date().toISOString() } });
  await db(env, `faculty_email_codes?claim_id=eq.${claim.id}`, { method: "DELETE", prefer: "return=minimal" });
  return json({ ok: true });
});
