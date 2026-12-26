import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, reason } from "../client";
import { leave } from "../nav";
import { framed, SANDBOX } from "../shelf";
import { useStudy } from "../StudyApp";
import type { Book } from "../types";
import { Failed, Head, Icon, secondary } from "../ui";

type Place = Pick<Book, "block" | "percent">;
/** 이 화면에서 읽은 자리. 서버에 적히기 전에 책장으로 돌아와도 맞게 */
const places = new Map<string, Place>();
const load = () => api.shelf().then((books) => books.map((b) => ({ ...b, ...places.get(b.id) })));

export function Books() {
  const { who } = useStudy();
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let stale = false;
    load().then(
      (found) => !stale && (setBooks(found), setError(null)),
      (e: unknown) => !stale && setError(reason(e)),
    );
    return () => void (stale = true);
  }, [attempt]);
  return (
    <main>
      <Head
        back={
          <button type="button" className="ic back" aria-label="뒤로" onClick={leave}>
            <Icon as={ChevronLeft} />
          </button>
        }
        title="책"
      />
      <div className="fit grp">
        {error && <Failed message={error} onRetry={() => setAttempt(attempt + 1)} />}
        {books && !books.length && <p className="tag">아직 책이 없어요.</p>}
        {books && books.length > 0 && (
          <ul className="list">
            {books.map((b) => (
              <li key={b.id}>
                <a href={`#book-${b.id}`}>
                  <span className="g">
                    <span className="name">{b.title}</span>
                    <small>{b.percent ? (b.percent > 98 ? "다 읽었어요" : `${b.percent}% 읽었어요`) : "아직 안 읽었어요"}</small>
                  </span>
                  <Icon as={ChevronRight} size={20} />
                </a>
              </li>
            ))}
          </ul>
        )}
        {who === "owner" && (
          <a className={secondary} href="#upload">
            책이나 문제 올리기
          </a>
        )}
      </div>
    </main>
  );
}

/** 읽던 자리를 이만큼마다 한 번 보낸다 */
const SAVE_MS = 3000;
/** 조각을 한꺼번에 받는 수 */
const AT_ONCE = 4;

async function readAll(book: Book) {
  const texts: string[] = [];
  for (let at = 0; at < book.parts; at += AT_ONCE) texts.push(...(await Promise.all(Array.from({ length: Math.min(AT_ONCE, book.parts - at) }, (_, i) => api.bookPart(book.id, at + i)))));
  return texts.join("");
}

export function BookView({ id }: { id: string }) {
  const [opened, setOpened] = useState<{ book: Book; html: string } | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    let stale = false;
    const open = async () => {
      const book = (await load()).find((b) => b.id === id);
      if (!book) return void (!stale && setError("없는 책이에요. 지웠거나 새로 올린 책이면 책장에서 다시 열어 주세요."));
      const html = await readAll(book);
      if (stale) return;
      setError(null);
      setPercent(book.percent);
      setOpened({ book, html });
    };
    open().catch((e: unknown) => !stale && setError(reason(e)));
    return () => void (stale = true);
  }, [id, attempt]);

  useEffect(() => {
    let waiting: Place | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const save = () => {
      clearTimeout(timer);
      timer = undefined;
      // 못 보내도 읽는 데는 지장이 없다. 다음에 넘길 때 다시 보낸다
      if (waiting) api.bookPlace({ id, ...waiting }).catch(() => {});
      waiting = null;
    };
    const heard = (e: MessageEvent) => {
      if (!frame.current || e.source !== frame.current.contentWindow || e.data?.shelf !== "at") return;
      // 책 속 스크립트도 보낼 수 있는 값이라 숫자인지 본다
      const { block, percent } = e.data as Place;
      if (!Number.isInteger(block) || !Number.isInteger(percent) || block < 0 || percent < 0 || percent > 100) return;
      waiting = { block, percent };
      places.set(id, waiting);
      setPercent(percent);
      timer ??= setTimeout(save, SAVE_MS);
    };
    const hidden = () => document.visibilityState === "hidden" && save();
    window.addEventListener("message", heard);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      save();
      window.removeEventListener("message", heard);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [id]);

  const html = useMemo(() => opened && framed(opened.html, opened.book), [opened]);
  return (
    <>
      <div className="top">
        <button type="button" className="ic" aria-label="책장으로" onClick={leave}>
          <Icon as={ChevronLeft} />
        </button>
        <h1 className="name text-[17px]!" tabIndex={-1}>
          {opened?.book.title ?? "책"}
        </h1>
        <small>{percent !== null && `${percent}%`}</small>
      </div>
      {html ? (
        <iframe ref={frame} className="book" title={opened!.book.title} sandbox={SANDBOX} srcDoc={html} />
      ) : (
        <main aria-busy={!error}>{error ? <Failed message={error} onRetry={() => setAttempt(attempt + 1)} /> : <p className="tag">책을 펴는 중</p>}</main>
      )}
    </>
  );
}
