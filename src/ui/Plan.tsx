// ホーム：試験日までの計画で出す「今日の学習」（v0.15〜。中身の計算は srs/plan.ts）
import { useMemo } from "react";
import { setMeta } from "../data/db";
import { examLimitMs, formatMinSec, type MockSet } from "../data/exam";
import { isMastered, lastAnswerById, pct } from "../data/progress";
import { localDay } from "../lib/date";
import { levelScore, listenFiles, PLAN_LEVEL_MAX, secPerAnswer, type ExamPlan } from "../srs/plan";
import { deckSettings, type Item, type KinfreFormat, type ReviewLog } from "../types";
import { ProgressBar } from "./components";
import { LISTENED_META_KEY, type Store } from "./store";

export type PlanGauge = { label: string; total: number; mastered: number };

/** 計画で上げたい範囲の習得率：600点まで・Supplement と Column・730点レベル（v0.18〜。レベルの書いていない教材は「本編」だけ） */
export function planGauges(items: Item[], logs: ReviewLog[]): PlanGauge[] {
  const last = lastAnswerById(logs);
  const base: PlanGauge = { label: "本編", total: 0, mastered: 0 };
  const supp: PlanGauge = { label: "Supplement・Column", total: 0, mastered: 0 };
  const top: PlanGauge = { label: `${PLAN_LEVEL_MAX}点レベル`, total: 0, mastered: 0 };
  let maxBase = 0;
  for (const i of items) {
    if (i.deck !== "kinfre") continue;
    const level = levelScore(i) ?? 0;
    const g = i.part !== "main" ? supp : level < PLAN_LEVEL_MAX ? base : level === PLAN_LEVEL_MAX ? top : undefined;
    if (!g) continue;
    if (g === base) maxBase = Math.max(maxBase, level);
    g.total++;
    if (isMastered(last.get(i.id))) g.mastered++;
  }
  if (maxBase > 0) base.label = `${maxBase}点まで`;
  return [base, supp, top].filter((g) => g.total > 0);
}

/** 新しい本編の語の呼び方（全部同じレベルなら「730点レベル」） */
export function mainLabel(list: Item[]): string {
  const levels = new Set(list.map((i) => (i.deck === "kinfre" ? levelScore(i) : undefined)));
  const [only] = levels;
  return levels.size === 1 && only ? `${only}点レベル` : "本編の新しい語";
}

/** 単語を再開する日（試験の次の日）を「12/20」の形で */
function wordsBackDay(examDate: string): string {
  const [y, m, d] = examDate.split("-").map(Number);
  const next = new Date(y, m - 1, d + 1);
  return `${next.getMonth() + 1}/${next.getDate()}`;
}

export const about = (sec: number) => `約${Math.max(1, Math.round(sec / 60))}分`;

/** 1段（見出し・進み具合・説明・ボタン） */
export function Step({
  no,
  title,
  done,
  total,
  unit,
  finished,
  children,
}: {
  no: string;
  title: string;
  done?: number;
  total?: number;
  unit?: string;
  finished: boolean;
  children: React.ReactNode;
}) {
  return (
    <li className={`plan-step ${finished ? "finished" : ""}`}>
      <p className="plan-head">
        <b>
          {finished ? "✅" : no} {title}
        </b>
        {total !== undefined && total > 0 && (
          <span className="plan-count">
            {done} / {total}
            {unit}
          </span>
        )}
      </p>
      {total !== undefined && total > 0 && <ProgressBar value={done ?? 0} max={total} label={`${title}の進み具合`} />}
      {children}
    </li>
  );
}

