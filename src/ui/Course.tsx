// ホーム：基礎固めコースの「今日の学習」・お休みの期間・実力試しの予定（v0.25〜。中身の計算は srs/course.ts）
import { useMemo, useState } from "react";
import { examLimitMs, formatMinSec, type MockSet } from "../data/exam";
import { daysUntil, formatDayJa, localDay } from "../lib/date";
import { COURSE_EXTRA, COURSE_PACES, inSprint, paceOn, type CoursePlan, type SprintDeck, type TrialRow } from "../srs/course";
import { secPerAnswer } from "../srs/plan";
import { deckSettings, type KinfreFormat, type TipsDoc } from "../types";
import { about, mainLabel, Step } from "./Plan";
import type { Store } from "./store";
import { TipsSheet } from "./Tips";

/** "2027-02-06" → "2/6（土）"。今年でなければ年も */
function dayLabel(day: string, now: number): string {
  const y = Number(day.slice(0, 4));
  return (y !== new Date(now).getFullYear() ? `${y}年` : "") + formatDayJa(day);
}

/** コースの前の休み（公式問題集に集中する期間） */
export function PauseCard({ store }: { store: Store }) {
  const { settings } = store;
  const start = settings.courseStart;
  const p = paceOn(start);
  return (
    <section className="card plan-card pause-card" aria-label="今日の学習">
      <h2>
        今日の学習<span className="sub">（お休み）</span>
      </h2>
      <p>
        <b>アプリの演習はお休みです。</b>いまは公式問題集の見直しに集中する期間です。
      </p>
      {inSprint(start, start, settings.inputGoal) ? (
        <p className="sub">
          {formatDayJa(start)} から「基礎固めコース」を始めます：{formatDayJa(settings.inputGoal)}までに、単語と文法を本の順に何周か通します（1周目は全部、2周目からはまだ覚えていないものだけ）。1日の量は、残り ÷ 残りの日数で毎日アプリが決めます。これまでの記録は残っています。
        </p>
      ) : (
        <p className="sub">
          {formatDayJa(start)} から「基礎固めコース」を始めます：単語と文法を本の順に1からもう一度。1日 新しい語{p.words}・新しい問題{p.grammar}で、アプリは約{p.minutes}分（{p.note}）。これまでの記録は残っています。
        </p>
      )}
    </section>
  );
}

