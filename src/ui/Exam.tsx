// Part 5 タイマー模試（v0.11〜）：ホームのカードと、最後にまとめて答え合わせする画面
import { useMemo, useState } from "react";
import { examLimitMs, examRuns, formatMinSec, mockSets, per30, type ExamRun, type MockSet } from "../data/exam";
import { PART5_TARGETS } from "../data/progress";
import { noLabel } from "../data/stats";
import { formatDateTime } from "../lib/date";
import { RowText } from "./components";
import type { Store } from "./store";
import type { AnswerResult, Session } from "./Study";

/** 30問中の数を、Part 5 の目安と比べた一言 */
export function targetText(n30: number): string {
  const reached = PART5_TARGETS.filter((t) => n30 >= t.correct).pop();
  const next = PART5_TARGETS.find((t) => n30 < t.correct);
  if (!next) return `${reached!.score}点の目安（${reached!.correct}問）に届いています`;
  return `${reached ? `${reached.score}点の目安に届き、` : ""}${next.score}点の目安（${next.correct}問）まで あと${next.correct - n30}問`;
}

function runText(r: ExamRun): string {
  return `${r.correct}/${r.total}（時間内 ${r.inTimeCorrect}/${r.inTime}問・${formatMinSec(r.usedMs)}）`;
}

/** ホーム（文法）：タイマー模試を始める */
export function ExamCard({ store, onStart }: { store: Store; onStart: (set: MockSet) => void }) {
  const sets = useMemo(() => mockSets(store.items, store.chapters), [store.items, store.chapters]);
  const runs = useMemo(() => examRuns(store.logs, store.items), [store.logs, store.items]);
  const lastBySet = useMemo(() => {
    const m = new Map<string, ExamRun>();
    for (const r of runs) if (!m.has(r.setKey)) m.set(r.setKey, r); // 新しい順なので最初が最新
    return m;
  }, [runs]);
  // はじめは、まだタイマー模試で解いていない最初のセット
  const [key, setKey] = useState(() => (sets.find((s) => !lastBySet.has(s.key)) ?? sets[0])?.key ?? "");
  if (sets.length === 0) return null;
  const set = sets.find((s) => s.key === key) ?? sets[0];
  const last = lastBySet.get(set.key);
  const solvedBefore = set.ids.filter((id) => (store.cards.get(id)?.status ?? "new") !== "new").length;
  const limit = formatMinSec(examLimitMs(set.ids.length));

  return (
    <section className="card exam-card">
      <h2>⏱ タイマー模試（Part 5）</h2>
      <label className="exam-pick">
        <span className="visually-hidden">模試セット</span>
        <select value={set.key} onChange={(e) => setKey(e.target.value)}>
          {sets.map((s) => {
            const r = lastBySet.get(s.key);
            return (
              <option key={s.key} value={s.key}>
                {s.label}
                {r ? `（前回 ${r.correct}/${r.total}）` : ""}
              </option>
            );
          })}
        </select>
      </label>
      <p className="sub">
        {last ? `前回 ${formatDateTime(last.startedAt)}：${runText(last)}` : "このセットはまだタイマー模試で解いていません。"}
        {solvedBefore > 0 && `　このセットの${solvedBefore}問は解いたことがあります（初めての回答ではないので、Part 5 の目安には入りません）。`}
      </p>
      <button className="btn big" onClick={() => onStart(set)}>
        はじめる（{set.ids.length}問・{limit}）
      </button>
      <p className="hint">本番のように、1問ごとの正誤は出さずに次へ進みます（戻れません）。時間が来ても最後まで解け、結果に「時間内に解けた数」が出ます。答え合わせと解説は最後にまとめて。</p>
    </section>
  );
}

/** タイマー模試の結果（答え合わせ） */
export function ExamResult({
  session,
  results,
  redo,
  onRedo,
  onOpen,
  onHome,
}: {
  session: Session;
  results: AnswerResult[];
  redo: number; // 今日の「文法の復習」に入っている問題の数（試験日までの計画がオフなら0。v0.15〜）
  onRedo: () => void;
  onOpen: (id: string) => void;
  onHome: () => void;
}) {
  const total = session.questions.length;
  const limitMs = session.exam?.limitMs ?? examLimitMs(total);
  const correct = results.filter((r) => r.correct).length;
  let used = 0;
  let inTime = 0;
  let inTimeCorrect = 0;
  for (const r of results) {
    used += r.ms;
    if (used <= limitMs) {
      inTime++;
      if (r.correct) inTimeCorrect++;
    }
  }
  const n30 = per30(correct, total);

  return (
    <div className="screen result">
      <section className="card score">
        <p className="score-label">{session.label}</p>
        <p className="score-num">
          {correct} <span>/ {total} 正解</span>
        </p>
        <p className="sub">
          かかった時間 {formatMinSec(used)}（制限 {formatMinSec(limitMs)}）・時間内に解けたのは {inTime}問（うち正解 {inTimeCorrect}）
          {results.length < total && `・途中でやめた（${results.length}/${total}問）`}
        </p>
        <p className="exam-target">
          30問に直すと約{n30}問：{targetText(n30)}
        </p>
      </section>

      <section className="card">
        <h2>答え合わせ</h2>
        <p className="sub">問題を押すと、正解・解説・全訳を読めます。</p>
        <ul className="list">
          {results.map((r) => (
            <li key={r.q.item.id}>
              <button className="row exam-row" onClick={() => onOpen(r.q.item.id)}>
                <span className={`mark ${r.correct ? "ok" : "ng"}`} aria-label={r.correct ? "正解" : "不正解"}>
                  {r.correct ? "○" : "×"}
                </span>
                <span className="no">{noLabel(r.q.item)}</span>
                <RowText item={r.q.item} />
                {r.unsure && <span className="sub">あやふや</span>}
              </button>
            </li>
          ))}
        </ul>
      </section>

      {redo > 0 && (
        <button className="btn big" onClick={onRedo}>
          間違えた問題を解き直す（解説つき・{redo}問）
        </button>
      )}
      <button className="btn ghost" onClick={onHome}>
        ホームへ
      </button>
    </div>
  );
}
