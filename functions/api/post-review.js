// 先生のレビューを投稿する（AIチェックに通ったものだけを保存）
import { handler, json, fail, readJson, requireUser, db, moderate, str, intIn, isUuid } from "../../server/lib.js";
const GRADES = ["秀", "優", "良", "可", "不可"];

export const onRequestPost = handler(async ({ request, env }) => {
  const user = await requireUser(request, env);
  const b = await readJson(request, 20_000);
  const lang = b.lang === "en" ? "en" : "ja";
  const professorId = b.professorId, course = str(b.course, 60), text = str(b.text, 400);
  const quality = intIn(b.quality, 1, 5), difficulty = intIn(b.difficulty, 1, 5);
  if (!isUuid(professorId) || !course || quality == null || difficulty == null) return fail("invalid");
  const len = [...text].length;
  if (len > 350) return fail("invalid_length");
  // 成績：秀・優・良・可・不可、または点数（0〜100。数字だけで保存）
  const gs = String(b.grade ?? "").trim();
  const grade = GRADES.includes(gs) ? gs : /^(100|[1-9]?\d)$/.test(gs) ? String(+gs) : null;
  const prof = await db(env, `professors?id=eq.${professorId}&status=eq.active&select=id`);
  if (!prof.length) return fail("not_found", 404);
  // 本人確認済みの先生は、自分についてのレビューを書けない（データベースの reviews_self_guard でも止める）
  const self = await db(env, `faculty_verified?professor_id=eq.${professorId}&user_id=eq.${user.id}&select=professor_id`);
  if (self.length) return fail("self_review", 403);
  // 編集：自分のレビューだけ。通報されて運営が確認中のあいだは編集できない（中身を差し替えられないように）
  let before = null;
  if (b.editId) {
    if (!isUuid(b.editId)) return fail("invalid");
    const rows = await db(env, `reviews?id=eq.${b.editId}&user_id=eq.${user.id}&professor_id=eq.${professorId}&select=*`);
    if (!rows.length) return fail("not_found", 404);
    if (rows[0].status !== "published") return fail("locked_hidden", 409);
    const open = await db(env, `reports?kind=eq.review&target_id=eq.${b.editId}&status=eq.open&select=id&limit=1`);
    if (open.length) return fail("locked_reported", 409);
    before = rows[0];
  } else {
    // 同じ先生へのレビューは1アカウントにつき1件まで
    const dup = await db(env, `reviews?user_id=eq.${user.id}&professor_id=eq.${professorId}&select=id`);
    if (dup.length) return fail("duplicate", 409);
  }

  // コメントは任意。書かれているときだけAIで確認する
  if (len) {
    const m = await moderate(env, { context: `a review of a university professor's course "${course}"`, text, maxLen: 350, lang });
    if (m.verdict !== "ok") return json({ ok: false, code: "moderation", check: m });
  }

  const fields = {
    course, quality, difficulty,
    would_take_again: typeof b.again === "boolean" ? b.again : null,
    attendance_required: typeof b.att === "boolean" ? b.att : null,
    grade, body: len ? text : null, ai_checked: true,
  };
  if (before) {
    // 編集前の内容は、管理者だけが見られる記録に残す
    const keep = { course: before.course, quality: before.quality, difficulty: before.difficulty, would_take_again: before.would_take_again, attendance_required: before.attendance_required, grade: before.grade, body: before.body };
    await db(env, "post_edits", { method: "POST", prefer: "return=minimal", body: { kind: "review", target_id: before.id, user_id: user.id, before: keep } });
    await db(env, `reviews?id=eq.${before.id}`, { method: "PATCH", prefer: "return=minimal", body: { ...fields, edited_at: new Date().toISOString() } });
    return json({ ok: true, edited: true });
  }
  await db(env, "reviews", { method: "POST", prefer: "return=minimal", body: { professor_id: professorId, user_id: user.id, ...fields } });
  return json({ ok: true });
});