export function CourseCard({
  store,
  course,
  onWords,
  onGrammar,
  onWordsExtra,
  onGrammarExtra,
  onStartExam,
  onFormat,
}: {
  store: Store;
  course: CoursePlan;
  onWords: () => void;
  onGrammar: () => void;
  onWordsExtra: () => void;
  onGrammarExtra: () => void;
  onStartExam: (set: MockSet) => void;
  onFormat: (f: KinfreFormat) => void;
}) {
  const now = Date.now();
  const today = localDay(now);
  const { settings } = store;
  const { words, grammar, mocks, day, progress, finish, pace, startsChapter } = course;
  const wordSec = useMemo(() => secPerAnswer(store.logs, "kinfre", now), [store.logs, today]);
  const deruSec = useMemo(() => secPerAnswer(store.logs, "deru1000", now), [store.logs, today]);
  const [tips, setTips] = useState<TipsDoc | null>(null);
  const hasWords = store.items.some((i) => i.deck === "kinfre");
  const hasDeru = store.items.some((i) => i.deck === "deru1000");
  const setSize = deckSettings(settings, "kinfre").setSize;
  const deruSize = deckSettings(settings, "deru1000").setSize;
  const allDone = words.left === 0 && grammar.left === 0 && mocks.left === 0;
  const chapterTips = startsChapter ? store.tips.get(startsChapter.key) : undefined;
  const wordsNewLeft = progress.words.total - progress.words.done - words.main.length;
  const grammarNewLeft = progress.grammar.total - progress.grammar.done - grammar.fresh.length;
  let step = 0;
  const no = () => "①②③④"[step++];

  const head =
    day === "trial" ? "（実力試しの日：復習だけ）" : day === "rest" ? "（日曜：今週のミスの総復習）" : `（基礎固め ${course.dayNo}日目）`;
  const sp = course.sprint;
  const wordsExtra = sp ? course.extra.words.length > 0 : wordsNewLeft > 0;
  const grammarExtra = sp ? course.extra.grammar.length > 0 : grammarNewLeft > 0;

  return (
    <section className={`card plan-card course-card ${allDone ? "done-today" : ""}`} aria-label="今日の学習">
      <h2>
        今日の学習<span className="sub">{head}</span>
      </h2>

      {course.trialToday && (
        <p className="trial-today" role="note">
          <b>今日は実力試し：{course.trialToday.trial.label}</b> を本番と同じ2時間通しで。アプリは新しい語・問題を出しません（疲れていたら休んでかまいません）。
        </p>
      )}

      {sp ? (
        <div className="course-progress" role="group" aria-label="インプットの周">
          {hasWords && <SprintLine name="単語" unit="語" d={sp.words} now={now} />}
          {hasDeru && <SprintLine name="文法" unit="問" d={sp.grammar} now={now} />}
        </div>
      ) : (
      <div className="course-progress" role="group" aria-label="基礎固めの第1周">
        {hasWords && (
          <p className="sub">
            単語 第1周 <b>{progress.words.done}</b> / {progress.words.total}語
            {finish.words && `・${dayLabel(finish.words, now)}ごろ終わる見込み`}
          </p>
        )}
        {hasDeru && (
          <p className="sub">
            文法 第1周 <b>{progress.grammar.done}</b> / {progress.grammar.total}問・タイマー模試 {progress.mocks.done} / {progress.mocks.total}セット
            {finish.grammar && `・${dayLabel(finish.grammar, now)}ごろ終わる見込み`}
          </p>
        )}
      </div>
      )}

      <ol className="plan-steps">
        {hasWords && (
          <Step no={no()} title="単語" done={words.done} total={words.done + words.left} unit="語" finished={words.left === 0}>
            {words.left > 0 ? (
              <>
                <p className="sub">
                  {[
                    words.review.length && `復習 ${words.review.length}`,
                    words.main.length &&
                      (sp && sp.words.no > 1 ? `${sp.words.no}周目 ${words.main.length}` : `${mainLabel(words.main).replace("本編の新しい語", "新しい語")} ${words.main.length}`),
                    words.again.length && `今日のミスをもう一度 ${words.again.length}`,
                  ]
                    .filter(Boolean)
                    .join("・")}
                  （{about(words.left * wordSec)}）
                </p>
                <div className="seg" role="group" aria-label="出題形式">
                  {(["mc", "flip"] as KinfreFormat[]).map((f) => (
                    <button key={f} className={settings.format === f ? "on" : ""} aria-pressed={settings.format === f} onClick={() => onFormat(f)}>
                      {f === "mc" ? "4択" : "めくる"}
                    </button>
                  ))}
                </div>
                <button className="btn big" onClick={onWords}>
                  単語をやる（{Math.min(setSize, words.left)}語）
                </button>
              </>
            ) : (
              wordsExtra && (
                <button className="btn ghost" onClick={onWordsExtra}>
                  余裕があれば、もう少し進める（{sp ? `${sp.words.no}周目の続き ${course.extra.words.length}語` : `新しい語${COURSE_EXTRA.words}`}）
                </button>
              )
            )}
          </Step>
        )}

        {mocks.total > 0 && (mocks.left > 0 || mocks.doneToday > 0) && (
          <Step no={no()} title="タイマー模試" done={mocks.doneToday} total={mocks.doneToday + mocks.left} unit="セット" finished={mocks.left === 0}>
            <p className="sub">
              全{mocks.total}セットのうち コースで {mocks.finished}セット済み
              {mocks.next && mocks.left > 0 && `（1セット ${formatMinSec(examLimitMs(mocks.next.ids.length))}）。先に解いて、間違えた問題を下の文法で解き直す`}
            </p>
            {mocks.next && mocks.left > 0 && (
              <button className="btn big" onClick={() => onStartExam(mocks.next!)}>
                {mocks.next.label}をはじめる（{mocks.next.ids.length}問）
              </button>
            )}
          </Step>
        )}

        {hasDeru && (
          <Step no={no()} title="文法" done={grammar.done} total={grammar.done + grammar.left} unit="問" finished={grammar.left === 0}>
            {startsChapter && (
              <p className="chapter-start">
                今日から <b>{startsChapter.label}</b>。先に解き方を読んでから解く（10分ほど）。
                {chapterTips ? (
                  <button className="link" onClick={() => setTips(chapterTips)}>
                    📖 解き方を読む
                  </button>
                ) : (
                  <span className="sub">（設定で deru1000/tips の .md を読み込むと、ここから読めます）</span>
                )}
              </p>
            )}
            {grammar.left > 0 ? (
              <>
                <p className="sub">
                  {[grammar.review.length && `解き直し ${grammar.review.length}`, grammar.fresh.length && `${sp && sp.grammar.no > 1 ? `${sp.grammar.no}周目` : "新しい問題"} ${grammar.fresh.length}`].filter(Boolean).join("・")}（
                  {about(grammar.left * deruSec)}）
                </p>
                <button className="btn big" onClick={onGrammar}>
                  文法をやる（{Math.min(deruSize, grammar.left)}問）
                </button>
              </>
            ) : (
              grammarExtra && (
                <button className="btn ghost" onClick={onGrammarExtra}>
                  余裕があれば、もう少し進める（{sp ? `${sp.grammar.no}周目の続き ${course.extra.grammar.length}問` : `新しい問題${COURSE_EXTRA.grammar}`}）
                </button>
              )
            )}
          </Step>
        )}
      </ol>

      {allDone && (
        <p className="done-msg" role="status">
          ✅ 今日の分は終わりました
        </p>
      )}
      <p className="hint">
        {sp
          ? day === "study"
            ? `${dayLabel(sp.goal, now)}までのインプット期間：1周目は全部、2周目からは前の周でまだ覚えていない語・問題だけを本の順に。1日の量は「今の周の残り ÷ 目標日までの学習日」で毎朝決め直します（できなかった日の分は残りの日に割り振ります。日曜は総復習）。今日の分を終えれば間に合います。余った時間は公式13 TEST1 の読み込み・聞き込みへ。`
            : "新しい語・問題は出ません。この1週間に間違えた語・問題と、時期が来た復習だけです。"
          : day === "study"
          ? `この時期の1日：新しい語${pace.words}・新しい問題${pace.grammar}、アプリは約${pace.minutes}分（${pace.note}）。できなかった日の分は次の日に足しません（終わる日が後ろへずれるだけ）。余った時間は公式問題集の読み込みへ。`
          : "新しい語・問題は出ません。この1週間に間違えた語・問題と、時期が来た復習だけです。"}
      </p>
      {tips && <TipsSheet doc={tips} onClose={() => setTips(null)} />}
    </section>
  );
}

