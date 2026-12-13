import { Pencil } from "lucide-react";
import { useId, useState } from "react";
import { adds as api, reason } from "./client";
import { ADD_MAX, type Addition, type AddPlace } from "./types";
import { Icon, primary, secondary } from "./ui";

/** 내가 더한 설명들. 원래 글과 구별되게 그리고, 여기서 고치고 지운다. 글자로만 그린다 (강조·각주 표시도 풀지 않는다) */
export const Added = ({ list = [], to, lost }: { list?: Addition[]; to: AddPlace; /** 원래 줄을 잃은 것이면 그 줄의 글도 보인다 */ lost?: boolean }) =>
  list.map((add) => <One key={add.id} add={add} to={to} lost={lost} />);

function One({ add, to, lost }: { add: Addition; to: AddPlace; lost?: boolean }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <EditForm add={add} to={to} onClose={() => setEditing(false)} />;
  return (
    <aside className="add" aria-label="내가 더한 설명">
      <div className="row sp">
        <small>내가 더한 설명</small>
        <button type="button" className="ic" aria-label="더한 설명 고치기" onClick={() => setEditing(true)}>
          <Icon as={Pencil} size={18} />
        </button>
      </div>
      <p>{add.text}</p>
      {lost && add.lineText && <small className="from">처음 넣은 줄: {add.lineText}</small>}
    </aside>
  );
}

function EditForm({ add, to, onClose }: { add: Addition; to: AddPlace; onClose: () => void }) {
  const id = useId();
  const [text, setText] = useState(add.text);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async (now: string) => {
    setSaving(true);
    const failed = await api.edit(to, add.id, now).then(() => null, reason);
    setSaving(false);
    if (failed) setError(failed);
    else onClose();
  };
  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault();
        void save(text.trim());
      }}
    >
      <label htmlFor={id}>더한 설명 고치기</label>
      <textarea id={id} autoFocus maxLength={ADD_MAX} value={text} onChange={(e) => setText(e.target.value)} />
      {error && <p role="alert">{error}</p>}
      <div className="row">
        <button type="button" className={secondary} disabled={saving} onClick={() => void save("")}>
          지우기
        </button>
        <button type="button" className={secondary} onClick={onClose}>
          닫기
        </button>
        <button type="submit" className={primary} disabled={saving || !text.trim() || text.trim() === add.text}>
          저장
        </button>
      </div>
    </form>
  );
}