export function PlanCard({
  store,
  plan,
  onWords,
  onGrammar,
  onExtra,
  onStartExam,
  onFormat,
  onGoSettings,
}: {
  store: Store;
  plan: ExamPlan;
  onWords: () => void;
  onGrammar: () => void;
  onExtra: () => void;
  onStartExam: (set: MockSet) => void;
  onFormat: (f: KinfreFormat) => void;
  onGoSettings: () => void;
}) {
  const now = Date.now();
  const today = localDay(now);
  const { settings } = store;
  const { words, wordsOff, mocks, grammar, listen, phase } = plan;
  const gauges = useMemo(() => planGauges(store.items, store.logs), [store.items, store.logs]);
  const wordSec = useMemo(() => secPerAnswer(store.logs, "kinfre", now), [store.logs, today]);
  const deruSec = useMemo(() => secPerAnswer(store.logs, "deru1000", now), [store.logs, today]);
  const audio = useMemo(() => (listen ? listenFiles(listen, store.audioSegs) : undefined), [listen?.from, listen?.to, store.audioSegs]);
  const listened = store.listened.includes(today);
  const hasWords = store.items.some((i) => i.deck === "kinfre");
  const hasDeru = store.items.some((i) => i.deck === "deru1000");
  const setSize = deckSettings(settings, "kinfre").setSize;
  const deruSize = deckSettings(settings, "deru1000").setSize;
  const allDone = words.left === 0 && mocks.left === 0 && grammar.left === 0 && (!listen || listened);

  const toggleListened = async () => {
    const days = listened ? store.listened.filter((d) => d !== today) : [...store.listened, today];
    await setMeta(LISTENED_META_KEY, days.slice(-60));
    await store.reload();
  };

  const wordParts =
    phase === "build"
      ? [
          words.review.length && `復習 ${words.review.length}`,
          words.supp.length && `Supplement・Column ${words.supp.length}`,
          words.main.length && `${mainLabel(words.main)} ${words.main.length}`,
          words.again.length && `今日のミスをもう一度 ${words.again.length}`,
        ]
      : [
          words.review.length && `${phase === "eve" ? "ミスした語・あやふやな語" : "忘れていそうな語を軽く"} ${words.review.length}`,
          words.again.length && `今日のミスをもう一度 ${words.again.length}`,
        ];
  let step = 0;
  const no = () => "①②③④"[step++];

  return (
    <section className={`card plan-card ${allDone ? "done-today" : ""}`} aria-label="今日の学習">
      <h2>
        今日の学習
        <span className="sub">
          {phase === "build" ? `（試験まで あと${plan.daysLeft}日）` : phase === "eve" ? "（前日：ミスの総復習）" : "（当日：軽く確かめる）"}
        </span>
      </h2>

      {gauges.length > 0 && !wordsOff && (
        <div className="plan-gauges" role="group" aria-label="習得率">
          {gauges.map((g) => (
            <div className="plan-gauge" key={g.label}>
              <span className="plan-gauge-label">{g.label}</span>
              <div className="progress" role="progressbar" aria-valuenow={g.mastered} aria-valuemax={g.total} aria-label={`${g.label}の習得率 ${pct(g.mastered, g.total)}%`}>
                <div className="progress-fill" style={{ width: `${pct(g.mastered, g.total)}%` }} />
              </div>
              <span className="plan-gauge-num">
                <b>{pct(g.mastered, g.total)}</b>%
              </span>
            </div>
          ))}
          <p className="hint">習得率＝最後の回答が、迷わず○だった割合</p>
        </div>
      )}

      {hasWords && wordsOff && <p className="sub">いまは文法に集中。単語は {wordsBackDay(settings.examDate)} から再開します（これまでの記録は残っています）。</p>}

      <ol className="plan-steps">
        {hasWords && !wordsOff && (
          <Step no={no()} title="単語" done={words.done} total={words.done + words.left} unit="語" finished={words.left === 0}>
            {words.left > 0 ? (
              <>
                <p className="sub">
                  {wordParts.filter(Boolean).join("・")}（{about(words.left * wordSec)}）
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
              <button className="btn ghost" onClick={onExtra}>
                追加で回す（試験の日に忘れていそうな{setSize}語）
              </button>
            )}
            {plan.missingSupp.length > 0 && (
              <p className="sub">
                まだ読み込んでいない章ファイル：{plan.missingSupp.join("・")}
                <button className="link" onClick={onGoSettings}>
                  設定で読み込む
                </button>
              </p>
            )}
          </Step>
        )}

        {mocks.total > 0 && (
          <Step no={no()} title="タイマー模試" done={mocks.doneToday} total={mocks.doneToday + mocks.left} unit="セット" finished={mocks.left === 0 && (phase === "build" || !mocks.next)}>
            <p className="sub">
              全{mocks.total}セットのうち {mocks.finished}セット済み
              {mocks.next && mocks.left > 0 && `（1セット ${formatMinSec(examLimitMs(mocks.next.ids.length))}）`}
              {mocks.next && phase !== "build" && mocks.left === 0 && "。今日は復習を先に"}
            </p>
            {mocks.next && (
              <button className={`btn ${mocks.left > 0 ? "big" : "ghost"}`} onClick={() => onStartExam(mocks.next!)}>
                {mocks.next.label}をはじめる（{mocks.next.ids.length}問）
              </button>
            )}
          </Step>
        )}

        {hasDeru && (phase !== "day" || wordsOff) && (
          <Step no={no()} title="文法の復習" done={grammar.done} total={grammar.done + grammar.left} unit="問" finished={grammar.left === 0 && grammar.done > 0}>
            {grammar.left > 0 ? (
              <>
                <p className="sub">
                  {[grammar.review.length && `間違えた・遅かった問題 ${grammar.review.length}`, grammar.similar.length && `類題 ${grammar.similar.length}`]
                    .filter(Boolean)
                    .join("・")}
                  （{about(grammar.left * deruSec)}）
                </p>
                <button className="btn big" onClick={onGrammar}>
                  文法の復習をやる（{Math.min(deruSize, grammar.left)}問）
                </button>
              </>
            ) : (
              grammar.done === 0 && <p className="sub">タイマー模試で間違えた問題と、その類題が出ます。</p>
            )}
          </Step>
        )}

        {listen && (
          <Step no={no()} title={`聞く：${listen.from}–${listen.to}`} finished={listened}>
            <p className="sub">
              本編の例文の音声
              {audio && audio.files.length > 0 && `（ファイル ${audio.files.join("・")}、約${audio.minutes}分）`}
              。いつもの音声アプリで、すき間時間に
            </p>
            <button className="btn ghost" aria-pressed={listened} onClick={toggleListened}>
              {listened ? "「聞いた」を取り消す" : "聞いた"}
            </button>
          </Step>
        )}
      </ol>

      {allDone && (
        <p className="done-msg" role="status">
          ✅ 今日の分は終わりました
        </p>
      )}
      <p className="hint">
        {wordsOff
          ? phase === "build"
            ? "1日の量は、試験の前々日までにタイマー模試が終わるように割っています。できなかった分は、次の日からに割り直します。"
            : phase === "eve"
              ? mocks.left > 0
                ? "先にタイマー模試を解くと、間違えた問題も総復習に入ります。総復習は最後に間違えた問題から出るので、途中でやめてもかまいません。"
                : "間違えた問題の総復習です。最後に間違えた問題から出るので、途中でやめてもかまいません。"
              : "間違えた問題だけを軽く。"
          : phase === "build"
          ? "1日の量は、試験の前々日までに新しい語とタイマー模試が終わるように割っています。できなかった分は、次の日からに割り直します。"
          : phase === "eve"
            ? "新しい語は出ません。試験の日に忘れていそうな順に出るので、途中でやめてもかまいません。"
            : "新しい語は出ません。忘れていそうな語だけを軽く。"}
      </p>
    </section>
  );
}
