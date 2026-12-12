/**
 * 공부 자료(JSON)를 D1에 넣을 SQL로 바꾼다. 자료와 결과는 책 내용이라 저장소 밖에 둔다.
 *
 *   node tools/study/build-sql.mjs <app.json> <결과 폴더> [과목-단원 또는 과목 …]   (뒤를 적으면 그 단원의 문제와 노트만)
 *   npx wrangler d1 execute newb --local --file <결과 폴더>/study.sql
 *   npx wrangler d1 execute newb --local --json --command "$(cat <결과 폴더>/study-check.sql)"   → 모든 줄의 ok가 1이어야 한다
 *   (실제 DB는 --local 대신 --remote. --remote에서 --file로 돌리면 결과가 나오지 않으므로 확인은 --command로)
 *
 * app.json: { subjects, chapters, questions, notes: { "6-6": Note } } (모양은 src/modules/study/types.ts)
 * 같은 파일을 여러 번 넣어도 결과가 같다. 푼 기록·즐겨찾기·주석은 건드리지 않는다.
 */
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [input, out, ...only] = process.argv.slice(2);
if (!input || !out) throw new Error("쓰는 법: node tools/study/build-sql.mjs <app.json> <결과 폴더>");
const data = JSON.parse(readFileSync(input, "utf8"));
/** 한 부분만 바꿀 때: 나머지 문제·노트와 과목·단원 목록은 건드리지 않는다 */
const part = only.length > 0;
if (part) {
  const within = (subject, chapter) => only.includes(`${subject}`) || only.includes(`${subject}-${chapter}`);
  data.subjects = data.chapters = [];
  data.questions = data.questions.filter((q) => within(q.subject, q.chapter));
  data.notes = Object.fromEntries(Object.entries(data.notes).filter(([key]) => within(...key.split("-"))));
  if (!data.questions.length) throw new Error(`문제가 없는 단원: ${only.join(" ")}`);
}

const literal = (v) => (v === null || v === undefined ? "null" : typeof v === "number" ? String(v) : `'${(typeof v === "string" ? v : JSON.stringify(v)).replaceAll("'", "''")}'`);

/** 바뀐 줄만 쓴다 (하루 쓰기 한도) */
function upsert(table, keys, row) {
  const columns = Object.keys(row);
  const rest = columns.filter((c) => !keys.includes(c));
  return (
    `insert into ${table} (${columns.join(", ")}) values (${columns.map((c) => literal(row[c])).join(", ")})` +
    ` on conflict (${keys.join(", ")}) do update set ${rest.map((c) => `${c} = excluded.${c}`).join(", ")}` +
    ` where ${rest.map((c) => `${c} is not excluded.${c}`).join(" or ")};`
  );
}

const notes = Object.entries(data.notes).map(([key, body]) => {
  const [subject, chapter] = key.split("-").map(Number);
  return { subject, chapter, body };
});
const tables = [
  ["study_subjects", ["id"], data.subjects.map(({ id, period, title }) => ({ id, period, title }))],
  ["study_chapters", ["subject", "no"], data.chapters.map(({ subject, no, title }) => ({ subject, no, title }))],
  [
    "study_questions",
    ["id"],
    data.questions.map(({ id, subject, chapter, freq, rate, stem, box, choices, answer, explanation, detail, notices }) => {
      if (!/^\d{2}-\d{2}-\d{2}$/.test(id) || !(answer >= 0 && answer < choices.length)) throw new Error(`문제 모양이 틀림: ${id}`);
      return { id, subject, chapter, freq, rate, stem, box, choices, answer, explanation, detail, notices };
    }),
  ],
  ["study_notes", ["subject", "chapter"], notes],
];

const statements = tables.flatMap(([table, keys, rows]) => rows.map((row) => upsert(table, keys, row)));
// D1은 문장 하나가 100KB까지
const long = statements.filter((s) => Buffer.byteLength(s) > 90_000);
if (long.length) throw new Error(`너무 긴 문장 ${long.length}개: ${long[0].slice(0, 80)}`);

/** 확인: 표마다 줄 수, 그리고 표본 문제의 글자가 그대로 들어갔는지 */
const check = (name, actual, expected) => `select ${literal(name)} name, ${actual} actual, ${literal(expected)} expected, ${actual} = ${literal(expected)} ok`;
const sample = data.questions.filter((_, i) => i % Math.ceil(data.questions.length / 20) === 0);
const size = (q) => [...(q.stem + (q.box ?? "") + JSON.stringify(q.choices) + q.explanation)].length;
const letters = (v) => [...JSON.stringify(v)].length;
const partChecks = [
  ...data.questions.map((q) => check(`${q.id} 정답·글자·해설`, `(select answer || ' ' || length(stem || coalesce(box, '') || choices || explanation) || ' ' || coalesce(length(detail), 0) from study_questions where id = ${literal(q.id)})`, `${q.answer} ${size(q)} ${q.detail ? letters(q.detail) : 0}`)),
  ...notes.map((n) => check(`노트 ${n.subject}-${n.chapter}`, `(select length(body) from study_notes where subject = ${n.subject} and chapter = ${n.chapter})`, letters(n.body))),
];
const checks = part ? partChecks : [
  ...tables.map(([table, , rows]) => check(table, `(select count(*) from ${table})`, rows.length)),
  check("자세한 해설", "(select count(detail) from study_questions)", data.questions.filter((q) => q.detail).length),
  check("책 오류·메모", "(select sum(json_array_length(notices)) from study_questions)", data.questions.reduce((n, q) => n + q.notices.length, 0)),
  check("단원이 없는 문제", "(select count(*) from study_questions q left join study_chapters c on c.subject = q.subject and c.no = q.chapter where c.no is null)", 0),
  ...sample.map((q) => check(`${q.id} 정답과 글자 수`, `(select answer || ' ' || length(stem || coalesce(box, '') || choices || explanation) from study_questions where id = ${literal(q.id)})`, `${q.answer} ${size(q)}`)),
];

mkdirSync(out, { recursive: true });
const sql = statements.join("\n") + "\n";
writeFileSync(join(out, "study.sql"), sql);
// D1은 union all을 몇 개까지만 이어 준다 → 한 줄씩 따로
writeFileSync(join(out, "study-check.sql"), checks.join(";\n") + ";\n");
console.log(`study.sql: 문장 ${statements.length}개, ${(Buffer.byteLength(sql) / 1e6).toFixed(1)}MB, sha256 ${createHash("sha256").update(sql).digest("hex").slice(0, 12)}`);
console.log(`study-check.sql: 확인 ${checks.length}개`);
