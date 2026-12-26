"use client";

import { post } from "@/lib/api";
import { checkPack, type PackFile } from "./pack";
import { BOOK_MAX, decode, pieces, titleOf } from "./shelf";

/** 자료 올리기. zod가 들어 있어 올리기 화면에서만 불러온다 */

export type Sent = { ok: true; text: string } | { ok: false; problems: string[] };
type Tell = (percent: number) => void;

export async function sendFile(file: File, tell: Tell): Promise<Sent> {
  const kind = /\.(html?|json)$/i.exec(file.name)?.[1].toLowerCase();
  if (!kind) return { ok: false, problems: [".html이나 .json 파일만 올릴 수 있어요"] };
  if (file.size > BOOK_MAX * 3) return { ok: false, problems: ["파일이 너무 커요"] };
  const text = decode(new Uint8Array(await file.arrayBuffer())).replace(/^\uFEFF/, "");
  if (!text.trim()) return { ok: false, problems: ["빈 파일이에요"] };
  if (kind !== "json") return sendBook(file.name, text, tell);
  const checked = checkPack(text);
  return checked.ok ? sendPack(checked.pack, tell) : checked;
}

async function sendBook(name: string, html: string, tell: Tell): Promise<Sent> {
  if (html.length > BOOK_MAX) return { ok: false, problems: [`책이 너무 커요. ${BOOK_MAX / 1_000_000}MB까지 올릴 수 있어요. 안에 넣은 그림을 줄여 주세요.`] };
  const id = crypto.randomUUID();
  const parts = pieces(html);
  for (const [part, text] of parts.entries()) {
    await post("study/shelf/edit/part", { id, part, text });
    tell(Math.round(((part + 1) / (parts.length + 1)) * 100));
  }
  const title = titleOf(html, name);
  await post("study/shelf/edit/book", { id, title, parts: parts.length });
  return { ok: true, text: `책을 올렸어요: ${title}` };
}

/** 한 번에 보내는 문제 수 (서버의 요청당 CPU 한도) */
const AT_ONCE = 10;

async function sendPack({ exam: title, subjects }: PackFile, tell: Tell): Promise<Sent> {
  const { exam } = await post<{ exam: number }>("study/packs", { exam: title, subjects: subjects.map((s) => ({ ...s, chapters: s.chapters.map(({ no, title }) => ({ no, title })) })) });
  const jobs: [path: string, body: object][] = [];
  let [questions, notes] = [0, 0];
  for (const s of subjects)
    for (const c of s.chapters) {
      const at = { exam, subject: s.no, chapter: c.no };
      for (let i = 0; i < c.questions.length; i += AT_ONCE) jobs.push(["study/packs/questions", { ...at, questions: c.questions.slice(i, i + AT_ONCE) }]);
      if (c.note) jobs.push(["study/packs/note", { ...at, note: c.note }]);
      questions += c.questions.length;
      if (c.note) notes++;
    }
  for (const [i, [path, body]] of jobs.entries()) {
    await post(path, body);
    tell(Math.round(((i + 1) / jobs.length) * 100));
  }
  return { ok: true, text: `${title}: 문제 ${questions}개${notes ? `와 노트 ${notes}개` : ""}를 넣었어요` };
}
