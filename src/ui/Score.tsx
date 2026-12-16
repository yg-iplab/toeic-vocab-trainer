// いまの実力の目安（v0.10〜）：模試・IPの点、語彙のレベル、Part 5 の目安、教材の進み具合
import { useEffect, useState } from "react";
import {
  deleteMock,
  GOAL_SCORE,
  latestFullOfficial,
  MOCK_KIND_LABEL,
  newMockId,
  parseRange,
  rangeText,
  saveMock,
  totalRange,
  visibleMocks,
} from "../data/mocks";
import { PART5_MOCK_WINDOW, PART5_TARGETS, pct, VOCAB_LEVEL_RATE } from "../data/progress";
import { examRuns, formatMinSec, per30 } from "../data/exam";
import { formatDuration, studyTimeSummary } from "../data/pace";
import { formatDateTime, formatDayJa, localDay } from "../lib/date";
import type { MockKind } from "../types";
import { TopBar } from "./components";
import { targetText } from "./Exam";
import { courseState } from "../srs/course";
import { BandTable, paceText, part5Text, PctRow, useDeckPace, useDeckProgress, usePart5, vocabLevelText } from "./Progress";
import type { Store } from "./store";

export function Score({ store, onBack }: { store: Store; onBack: () => void }) {
  const kinfre = useDeckProgress(store, "kinfre");
  const deru = useDeckProgress(store, "deru1000");
  const kinfrePace = useDeckPace(store, "kinfre", kinfre);
  const deruPace = useDeckPace(store, "deru1000", deru);
  const time = studyTimeSummary(store.logs, Date.now());
  const part5 = usePart5(store);
  const mocks = visibleMocks(store.mocks);
  const latest = latestFullOfficial(store.mocks);
  const total = latest ? totalRange(latest) : undefined;
  const [adding, setAdding] = useState(false);
  const lastExam = examRuns(store.logs, store.items)[0];

  // ホームの下の方から開くので、画面の上から見せる
  useEffect(() => window.scrollTo(0, 0), []);

  const remove = async (id: string, label: string) => {
    if (!confirm(`「${label}」の点を消しますか？`)) return;
    await deleteMock(id);
    await store.reload();
  };

  return (
    <div className="screen score-screen">
      <TopBar title="いまの実力の目安" onBack={onBack} />

      <section className="card">
        <h2>合計の目安（模試・IPの点）</h2>
        {latest && total ? (
          <>
            <p className="score-total">
              <span className="sub">
                {latest.label || "公式問題集"}・{formatDayJa(latest.date)}
              </span>
              <b>{rangeText(total)}</b>
              <span className="sub">
                L {rangeText(latest.l)}・R {rangeText(latest.r)}
              </span>
            </p>
            <p className="sub">
              {total[0] >= GOAL_SCORE
                ? `範囲の下の端でも ${GOAL_SCORE}点に届いています。`
                : total[1] >= GOAL_SCORE
                  ? `範囲の上の方は ${GOAL_SCORE}点に届いています（下の端まで あと${GOAL_SCORE - total[0]}点）。`
                  : `${GOAL_SCORE}点まで あと${GOAL_SCORE - total[1]}〜${GOAL_SCORE - total[0]}点。`}
            </p>
          </>
        ) : (
          <p className="sub">公式問題集を L・R とも通して解いたら、本の換算表の「参考スコア範囲」を入れてください。いちばん新しい回が、ここに出ます。</p>
        )}

        {mocks.length > 0 && (
          <ul className="mock-list">
            {mocks.map((m) => {
              const name = m.label || MOCK_KIND_LABEL[m.kind];
              const tot = totalRange(m);
              return (
                <li key={m.id}>
                  <div className="mock-head">
                    <span className="mock-date">{shortDay(m.date)}</span>
                    <b>{name}</b>
                    {m.kind !== "official" && name !== MOCK_KIND_LABEL[m.kind] && <span className="sub">（{MOCK_KIND_LABEL[m.kind]}）</span>}
                    <button className="icon-btn" aria-label={`${name}の点を消す`} onClick={() => remove(m.id, name)}>
                      ✕
                    </button>
                  </div>
                  <p className="mock-nums">
                    L {rangeText(m.l)}・R {rangeText(m.r)}
                    {tot && (
                      <>
                        ・合計 <b>{rangeText(tot)}</b>
                      </>
                    )}
                  </p>
                </li>
              );
            })}
          </ul>
        )}

        {adding ? (
          <MockForm store={store} onDone={() => setAdding(false)} />
        ) : (
          <button className="btn" onClick={() => setAdding(true)}>
            ＋ 模試・IPの点を入れる
          </button>
        )}
        <p className="hint">
          合計の目安に使うのは、いちばん新しい「公式問題集を L・R とも通した回」だけです。IPテストは問数と出題の仕組みが違うので、一覧には残しますが目安には使いません。
        </p>
      </section>

      <section className="card">
        <h2>語彙（単語の本編）</h2>
        <p className="score-line">
          <b>{vocabLevelText(kinfre)}</b>
        </p>
        {kinfre.total > 0 && <BandTable bands={kinfre.bands} showCorrect />}
        <p className="hint">
          レベルは、いちばん下のレベルから続けて「いま解ける」が{Math.round(VOCAB_LEVEL_RATE * 100)}%以上のところまで。いま解ける＝最後の回答（その場のもう一度を除く）が○。
        </p>
      </section>

      <section className="card">
        <h2>文法 Part 5</h2>
        <p className="score-line">
          <b>{part5Text(part5)}</b>
        </p>
        {lastExam && (
          <p className="sub">
            タイマー模試（最新・{formatDateTime(lastExam.startedAt)}）：{store.chapters.get(lastExam.setKey)?.label ?? lastExam.setKey} {lastExam.correct}/{lastExam.total}・{formatMinSec(lastExam.usedMs)}
            （30問に直すと約{per30(lastExam.correct, lastExam.total)}問：{targetText(per30(lastExam.correct, lastExam.total))}）
          </p>
        )}
        {part5.basis !== "none" && (
          <>
            <p className="sub">
              {part5.basis === "mock"
                ? `文法模試を初めて解いたときの正答率（新しいほうから${part5.answered}問）`
                : `初めて解いたときの正答率（章の問題を含む${part5.answered}問。模試セットを30問解くと、模試セットで見ます）`}
              ：{pct(part5.correct, part5.answered)}%（{part5.correct}/{part5.answered}）
            </p>
            <table className="band-table targets">
              <thead>
                <tr>
                  <th scope="col">目安の点</th>
                  <th scope="col">Part 5 の正答（30問中）</th>
                  <th scope="col">
                    <span className="visually-hidden">届いたか</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {PART5_TARGETS.map((t) => (
                  <tr key={t.score} className={part5.per30 >= t.correct ? "reached" : ""}>
                    <th scope="row">{t.score}点</th>
                    <td>{t.correct}問</td>
                    <td>{part5.per30 >= t.correct ? "✓" : `あと${t.correct - part5.per30}問`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
        <p className="hint">
          2回目からは答えを覚えていることがあるので、初めて解いたときの回答だけを数えます。模試セットを初めて30問以上解いたら、模試セットの新しい{PART5_MOCK_WINDOW}問で見ます。
        </p>
      </section>

      <section className="card">
        <h2>教材の進み具合</h2>
        <h3 className="mini">単語の本編（{kinfre.total}語）</h3>
        <PctRow label="解いた" value={kinfre.solved} total={kinfre.total} />
        <PctRow label="定着" value={kinfre.known} total={kinfre.total} tone="known" />
        {kinfre.total > 0 && <p className="pace">📅 {paceText(kinfrePace, "語", store.settings.examDate, courseState(store.settings, Date.now()) !== null)}</p>}
        <h3 className="mini">文法（{deru.total}問）</h3>
        <PctRow label="解いた" value={deru.solved} total={deru.total} />
        <PctRow label="定着" value={deru.known} total={deru.total} tone="known" />
        {deru.total > 0 && <p className="pace">📅 {paceText(deruPace, "問", store.settings.examDate, courseState(store.settings, Date.now()) !== null)}</p>}
        <p className="hint">範囲ごとの表は、ホームで教材を切り替えると出ます。ペースは、直近7日に初めて解いた数の1日平均（使い始めて7日未満なら、その日数で割る）。</p>
      </section>

      <section className="card">
        <h2>学習時間</h2>
        <p className="score-line">
          今日 <b>{formatDuration(time.today)}</b>・直近7日 <b>{formatDuration(time.week)}</b>・これまで {formatDuration(time.all)}
        </p>
        <table className="band-table">
          <thead>
            <tr>
              <th scope="col">日</th>
              <th scope="col">単語</th>
              <th scope="col">文法</th>
              <th scope="col">計</th>
            </tr>
          </thead>
          <tbody>
            {time.days
              .slice()
              .reverse()
              .map((d) => (
                <tr key={d.day}>
                  <th scope="row">{formatDayJa(d.day)}</th>
                  <td>{formatDuration(d.kinfre)}</td>
                  <td>{formatDuration(d.deru1000)}</td>
                  <td>{formatDuration(d.kinfre + d.deru1000)}</td>
                </tr>
              ))}
          </tbody>
        </table>
        <p className="hint">このアプリで解いていた時間です（回答と回答のあいだの時間を足す。解説を読む時間も入る。5分以上あいたら休みとみなす）。本・公式問題集・音声の時間は入りません。</p>
      </section>

      <section className="card notice">
        <h2>この画面の数字の決め方</h2>
        <ul className="score-notes">
          <li>IIBC は、正答数から点を出す換算表を公開していません。そのため、アプリの回答の記録から合計点は作りません。合計は公式問題集の換算表（参考スコア範囲）を範囲のまま使います。</li>
          <li>Part 5 の「◯点の目安」の問数は、650点が講座の講義の表、ほかは 650点と900点を結んだ推定です（AI_OS の「ミス診断」と同じ数）。公式の基準ではありません。</li>
          <li>文法の教材の問題と本番の Part 5 の難しさが同じかは、確かめていません。語彙のレベルは、単語の教材のレベル分け（分野の名前の「◯点」）をそのまま使っています。</li>
        </ul>
      </section>
    </div>
  );
}

/** "2026-11-23" → "11/23" */
function shortDay(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${m}/${d}`;
}

function MockForm({ store, onDone }: { store: Store; onDone: () => void }) {
  const [date, setDate] = useState(localDay(Date.now()));
  const [kind, setKind] = useState<MockKind>("official");
  const [label, setLabel] = useState("");
  const [lMin, setLMin] = useState("");
  const [lMax, setLMax] = useState("");
  const [rMin, setRMin] = useState("");
  const [rMax, setRMax] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    const l = parseRange(lMin, lMax);
    const r = parseRange(rMin, rMax);
    if (l === "error" || r === "error") return setError("点は5〜495の5点きざみで入れてください（下限は上限以下）。");
    if (!l && !r) return setError("L か R の点を入れてください。");
    if (!date) return setError("日付を入れてください。");
    const now = Date.now();
    await saveMock({ id: newMockId(now), date, kind, label: label.trim(), l, r, updatedAt: now });
    await store.reload();
    onDone();
  };

  return (
    <div className="form mock-form">
      <label>
        日付
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
      </label>
      <label>
        種類
        <select value={kind} onChange={(e) => setKind(e.target.value as MockKind)}>
          {(Object.keys(MOCK_KIND_LABEL) as MockKind[]).map((k) => (
            <option key={k} value={k}>
              {MOCK_KIND_LABEL[k]}
            </option>
          ))}
        </select>
      </label>
      <label>
        回の名前
        <input type="text" value={label} placeholder="例：公式12 T1" list="trial-labels" onChange={(e) => setLabel(e.target.value)} />
        {/* v0.25〜 実力試しの回の名前を選べるように（同じ名前で入れると、ホームの実力試しが ✅ になる） */}
        <datalist id="trial-labels">
          {(store.settings.trials ?? []).map((t) => (
            <option key={t.label} value={t.label} />
          ))}
        </datalist>
      </label>
      <fieldset className="score-pair">
        <legend>L（リスニング）</legend>
        <input type="number" inputMode="numeric" step={5} min={5} max={495} aria-label="L の下限" placeholder="下限" value={lMin} onChange={(e) => setLMin(e.target.value)} />
        <span aria-hidden>〜</span>
        <input type="number" inputMode="numeric" step={5} min={5} max={495} aria-label="L の上限" placeholder="上限" value={lMax} onChange={(e) => setLMax(e.target.value)} />
      </fieldset>
      <fieldset className="score-pair">
        <legend>R（リーディング）</legend>
        <input type="number" inputMode="numeric" step={5} min={5} max={495} aria-label="R の下限" placeholder="下限" value={rMin} onChange={(e) => setRMin(e.target.value)} />
        <span aria-hidden>〜</span>
        <input type="number" inputMode="numeric" step={5} min={5} max={495} aria-label="R の上限" placeholder="上限" value={rMax} onChange={(e) => setRMax(e.target.value)} />
      </fieldset>
      <p className="hint">
        公式問題集は本の換算表の参考スコア範囲を、そのまま下限・上限に。IP は画面の点を下限だけに。Rだけ解いた回は L を空のままに。
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="btn-row">
        <button className="btn" onClick={submit}>
          保存する
        </button>
        <button className="btn ghost" onClick={onDone}>
          やめる
        </button>
      </div>
    </div>
  );
}
