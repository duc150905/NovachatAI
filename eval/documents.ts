import { readFileSync } from "node:fs";
import path from "node:path";
import { extractText, getDocumentProxy } from "unpdf";
import { DOCX_MEDIA_TYPE } from "@/lib/attachment-bytes";
import { extractDocxText } from "@/lib/docx-text";
import type { Question } from "./grade";

export const DOCUMENTS: Record<string, { mediaType: string; printedOffset: number }> = {
  // Công báo đánh số từ 3: trang 1 của tệp in số 3.
  "bo-luat-lao-dong-2019.pdf": { mediaType: "application/pdf", printedOffset: 2 },
  "so-tay-khach-san.pdf": { mediaType: "application/pdf", printedOffset: 0 },
  "so-tay-novachat.docx": { mediaType: DOCX_MEDIA_TYPE, printedOffset: 0 },
  "noi-quy-ngan.txt": { mediaType: "text/plain", printedOffset: 0 },
};

export function readDocument(name: string): Buffer {
  return readFileSync(path.join(import.meta.dirname, "docs", name));
}

export function readQuestions(): Question[] {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, "questions.json"), "utf8"));
}

/** Chữ của CẢ tài liệu, không cắt: mỗi phần tử một trang, tệp không có trang thì một phần tử. */
export async function documentPages(name: string): Promise<string[]> {
  const data = readDocument(name);
  const { mediaType } = DOCUMENTS[name];
  if (mediaType === "application/pdf") {
    return (await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: false })).text;
  }
  if (mediaType === DOCX_MEDIA_TYPE) return [(await extractDocxText(data)) ?? ""];
  return [data.toString("utf8")];
}
