import type { Book } from "./types";

/** HTML 책을 그리는 틀 (DOM과 서버를 모르는 것만) */

/** 책 하나의 글자 수. 안에 넣은 그림도 글자로 센다 */
export const BOOK_MAX = 10_000_000;
/** 한 번에 보내고 받는 글자 수 */
export const PART_CHARS = 200_000;

/**
 * 책은 남이 만든 화면이라 newb와 떼어 놓는다. allow-same-origin을 절대 더하지 않는다:
 * 더하면 책 속 스크립트가 로그인한 사람으로 newb의 API를 부를 수 있다.
 */
export const SANDBOX = "allow-scripts allow-popups allow-popups-to-escape-sandbox";

/** 책 안에서 도는 글: 읽던 자리로 옮기고, 스크롤하면 어디인지 알린다. 틀 밖에서는 책 안을 볼 수 없어 이 길뿐이다 */
function inside(start: { block: number; percent: number }) {
  const box = () => document.scrollingElement ?? document.documentElement;
  const room = () => box().scrollHeight - window.innerHeight;
  const percent = () => (room() > 0 ? Math.min(100, Math.max(0, Math.round((box().scrollTop / room()) * 100))) : 100);
  // 늘 보이는 목차와 머리글은 자리를 재는 데 쓰지 않는다
  const blocks = () => [...document.querySelectorAll("h1,h2,h3,h4,p,li,tr,pre,figure,blockquote,dt,dd")].filter((e) => !e.closest("nav,aside,header"));
  let touched = false;
  let timer: ReturnType<typeof setTimeout>;
  const tell = () => {
    const at = blocks().findIndex((e) => e.getBoundingClientRect().bottom > 8);
    window.parent.postMessage({ shelf: "at", block: Math.max(0, at), percent: percent() }, "*");
  };
  const restore = () => {
    if (touched || (!start.block && !start.percent)) return;
    blocks()[start.block]?.scrollIntoView();
    // 책을 고쳐 다시 올려 문단이 밀렸으면 비율로 맞춘다
    if (Math.abs(percent() - start.percent) > 15) box().scrollTop = (room() * start.percent) / 100;
  };
  for (const kind of ["pointerdown", "wheel", "keydown", "touchstart"]) window.addEventListener(kind, () => (touched = true), { passive: true });
  window.addEventListener(
    "scroll",
    () => {
      clearTimeout(timer);
      timer = setTimeout(tell, 300);
    },
    { passive: true, capture: true },
  );
  document.addEventListener("DOMContentLoaded", restore);
  window.addEventListener("load", restore);
  // 이 틀에서는 #링크가 책이 아니라 newb의 주소로 풀려 직접 옮긴다. 바깥 주소는 새 창으로 연다
  document.addEventListener("click", (e) => {
    const link = (e.target as Element | null)?.closest?.("a[href]");
    if (!link || e.defaultPrevented) return;
    e.preventDefault();
    const href = link.getAttribute("href")!;
    if (/^https?:/i.test(href)) return void window.open(href, "_blank", "noopener");
    if (!href.startsWith("#")) return;
    const id = decodeURIComponent(href.slice(1));
    const target = id ? (document.getElementById(id) ?? document.getElementsByName(id)[0]) : document.body;
    target?.scrollIntoView();
  });
}

/** 책의 글자에 위의 글을 끼운다. doctype보다 앞에 두면 모양이 달라지므로 head 안에 넣는다 */
export function framed(html: string, { block, percent }: Pick<Book, "block" | "percent">) {
  const script = `<script>(${inside})(${JSON.stringify({ block, percent })})</script>`;
  for (const place of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const found = place.exec(html);
    if (found) return html.slice(0, found.index + found[0].length) + script + html.slice(found.index + found[0].length);
  }
  return `<!doctype html>${script}${html}`;
}

/** 책 이름: <title>이 없으면 파일 이름 */
export function titleOf(html: string, file: string) {
  const title = /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
  return (title || file.replace(/\.html?$/i, "")).slice(0, 200);
}

/** 한글 파일은 옛 문자표(EUC-KR)로 저장된 것도 있다 */
export function decode(bytes: Uint8Array) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("euc-kr").decode(bytes);
  }
}

/** 나눠 보낼 조각. 이모지처럼 두 칸짜리 글자의 가운데서 나누지 않는다 */
export function pieces(text: string) {
  const result: string[] = [];
  for (let at = 0; at < text.length; ) {
    const piece = text.slice(at, at + PART_CHARS).replace(/(?<=[^])[\uD800-\uDBFF]$/, "");
    result.push(piece);
    at += piece.length;
  }
  return result;
}
