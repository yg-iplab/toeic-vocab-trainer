// 教材の進み具合（％）と、いまの実力の目安の小さなカード（v0.10〜。ホームに出す）
import { useMemo } from "react";
import { latestFullOfficial, rangeText, totalRange } from "../data/mocks";
import { dayDiff, deckPace, type Pace } from "../data/pace";
import { courseState } from "../srs/course";
import { deckProgress, part5Estimate, pct, suppProgress, vocabLevel, type Band, type DeckProgress, type Part5Estimate } from "../data/progress";
import { logsOfDeck } from "../data/stats";
import { formatDayJa } from "../lib/date";
import type { Deck } from "../types";
import type { Store } from "./store";

export function useDeckProgress(store: Store, deck: Deck): DeckProgress {
  return useMemo(
    () =>
      deckProgress(
        store.items.filter((i) => i.deck === deck),
        store.cards,
        logsOfDeck(store.logs, deck),
      ),
    [store.items, store.cards, store.logs, deck],
  );
}

export function usePart5(store: Store): Part5Estimate {
  return useMemo(() => part5Estimate(store.items, logsOfDeck(store.logs, "deru1000")), [store.items, store.logs]);
}

/** 割合のバー1本（ラベル・％・数） */
export function PctRow({ label, value, total, tone }: { label: string; value: number; total: number; tone?: "known" }) {
  const p = pct(value, total);
  return (
    <div className="pct-row">
      <span className="pct-label">{label}</span>
      <div className="progress" role="progressbar" aria-valuenow={value} aria-valuemax={total} aria-label={`${label} ${p}%`}>
        <div className={`progress-fill ${tone === "known" ? "known" : ""}`} style={{ width: `${p}%` }} />
      </div>
      <span className="pct-num">
        <b>{p}</b>%
      </span>
    </div>
  );
}

