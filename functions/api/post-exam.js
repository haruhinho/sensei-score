// 過去問・資料を共有する（写真・PDF・Office のファイルは非公開の保存場所に置き、ログインした人だけが見られる）
import { handler, json, fail, readJson, requireUser, db, storage, moderate, str, intIn, isUuid } from "../../server/lib.js";
import { EXAM_TYPES, EXAM_MAX_FILES, EXAM_MAX_IMAGE, EXAM_MAX_DOC, EXAM_MAX_TOTAL, looksLike } from "../../server/exam-files.js";
const TERMS = ["前期", "後期", "通年", "集中"], KINDS = ["期末試験", "中間試験", "小テスト", "レポート課題", "その他"];

export const onRequestPost = handler(async ({ request, env }) => {
  const user = await requireUser(request, env);
  const b = await readJson(request, 22_000_000);
  const lang = b.lang === "en" ? "en" : "ja";
  const course = str(b.course, 60), memo = str(b.memo, 300), year = intIn(b.year, 2000, 2100);
  // 種類が「その他」のときは、どんな資料かの短い説明が必要
  const kindNote = b.kind === "その他" ? str(b.kindNote, 30) : "";
  if (b.kind === "その他" && !kindNote) return fail("invalid");
  if (!isUuid(b.professorId) || !course || year == null || !TERMS.includes(b.term) || !KINDS.includes(b.kind)) return fail("invalid");
  // 編集：自分の共有だけ。ファイルは変えられない（授業名・年度・学期・種類・メモだけ）。通報されて確認中のあいだは編集できない
  if (b.editId) {
    if (!isUuid(b.editId)) return fail("invalid");
    const rows = await db(env, `exams?id=eq.${b.editId}&user_id=eq.${user.id}&select=*`);
    if (!rows.length) return fail("not_found", 404);
    const ex = rows[0];
    if (ex.status !== "published") return fail("locked_hidden", 409);
    if ((await db(env, `reports?kind=eq.exam&target_id=eq.${b.editId}&status=eq.open&select=id&limit=1`)).length) return fail("locked_reported", 409);
    if (memo || kindNote) {
      const m = await moderate(env, { context: "notes attached to a shared past exam", text: [kindNote, memo].filter(Boolean).join("\n"), maxLen: 340, lang, loose: true });
      if (m.verdict !== "ok") return json({ ok: false, code: "moderation", check: m });
    }
    await db(env, "post_edits", { method: "POST", prefer: "return=minimal", body: { kind: "exam", target_id: ex.id, user_id: user.id, before: { course: ex.course, year: ex.year, term: ex.term, kind: ex.kind, kind_note: ex.kind_note, memo: ex.memo } } });
    await db(env, `exams?id=eq.${ex.id}`, { method: "PATCH", prefer: "return=minimal", body: { course, year, term: b.term, kind: b.kind, kind_note: kindNote || null, memo: memo || null, edited_at: new Date().toISOString() } });
    return json({ ok: true, edited: true });
  }
  // 古い画面からの送信（写真だけ）にも対応する
  const raw = Array.isArray(b.files) ? b.files : Array.isArray(b.images) ? b.images.map(d => ({ ext: "jpg", name: "", data: typeof d === "string" ? d.replace(/^data:image\/jpeg;base64,/, "") : "" })) : [];
  if (raw.length < 1 || raw.length > EXAM_MAX_FILES) return fail("invalid_images");
  const bins = [], meta = []; let total = 0;
  for (const f of raw) {
    const ext = f && typeof f.ext === "string" ? f.ext.toLowerCase() : "";
    if (!EXAM_TYPES[ext] || typeof f.data !== "string") return fail("invalid_file");
    let bin;
    try { bin = Uint8Array.from(atob(f.data), c => c.charCodeAt(0)); } catch { return fail("invalid_file"); }
    if (bin.length > (ext === "jpg" ? EXAM_MAX_IMAGE : EXAM_MAX_DOC)) return fail("file_too_large");
    if (!looksLike(ext, bin)) return fail("invalid_file");
    total += bin.length; if (total > EXAM_MAX_TOTAL) return fail("file_too_large");
    // 元のファイル名は表示とダウンロードのためだけに残す（パスには使わない）
    const name = str(String(f.name || "").replace(/[\\/\u0000-\u001f]/g, "").normalize("NFC"), 100);
    bins.push(bin); meta.push({ e: ext, n: name, s: bin.length });
  }
  const prof = await db(env, `professors?id=eq.${b.professorId}&status=eq.active&select=id`);
  if (!prof.length) return fail("not_found", 404);
  if (memo || kindNote) {
    const m = await moderate(env, { context: "notes attached to a shared past exam", text: [kindNote, memo].filter(Boolean).join("\n"), maxLen: 340, lang, loose: true });
    if (m.verdict !== "ok") return json({ ok: false, code: "moderation", check: m });
  }
  const id = crypto.randomUUID();
  const written = [];
  try {
    for (let i = 0; i < bins.length; i++) {
      const ext = meta[i].e;
      await storage(env, `object/exams/${id}/${i}.${ext}`, { method: "POST", body: bins[i], contentType: EXAM_TYPES[ext] });
      written.push(`${id}/${i}.${ext}`);
    }
    await db(env, "exams", {
      method: "POST", prefer: "return=minimal",
      body: { id, professor_id: b.professorId, user_id: user.id, course, year, term: b.term, kind: b.kind, pages: bins.length, files: meta, kind_note: kindNote || null, memo: memo || null },
    });
  } catch (e) {
    if (written.length) await storage(env, "object/exams", { method: "DELETE", body: JSON.stringify({ prefixes: written }), contentType: "application/json" }).catch(() => {});
    throw e;
  }
  return json({ ok: true, id });
});
