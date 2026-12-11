// 過去問・資料のファイルの種類（写真・PDF・Word・PowerPoint・Excel）と、中身の先頭を見て本物か確かめる
export const EXAM_TYPES = {
  jpg: "image/jpeg",
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  doc: "application/msword",
  ppt: "application/vnd.ms-powerpoint",
  xls: "application/vnd.ms-excel",
};
export const EXAM_MAX_FILES = 5;
export const EXAM_MAX_IMAGE = 500_000;       // 写真は端末で縮めてから送る
export const EXAM_MAX_DOC = 8_000_000;       // PDFや Office のファイルは 1件 8MB まで
export const EXAM_MAX_TOTAL = 16_000_000;    // 1回の共有で合わせて 16MB まで

const starts = (b, sig) => sig.every((v, i) => b[i] === v);
export function looksLike(ext, b) {
  if (ext === "jpg") return starts(b, [0xff, 0xd8, 0xff]);
  if (ext === "pdf") return starts(b, [0x25, 0x50, 0x44, 0x46]);                         // %PDF
  if (ext === "docx" || ext === "pptx" || ext === "xlsx") return starts(b, [0x50, 0x4b, 0x03, 0x04]); // zip
  if (ext === "doc" || ext === "ppt" || ext === "xls") return starts(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  return false;
}
// 保存場所の名前。古い共有（files がないもの）は写真だけ
export const examPaths = (id, row) => Array.isArray(row.files) && row.files.length
  ? row.files.map((f, i) => `${id}/${i}.${f.e}`)
  : Array.from({ length: row.pages || 0 }, (_, i) => `${id}/${i}.jpg`);
