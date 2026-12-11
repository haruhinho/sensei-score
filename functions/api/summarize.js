// 先生へのレビューをAIで3行に要約し、保存する
import { handler, json, fail, readJson, db, askClaude, parseJsonLoose, isUuid } from "../../server/lib.js";

// 要約はレビューが変わったとき（追加・削除・非表示）だけ自動で作り直す。
// 公開中のレビューのID一覧から「署名」を作り、保存済みの署名と同じならAIは呼ばない（誰が何度開いても費用は増えない）
export async function reviewSig(ids) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode([...ids].sort().join(",")));
  return [...new Uint8Array(buf)].slice(0, 12).map(x => x.toString(16).padStart(2, "0")).join("");
}
export const onRequestPost = handler(async ({ request, env }) => {
  const b = await readJson(request, 2_000);
  const lang = b.lang === "en" ? "en" : "ja";
  if (!isUuid(b.professorId)) return fail("invalid");
  const p = await db(env, `professors?id=eq.${b.professorId}&status=eq.active&select=name,name_en,dept`);
  if (!p.length) return fail("not_found", 404);
  const ids = (await db(env, `reviews?professor_id=eq.${b.professorId}&status=eq.published&select=id&limit=5000`)).map(r => r.id);
  // レビューが2件未満になったら、古い要約は消す（要約を表示しない）
  if (ids.length < 2) {
    await db(env, `summaries?professor_id=eq.${b.professorId}`, { method: "DELETE", prefer: "return=minimal" });
    return json({ ok: true, none: true });
  }
  const sig = await reviewSig(ids);
  const old = await db(env, `summaries?professor_id=eq.${b.professorId}&lang=eq.${lang}&select=sig,updated_at`);
  if (old.length && old[0].sig === sig) return json({ ok: true, unchanged: true });
  // 同時に何人も開いたときに何度も作らないよう、作り直しは同じ先生・同じ言語で20秒に1回まで
  if (old.length && Date.now() - new Date(old[0].updated_at).getTime() < 20_000) return json({ ok: true, busy: true });
  const rs = await db(env, `reviews?professor_id=eq.${b.professorId}&status=eq.published&select=course,quality,difficulty,would_take_again,attendance_required,body&order=created_at.desc&limit=60`);
  const total = ids.length;
  const yn = v => (v == null ? "n/a" : v ? "yes" : "no");
  const revText = rs.map(r => `- [${r.course}] quality ${r.quality}/5, difficulty ${r.difficulty}/5, would take again: ${yn(r.would_take_again)}, attendance mandatory: ${yn(r.attendance_required)}. Comment: ${r.body || "(none)"}`).join("\n");
  const prof = p[0];
  const prompt = `You edit a site where university students review their professors. Below are anonymous reviews (in Japanese and/or English) of professor ${prof.name || prof.name_en}${prof.name && prof.name_en ? ` (${prof.name_en})` : ""}, ${prof.dept}.
Summarize what the professor and their courses are like in exactly 3 lines for students deciding whether to enroll.
Rules:
- Write in ${lang === "en" ? "English. Each line is one sentence of at most 18 words." : "Japanese. Each line is one sentence of at most 40 characters."}
- Include both strengths and cautions (workload, difficulty, grading, attendance).
- Do not comment on the professor's personality, appearance or private life.
- Do not add facts that the reviews do not state.
Reply with only this JSON: {"lines":["line 1","line 2","line 3"]}

Reviews:
${revText}`;
  const out = parseJsonLoose(await askClaude(env, prompt, { fast: false, maxTokens: 600 }));
  const lines = out && Array.isArray(out.lines) ? out.lines.filter(l => typeof l === "string" && l.trim()).map(l => l.trim().slice(0, 160)).slice(0, 5) : [];
  if (!lines.length) return fail("ai_bad_output", 502);
  await db(env, "summaries?on_conflict=professor_id,lang", {
    method: "POST", prefer: "resolution=merge-duplicates,return=minimal",
    body: { professor_id: b.professorId, lang, lines, review_count: total, sig, updated_at: new Date().toISOString() },
  });
  return json({ ok: true, lines, count: total });
});
