import { ChevronLeft, FileUp } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { post } from "@/lib/api";
import { api, reason } from "../client";
import { leave } from "../nav";
import { useStudy } from "../StudyApp";
import type { Book } from "../types";
import type { Sent } from "../upload";
import { Bar, Head, Icon, primary, Warn } from "../ui";

/** 틀린 곳이 많아도 앞의 몇 개만 */
const SHOWN = 10;

/** 주인만: HTML 책과 문제 파일을 올리고 지운다. 파일의 모양은 docs/STUDY_FILES.md */
export function Upload() {
  const { overview, refresh } = useStudy();
  const [books, setBooks] = useState<Book[]>([]);
  const [now, setNow] = useState<{ name: string; percent: number } | null>(null);
  const [done, setDone] = useState<{ name: string; sent: Sent }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const reload = () => api.shelf().then(setBooks, (e: unknown) => setError(reason(e)));
  useEffect(() => void reload(), []);

  const send = async (files: File[]) => {
    setDone([]);
    setError(null);
    const { sendFile } = await import("../upload");
    for (const file of files) {
      setNow({ name: file.name, percent: 0 });
      const sent = await sendFile(file, (percent) => setNow({ name: file.name, percent })).catch((e: unknown): Sent => ({ ok: false, problems: [reason(e), "도중에 멈췄으면 같은 파일을 다시 올려 주세요."] }));
      setDone((list) => [...list, { name: file.name, sent }]);
    }
    setNow(null);
    await Promise.all([reload(), refresh()]);
  };
  const remove = (path: string, body: object) =>
    post(path, body).then(
      () => Promise.all([reload(), refresh()]),
      (e: unknown) => setError(reason(e)),
    );

  return (
    <main>
      <Head
        back={
          <button type="button" className="ic back" aria-label="뒤로" onClick={leave}>
            <Icon as={ChevronLeft} />
          </button>
        }
        title="책이나 문제 올리기"
      />
      <div className="fit grp">
        <p>읽을 책은 .html, 풀 문제는 .json 파일이에요. 이름이 같은 책과 번호가 같은 문제는 새것으로 바뀌어요.</p>
        <input
          ref={picker}
          type="file"
          hidden
          multiple
          accept=".html,.htm,.json"
          aria-label="올릴 파일"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void send(files);
          }}
        />
        <button type="button" className={primary} disabled={!!now} onClick={() => picker.current!.click()}>
          <Icon as={FileUp} size={20} />
          파일 고르기
        </button>
        {now && (
          <div role="status">
            <small>{now.name} 올리는 중</small>
            <Bar value={now.percent} max={100} />
          </div>
        )}
        {done.map(({ name, sent }, i) =>
          sent.ok ? (
            <p key={i} role="status">
              {sent.text}
            </p>
          ) : (
            <Warn key={i} title={`올리지 못한 파일: ${name}`}>
              {sent.problems.slice(0, SHOWN).map((p, j) => (
                <p key={j}>{p}</p>
              ))}
              {sent.problems.length > SHOWN && <p>그 밖에 {sent.problems.length - SHOWN}곳이 더 있어요.</p>}
            </Warn>
          ),
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      {overview.exams.length + books.length > 0 && (
        <section className="fit grp">
          <h2>올린 것</h2>
          <ul className="list">
            {overview.exams.map((e) => (
              <Row key={e.no} title={e.title} about="문제" warning="문제와 노트, 푼 기록이 모두 지워져요" onDelete={() => remove("study/packs/delete", { exam: e.no })} />
            ))}
            {books.map((b) => (
              <Row key={b.id} title={b.title} about="책" warning="책과 읽던 자리가 지워져요" onDelete={() => remove("study/shelf/edit/delete", { id: b.id })} />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

function Row({ title, about, warning, onDelete }: { title: string; about: string; warning: string; onDelete: () => Promise<unknown> }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <li>
      <div className="it">
        <span className="g">
          <span className="name">{title}</span>
          <small>{asking ? warning : about}</small>
        </span>
        <button type="button" className="chip" disabled={busy} onClick={() => setAsking(!asking)}>
          {asking ? "그만두기" : "지우기"}
        </button>
        {asking && (
          <button
            type="button"
            className="chip"
            disabled={busy}
            aria-label={`${title} 정말 지우기`}
            onClick={() => {
              setBusy(true);
              void onDelete().finally(() => setBusy(false));
            }}
          >
            정말 지우기
          </button>
        )}
      </div>
    </li>
  );
}
