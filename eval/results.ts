import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Config, Row } from "./ask";

const DIR = path.join(import.meta.dirname, "results");
const file = (config: Config) => path.join(DIR, `${config}.json`);

export function readRows(config: Config): Row[] {
  return existsSync(file(config)) ? JSON.parse(readFileSync(file(config), "utf8")) : [];
}

export function writeRows(config: Config, rows: Row[]): void {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(file(config), JSON.stringify(rows, null, 2) + "\n");
}

/** Người đọc lại câu trả lời và sửa điểm của máy. Khoá là `<cấu hình>/<id câu>`. */
export type Reviews = Record<string, { correct: boolean; why: string }>;

export function readReviews(): Reviews {
  const reviews = path.join(import.meta.dirname, "reviews.json");
  return existsSync(reviews) ? JSON.parse(readFileSync(reviews, "utf8")) : {};
}