/** レベル・章ごとの表（解いた／いま解ける／定着） */
export function BandTable({ bands, showCorrect }: { bands: Band[]; showCorrect?: boolean }) {
  return (
    <table className="band-table">
      <thead>
        <tr>
          <th scope="col">範囲</th>
          <th scope="col">解いた</th>
          {showCorrect && <th scope="col">いま解ける</th>}
          <th scope="col">定着</th>
        </tr>
      </thead>
      <tbody>
        {bands.map((b) => (
          <tr key={b.key}>
            <th scope="row">
              {b.label}
              <span className="sub">（{b.total}）</span>
            </th>
            <td>{pct(b.solved, b.total)}%</td>
            {showCorrect && <td>{pct(b.correct, b.total)}%</td>}
            <td>{pct(b.known, b.total)}%</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** レベル・Supplement・章ごとの習得率のゲージ（v0.15〜）。薄い色＝解いた、濃い色＝習得 */
export function GaugeList({ bands }: { bands: Band[] }) {
  return (
    <ul className="gauge-list">
      {bands.map((b) => (
        <li key={b.key}>
          <p className="gauge-head">
            <span>
              {b.label}
              <span className="sub">（{b.total}）</span>
            </span>
            <span className="gauge-num">
              習得 <b>{pct(b.mastered, b.total)}</b>%
            </span>
          </p>
          <div className="progress stacked" role="progressbar" aria-valuenow={b.mastered} aria-valuemax={b.total} aria-label={`${b.label}の習得率 ${pct(b.mastered, b.total)}%`}>
            <div className="progress-fill solved" style={{ width: `${pct(b.solved, b.total)}%` }} />
            <div className="progress-fill" style={{ width: `${pct(b.mastered, b.total)}%` }} />
          </div>
          <p className="sub">
            解いた {pct(b.solved, b.total)}%・定着 {pct(b.known, b.total)}%
          </p>
        </li>
      ))}
    </ul>
  );
}

export function useDeckPace(store: Store, deck: Deck, p: DeckProgress): Pace {
  return useMemo(
    () => deckPace(logsOfDeck(store.logs, deck), p.solved, p.total, Date.now(), store.settings.examDate),
    [store.logs, deck, p.solved, p.total, store.settings.examDate],
  );
}

/** 試験日までのペースの一言（v0.11〜）。v0.25〜 基礎固めコースのお休み・コースのあいだは試験日とくらべない */
export function paceText(pace: Pace, unit: string, examDate: string, course = false): string {
  if (pace.unsolved === 0) return "全部解きました。";
  // 10以上は整数で（「約38.6語」は読みにくい）。10未満は小数1桁まで
  const per = pace.perDay >= 10 ? Math.round(pace.perDay) : pace.perDay;
  const head = pace.perDay > 0 ? `直近${pace.days}日は1日 約${per}${unit}。` : `直近${pace.days}日に初めて解いた${unit === "語" ? "語" : "問題"}はありません。`;
  if (course) return `${head}まだ解いていない${unit === "語" ? "語" : "問題"} ${pace.unsolved}${unit}（コースの第1周の見込みは「今日の学習」に）。`;
  if (pace.daysLeft === 0) return `${head}試験日です。`;
  if (pace.finishDay && dayDiff(pace.finishDay, examDate) >= 1) {
    return `${head}このままなら ${formatDayJa(pace.finishDay)} に全部解き終わります（残り ${pace.unsolved}${unit}）。`;
  }
  const at = pace.perDay > 0 ? `このままだと試験の前日までに ${pct(pace.atExam, pace.total)}%。` : "";
  return `${head}${at}試験の前日までに全部解くには1日 ${pace.needPerDay}${unit}（残り ${pace.unsolved}${unit}・${pace.daysLeft}日）。`;
}

/** v0.14〜 Supplement・Column の進み具合（本編とは別の表） */
function useSuppProgress(store: Store, deck: Deck): DeckProgress | null {
  return useMemo(
    () => (deck === "kinfre" ? suppProgress(store.items, store.cards, logsOfDeck(store.logs, "kinfre")) : null),
    [store.items, store.cards, store.logs, deck],
  );
}

/** ホーム：表示中の教材の進み具合 */
export function DeckProgressCard({ store, deck }: { store: Store; deck: Deck }) {
  const p = useDeckProgress(store, deck);
  const supp = useSuppProgress(store, deck);
  const pace = useDeckPace(store, deck, p);
  if (p.total === 0) return null;
  const u = deck === "deru1000" ? "問" : "語";
  return (
    <section className="card progress-card" aria-label="教材の進み具合">
      <h2>
        教材の進み具合
        <span className="sub">
          （{deck === "deru1000" ? "文法" : "単語の本編"} {p.total}
          {u}）
        </span>
      </h2>
      <PctRow label="解いた" value={p.solved} total={p.total} />
      <PctRow label="習得" value={p.mastered} total={p.total} />
      <PctRow label="定着" value={p.known} total={p.total} tone="known" />
      <p className="sub">
        解いた {p.solved}/{p.total}
        {u}・習得 {p.mastered}
        {u}・定着 {p.known}
        {u}
      </p>
      <p className="pace">📅 {paceText(pace, u, store.settings.examDate, courseState(store.settings, Date.now()) !== null)}</p>
      {p.bands.length > 1 && <GaugeList bands={p.bands} />}
      {supp && supp.total > 0 && (
        <>
          <h3 className="supp-head">
            Supplement・Column<span className="sub">（{supp.total}問。上の本編の％には入れていません）</span>
          </h3>
          <GaugeList bands={supp.bands} />
        </>
      )}
      <p className="hint">解いた＝1回以上答えた。習得＝最後の回答が迷わず○（「難しい」は入れない）。定着＝最後が○で、次の復習まで3週間以上もつ見込み（記録画面の「覚えた」と同じ）。</p>
    </section>
  );
}

/** 語彙のレベルの一言 */
export function vocabLevelText(p: DeckProgress): string {
  if (p.total === 0) return "単語の教材がまだありません";
  const v = vocabLevel(p);
  if (!v.reached) return v.next ? `${v.next.label}の8割まで あと${v.nextShort}語` : "まだ出せません";
  return v.next ? `${v.reached.label}まで（${v.next.label}の8割まで あと${v.nextShort}語）` : `${v.reached.label}まで全部`;
}

/** Part 5 の一言 */
export function part5Text(e: Part5Estimate): string {
  if (e.basis === "none") return `初めて解いた問題が30問になったら出します（いま ${e.totalFirst}問）`;
  const head = `30問中 約${e.per30}問`;
  if (!e.next) return `${head}（${e.reached!.score}点の目安 ${e.reached!.correct}問に届いている）`;
  const reached = e.reached ? `${e.reached.score}点の目安に届き、` : "";
  return `${head}（${reached}${e.next.score}点の目安まで あと${e.next.gap}問）`;
}

/** ホーム：いまの実力の目安（教材を切り替えても同じ） */
export function ScoreSummaryCard({ store, onOpen }: { store: Store; onOpen: () => void }) {
  const kinfre = useDeckProgress(store, "kinfre");
  const part5 = usePart5(store);
  const latest = latestFullOfficial(store.mocks);
  const total = latest ? totalRange(latest) : undefined;
  return (
    <section className="card score-card" aria-label="いまの実力の目安">
      <h2>いまの実力の目安</h2>
      {latest && total ? (
        <p className="score-total">
          <span className="sub">合計（{latest.label || "公式問題集"}・{formatDayJa(latest.date)}）</span>
          <b>{rangeText(total)}</b>
          <span className="sub">
            L {rangeText(latest.l)}・R {rangeText(latest.r)}
          </span>
        </p>
      ) : (
        <p className="sub">合計の点は、公式問題集を通しで解いて点を入れると出ます。</p>
      )}
      <dl className="score-lines">
        <dt>語彙</dt>
        <dd>{vocabLevelText(kinfre)}</dd>
        <dt>Part 5</dt>
        <dd>{part5Text(part5)}</dd>
      </dl>
      <button className="btn ghost" onClick={onOpen}>
        くわしく見る・模試の点を入れる
      </button>
    </section>
  );
}