/** 集中期間の1行：今の周・進み具合・目標日・今日の量 */
function SprintLine({ name, unit, d, now }: { name: string; unit: string; d: SprintDeck; now: number }) {
  if (d.complete)
    return (
      <p className="sub">
        {name} <b>✅ インプット完了</b>（{d.ended.length}周で全部覚えました。あとは復習だけ）
      </p>
    );
  const prev = d.ended.length ? `（${d.ended.map((e) => `${e.no}周目 ${e.size}${unit}は${dayLabel(e.day, now)}に終了`).join("・")}）` : "";
  return (
    <p className="sub">
      {name} <b>{d.no}周目</b> {d.done} / {d.total}
      {unit}・目標 {dayLabel(d.end, now)}
      {d.quota > 0 && `・今日 ${d.quota}${unit}`}
      {d.no === 1 ? "" : "（まだ覚えていないものだけ）"}
      {prev}
    </p>
  );
}

/** 実力試しの予定（公式問題集を2時間通しで。前の回から1か月以上あける） */
export function TrialCard({ rows, onOpenScore }: { rows: TrialRow[]; onOpenScore: () => void }) {
  const now = Date.now();
  const today = localDay(now);
  if (rows.length === 0) return null;
  const next = rows.find((r) => !r.doneOn);
  return (
    <section className="card trial-card" aria-label="実力試し">
      <h2>実力試し（公式問題集・2時間通し）</h2>
      <ol className="trial-list">
        {rows.map((r) => {
          const left = daysUntil(r.date, now);
          return (
            <li key={r.trial.label + r.trial.date} className={r === next ? "next" : r.doneOn ? "done" : ""}>
              <span className="trial-name">
                {r.doneOn ? "✅ " : ""}
                {r.trial.label}
              </span>
              <span className="trial-date">
                {r.doneOn
                  ? `${dayLabel(r.doneOn, now)}に解いた`
                  : `${dayLabel(r.date, now)}${r.date === today ? "・今日" : left > 0 ? `・あと${left}日` : "・予定を過ぎています"}`}
                {r.shifted && !r.doneOn && <small>（前の回から1か月あけるため、予定の {dayLabel(r.trial.date, now)} から後ろへ）</small>}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="hint">
        解く日までは、その回を解かない・聞かない・読まない。前の回から1か月以上あけます（前の回が遅れたら、次も自動で後ろへ）。解いたら「点を入れる」で、同じ回の名前で点を入れると ✅ になります。日付と回は設定で変えられます。
      </p>
      <button className="btn ghost" onClick={onOpenScore}>
        点を入れる・見る
      </button>
    </section>
  );
}

/** 設定に出す、期間ごとの1日の量の表 */
export function CoursePaceTable() {
  return (
    <table className="pace-table">
      <thead>
        <tr>
          <th>期間</th>
          <th>新しい語</th>
          <th>新しい問題</th>
          <th>目安</th>
        </tr>
      </thead>
      <tbody>
        {COURSE_PACES.map((p) => (
          <tr key={p.from}>
            <td>
              {p.from.slice(5).replace("-", "/").replace(/^0/, "").replace("/0", "/")}〜<small>{p.note}</small>
            </td>
            <td className="num">{p.words}</td>
            <td className="num">{p.grammar}</td>
            <td className="num">{p.minutes}分</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
