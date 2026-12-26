import type { Item } from "@/lib/types";
import * as v from "@/worker/validation";
import type { Ctx, SessionUser } from "./context";
import { HttpError } from "./http";
import { BeeperError } from "./beeper";
import * as alerts from "./services/alerts";
import * as auth from "./services/auth";
import * as items from "./services/items";
import * as kakao from "./services/kakao";
import { askDraft } from "./services/drafts";
import { keepWiki, undoKept } from "./services/wikiTalk";
import { readRooms } from "./services/kakaoRead";
import * as memos from "./services/memos";
import * as notes from "./services/notes";
import { saveSettings } from "./services/settings";
import * as sources from "./services/sources";
import * as wiki from "./services/wiki";
import { organizeSource } from "./services/wikiJobs";
import * as workLog from "./services/workLog";

/**
 * 화면의 저장·삭제 (POST /api/rpc/<이름>, 본문은 인자 배열).
 * 예전 서버 액션과 이름·인자가 같다. 로그인 확인은 부르기 전에 끝나 있고, 들어온 값은 여기서 모두 검증한다.
 */
type Handler = (c: Ctx, args: unknown[], user: SessionUser) => Promise<unknown>;

const handlers: Record<string, Handler> = {
  saveItem: (c, [item]) => items.saveItem(c.db, v.ItemInput.parse(item) as Item),
  deleteItem: (c, [id]) => items.deleteItem(c.db, v.Id.parse(id)),
  addTag: (c, [tag]) => items.addTag(c.db, v.TagInput.parse(tag)),
  removeTag: (c, [id]) => items.removeTag(c.db, v.Id.parse(id)),

  starPage: (c, [slug, on]) => wiki.starPage(c.db, v.Slug.parse(slug), v.Flag.parse(on)),
  addComment: (c, [comment]) => wiki.addComment(c.db, v.CommentInput.parse(comment)),
  updateComment: (c, [id, text]) => wiki.updateComment(c.db, v.Id.parse(id), v.CommentText.parse(text)),
  deleteComment: (c, [id]) => wiki.deleteComment(c.db, v.Id.parse(id)),

  addMemo: (c, [memo]) => memos.addMemo(c.db, v.MemoInput.parse(memo)),
  retryMemo: (c, [id]) => memos.retryMemo(c.db, v.Id.parse(id)),
  deleteMemo: (c, [id]) => memos.deleteMemo(c.db, v.Id.parse(id)),

  addSourceText: (c, [id, part, text]) => sources.addSourceText(c.db, v.Id.parse(id), v.SourcePart.parse(part), v.SourceTextPart.parse(text)),
  organizeSource: (c, [id]) => organizeSource(c.db, v.Id.parse(id)),
  addSource: (c, [source]) => sources.addSource(c.db, v.SourceInput.parse(source)),

  askDraft: (c, [draft]) => {
    const { kind, id, input } = v.DraftInput.parse(draft);
    return askDraft(c.db, kind, id, input);
  },
  /** 업무 가이드에서 위키에 남긴 것을 되돌린다. 그사이 문서가 바뀌었으면 false */
  keepWiki: (c, [draft]) => keepWiki(c.db, v.WikiDraftInput.parse(draft)),
  undoWikiKeep: (c, [id]) => undoKept(c.db, v.Id.parse(id)),

  addNote: (c, [note]) => notes.addNote(c.db, v.NoteInput.parse(note)),
  deleteNote: (c, [id]) => notes.deleteNote(c.db, v.Id.parse(id)),
  orderNotes: (c, [ids]) => notes.orderNotes(c.db, v.Ids.parse(ids)),

  acceptAlert: (c, [id, item]) => alerts.acceptAlert(c.db, v.Id.parse(id), item == null ? undefined : (v.ItemInput.parse(item) as Item)),
  rejectAlert: (c, [id]) => alerts.rejectAlert(c.db, v.Id.parse(id)),
  reopenAlert: (c, [id]) => alerts.reopenAlert(c.db, v.Id.parse(id)),
  seeAlerts: (c) => alerts.seeAlerts(c.db),

  syncRooms: (c) => kakao.syncRooms(c),
  setRoom: (c, [id, set]) => kakao.setRoom(c.db, v.RoomId.parse(id), v.RoomSet.parse(set)),
  readRooms: (c) => readRooms(c),
  sendReport: async (c, [report]) => {
    try {
      return { ok: true, data: await kakao.sendReport(c, v.ReportInput.parse(report)) };
    } catch (error) {
      if (error instanceof BeeperError) return { ok: false, error: error.message };
      throw error;
    }
  },
  retryReport: (c, [id]) => kakao.retryReport(c, v.Id.parse(id)),

  saveLogEntry: (c, [day, entry]) => workLog.saveEntry(c.db, v.LocalDate.parse(day), v.LogEntryInput.parse(entry)),
  deleteLogEntry: (c, [id]) => workLog.deleteEntry(c.db, v.Id.parse(id)),
  orderLog: (c, [ids]) => workLog.orderEntries(c.db, v.Ids.parse(ids)),
  saveLogWriter: (c, [writer]) => workLog.saveWriter(c.db, v.LogWriter.parse(writer)),
  sendWorkLog: (c, [log]) => workLog.sendWorkLog(c, v.LogSendInput.parse(log)),

  saveSettings: (c, [settings]) => saveSettings(c.db, v.SettingsInput.parse(settings)),

  removePasskey: async (c, [id], user) => {
    try {
      await auth.deletePasskey(c.db, v.PasskeyId.parse(id), user.passkeyId);
      return { ok: true, data: null };
    } catch (error) {
      if (error instanceof auth.AuthError) return { ok: false, error: error.message };
      throw error;
    }
  },
};

/** 시험이 모든 이름을 불러 보는 데 쓴다 */
export const RPC_NAMES = Object.keys(handlers);

/** 작업공간 스냅샷에 보이지 않는 것만 바꾸는 이름. 나머지는 끝나면 다른 화면에 알린다 (announce.ts) */
const QUIET = new Set(["askDraft", "addSourceText", "saveLogEntry", "deleteLogEntry", "orderLog", "saveLogWriter", "sendWorkLog", "removePasskey"]);
export const touchesWorkspace = (name: string) => !QUIET.has(name);

export async function callRpc(c: Ctx, name: string, args: unknown, user: SessionUser) {
  // 2단계에서 옮길 기능도 여기로 온다 — 성공한 척하지 않고 분명히 실패시킨다
  if (!Object.hasOwn(handlers, name)) throw new HttpError(501, "아직 옮기지 않은 기능이에요");
  if (!Array.isArray(args)) throw new HttpError(400, "요청 형식이 올바르지 않아요");
  return handlers[name](c, args, user);
}
