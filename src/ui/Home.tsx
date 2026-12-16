// ホーム画面（上で「単語」「文法」を切り替える。記録は1つのまま）
import { useMemo, useState } from "react";
import { KINFRE_DATA_VERSION, staleKinfreCount, staleSuppCount, SUPP_DATA_VERSION, versionLabel } from "../data/dataVersion";
import { saveSettings } from "../data/db";
import { formatDuration, studyTimeSummary } from "../data/pace";
import { dayStats, logsOfDeck, newIntroducedOn, unit } from "../data/stats";
import { daysUntil, formatDayJa, localDay, streakDays } from "../lib/date";
import { nextTrial, trialRows, type CoursePlan, type CourseState } from "../srs/course";
import type { ExamPlan } from "../srs/plan";
import { dailyLeft, poolOf } from "../srs/session";
import type { MockSet } from "../data/exam";
import { deckSettings, type Deck, type KinfreFormat, type Round } from "../types";
import { BackupPlaceHint, ProgressBar } from "./components";
import { ExamCard } from "./Exam";
import { CourseCard, PauseCard, TrialCard } from "./Course";
import { PlanCard } from "./Plan";
import { DeckProgressCard, ScoreSummaryCard } from "./Progress";
import { backupDoneMessage, type BackupDone } from "./Settings";
import type { Store } from "./store";

const BACKUP_REMIND_DAYS = 3;

export const DECK_LABEL: Record<Deck, string> = { kinfre: "単語", deru1000: "文法 Part 5" };

export function Home({
  store,
  plan,
  course,
  courseState,
  onCourseExtra,
  onPlan,
  onPlanExtra,
  activeRound,
  suppRound,
  standalone,
  onDaily,
  onExtra,
  onContinueRound,
  onNewRound,
  onBackup,
  onGoSettings,
  onOpenTips,
  onOpenScore,
  onStartExam,
}: {
  store: Store;
  plan: ExamPlan | null; // 試験日までの計画（v0.15〜。null なら教材ごとの今日の学習）
  course: CoursePlan | null; // v0.25〜 基礎固めコース（コースの開始日から）
  courseState: CourseState | null; // v0.25〜 pause＝お休みの期間、course＝コース中
  onCourseExtra: (step: "words" | "grammar") => void;
  onPlan: (step: "words" | "grammar") => void;
  onPlanExtra: () => void;
  activeRound?: Round;
  suppRound?: Round; // v0.14〜 Supplement・Column の周回（本編の周回と別に進む）
  standalone: boolean;
  onDaily: () => void;
  onExtra: () => void; // 今日の分が終わったあと、期限前の語を追加で回す
  onContinueRound: (r: Round) => void;
  onNewRound: () => void;
  onBackup: () => Promise<BackupDone | null>; // 書き出したファイル名と渡し方（キャンセルなら null）
  onGoSettings: () => void;
  onOpenTips: () => void;
  onOpenScore: () => void; // いまの実力の目安（v0.10〜）
  onStartExam: (set: MockSet) => void; // Part 5 タイマー模試（v0.11〜）
}) {
  const now = Date.now();
  const today = localDay(now);
  const { settings } = store;
  const deck = settings.deck;
  const u = unit(deck);
  const { setSize, newStartNo } = deckSettings(settings, deck);
  const daysLeft = daysUntil(settings.examDate, now);
  const pool = poolOf(store.items, settings);
  const deckLogs = logsOfDeck(store.logs, deck);
  const { due, newLeft } = dailyLeft({
    items: store.items,
    cards: store.cards,
    settings,
    now,
    scheduler: store.scheduler,
    newIntroducedToday: newIntroducedOn(deckLogs, today),
  });
  const doneToday = due === 0 && newLeft === 0;
  const noun = deck === "deru1000" ? "問題" : "語"; // 画面の言い方（数えるときの「問」「語」とは別）
  const todayStat = dayStats(deckLogs, today);
  const streak = streakDays(
    store.logs.map((l) => l.day),
    now,
  );
  const studyToday = studyTimeSummary(store.logs, now).today; // 単語と文法の合計（v0.11〜）
  const missedEver = pool.filter((i) => (store.cards.get(i.id)?.miss_count ?? 0) > 0).length;
  const hasItems = store.items.some((i) => i.deck === deck);
  const staleWords = deck === "kinfre" ? staleKinfreCount(store.items) : 0; // v0.13〜 古い版の章ファイルから読み込んだ語
  const staleSupp = deck === "kinfre" ? staleSuppCount(store.items) : 0; // v0.14〜 写真から作り直す前の Supplement

  const daysSinceBackup = store.lastBackupAt ? Math.floor((now - store.lastBackupAt) / 86400000) : null;
  const needBackup = store.logs.length > 0 && (daysSinceBackup === null || daysSinceBackup >= BACKUP_REMIND_DAYS);
  const [backupDone, setBackupDone] = useState<string | null>(null);
  const backup = async () => {
    const done = await onBackup();
    if (done) setBackupDone(backupDoneMessage(done.name, settings.backupPlace, done.via));
  };

  const update = async (patch: Partial<typeof settings>) => {
    await saveSettings({ ...settings, ...patch });
    await store.reload();
  };

  // v0.25〜 実力試しの予定（コースを使っているときだけ）。試験日を過ぎたら、いちばん上に次の実力試しを出す
  const trials = useMemo(
    () => (settings.course ? trialRows(settings.trials, store.mocks, settings.coursePause || settings.courseStart) : []),
    [settings.course, settings.trials, settings.coursePause, settings.courseStart, store.mocks],
  );
  const next = nextTrial(trials);
  const guided = courseState !== null; // お休み・コースのあいだは、教材ごとの今日の学習を出さない

  return (
    <div className="screen home">
      {daysLeft < 0 && next ? (
        <section className="card exam">
          <p className="exam-label">
            次の実力試し：{next.trial.label}・{formatDayJa(next.date)}
          </p>
          <p className="exam-days">{daysUntil(next.date, now) > 0 ? <>あと <b>{daysUntil(next.date, now)}</b> 日</> : daysUntil(next.date, now) === 0 ? "今日が実力試し" : "予定の日を過ぎています"}</p>
        </section>
      ) : (
        <section className="card exam">
          <p className="exam-label">TOEIC {formatDayJa(settings.examDate)}</p>
          <p className="exam-days">{daysLeft > 0 ? <>あと <b>{daysLeft}</b> 日</> : daysLeft === 0 ? "今日が本番" : "試験日を過ぎています"}</p>
        </section>
      )}

      {!standalone && (
        <section className="card notice">
          <p>
            <b>ホーム画面に追加して使ってください。</b>
            Safari の共有ボタン →「ホーム画面に追加」。追加したアプリの中で教材を読み込むと、記録が消えにくくなります。
          </p>
        </section>
      )}

      {needBackup && (
        <section className="card warn">
          <p>
            {daysSinceBackup === null ? "まだバックアップがありません。" : `最後のバックアップから${daysSinceBackup}日たちました。`}
            記録を守るために書き出しておきましょう。
          </p>
          <BackupPlaceHint place={settings.backupPlace} />
          <button className="btn small" onClick={backup}>
            いま書き出す
          </button>
        </section>
      )}

      {backupDone && (
        <section className="card notice" role="status">
          <p>{backupDone}</p>
        </section>
      )}

      {staleWords > 0 && (
        <section className="card warn stale-data">
          <p>
            <b>単語の教材データが古い版です（{staleWords}語）。</b>
            訳・例文・右欄の補足・品詞を直した章ファイル（{versionLabel(KINFRE_DATA_VERSION)} 版）があります。設定 →「教材データを読み込む」で Drive の <code>kinfre/chapters</code> の .md（本編10本）を選び直してください。学習の記録はそのままです。
          </p>
          <button className="btn small" onClick={onGoSettings}>
            設定を開く
          </button>
        </section>
      )}

      {staleSupp > 0 && (
        <section className="card warn stale-data">
          <p>
            <b>Supplement の教材データが古い版です（{staleSupp}語）。</b>
            Supplement 1〜7・Column 2 の新しい章ファイル（{versionLabel(SUPP_DATA_VERSION)} 版。本に品詞・例文が無い語に、用法・例文・TOEICでの出方・覚え方を足した版）があります。設定 →「教材データを読み込む」で Drive の <code>kinfre/chapters</code> の s01〜s07・c02 の .md（8本）を選び直してください。語の番号は前の版と同じなので、Supplement の学習記録もそのまま引き継がれます。
          </p>
          <button className="btn small" onClick={onGoSettings}>
            設定を開く
          </button>
        </section>
      )}

      {courseState === "pause" && <PauseCard store={store} />}

      {course && store.items.length > 0 && (
        <CourseCard
          store={store}
          course={course}
          onWords={() => onPlan("words")}
          onGrammar={() => onPlan("grammar")}
          onWordsExtra={() => onCourseExtra("words")}
          onGrammarExtra={() => onCourseExtra("grammar")}
          onStartExam={onStartExam}
          onFormat={(format) => update({ format })}
        />
      )}

      {guided && <TrialCard rows={trials} onOpenScore={onOpenScore} />}

      {plan && store.items.length > 0 && (
        <PlanCard
          store={store}
          plan={plan}
          onWords={() => onPlan("words")}
          onGrammar={() => onPlan("grammar")}
          onExtra={onPlanExtra}
          onStartExam={onStartExam}
          onFormat={(format) => update({ format })}
          onGoSettings={onGoSettings}
        />
      )}

      <div className="seg deck-switch" role="group" aria-label="教材">
        {(["kinfre", "deru1000"] as const).map((d) => (
          <button key={d} className={deck === d ? "on" : ""} aria-pressed={deck === d} onClick={() => deck !== d && update({ deck: d })}>
            {DECK_LABEL[d]}
          </button>
        ))}
      </div>

      {!hasItems ? (
        <section className="card">
          <h2>はじめに</h2>
          <ol className="steps">
            <li>「設定」→「教材データを読み込む」</li>
            <li>
              Drive の <code>{deck === "deru1000" ? "deru1000/chapters" : "kinfre/chapters"}</code> の章ファイル（.md）をまとめて選ぶ
            </li>
            <li>ホームに戻って「周回を始める」</li>
          </ol>
          <button className="btn" onClick={onGoSettings}>
            設定を開く
          </button>
        </section>
      ) : (
        <>
          {!plan && !guided && (
            <section className={`card ${doneToday ? "done-today" : ""}`}>
              <h2>今日の学習</h2>
              <p className="kpi">
                復習の時期が来た{noun} <b>{due}</b>
                <span className="sub">
                  今日の新しい{noun} あと {newLeft}・今日 {todayStat.answered}問・正解 {todayStat.correct}
                </span>
              </p>
              {deck === "kinfre" && (
                <div className="seg" role="group" aria-label="出題形式">
                  {(["mc", "flip"] as KinfreFormat[]).map((f) => (
                    <button key={f} className={settings.format === f ? "on" : ""} onClick={() => update({ format: f })}>
                      {f === "mc" ? "4択" : "めくる"}
                    </button>
                  ))}
                </div>
              )}
              {doneToday ? (
                <>
                  <p className="done-msg" role="status">
                    ✅ 今日の分は終わりました
                  </p>
                  <p className="hint">
                    時期が来た復習も、今日の新しい{noun}も残っていません。余った時間は公式問題集に回してかまいません。期限前の{noun}を回したいときだけ、下のボタンを押してください（試験の日に忘れかけていそうな{noun}から出ます）。
                  </p>
                  <button className="btn ghost" onClick={onExtra}>
                    追加で回す（期限前の{noun}・{setSize}問）
                  </button>
                </>
              ) : (
                <>
                  <button className="btn big" onClick={onDaily}>
                    今日の学習（{Math.min(setSize, due + newLeft)}問）
                  </button>
                  <p className="hint">
                    時期が来た復習を先に（1セットの約{Math.round(settings.reviewRatio * 10)}割まで）、残りに新しい{noun}
                    {deck === "kinfre" && newStartNo > 1 ? `（${newStartNo}番から）` : ""}が出ます。両方なくなったら今日の分は終わりです。
                    {deck === "deru1000" && `目安は1問${deckSettings(settings, deck).hardMs / 1000}秒以内。`}
                  </p>
                </>
              )}
            </section>
          )}

          <section className="card">
            <h2>周回</h2>
            {plan && <p className="sub">試験日までは、上の「今日の学習」だけで足ります。周回は、範囲を決めて回したい日に。</p>}
            {course && <p className="sub">基礎固めは、上の「今日の学習」だけで足ります。周回は、範囲を決めて回したい日に。</p>}
            {activeRound ? (
              <>
                <p className="round-label">{activeRound.label}</p>
                <ProgressBar value={activeRound.cursor} max={activeRound.itemIds.length} label="周回の進み具合" />
                <p className="sub">
                  {activeRound.cursor} / {activeRound.itemIds.length} {u}
                </p>
                <button className="btn big" onClick={() => onContinueRound(activeRound)}>
                  続きから（{Math.min(setSize, activeRound.itemIds.length - activeRound.cursor)}問）
                </button>
                <button className="btn ghost" onClick={onNewRound}>
                  別の周回を始める
                </button>
              </>
            ) : (
              <>
                <p className="sub">1周目・2周目と、範囲を決めて順番に回します。</p>
                <button className="btn big" onClick={onNewRound}>
                  周回を始める
                </button>
              </>
            )}
            {suppRound && (
              <div className="supp-round">
                <p className="round-label">{suppRound.label}</p>
                <ProgressBar value={suppRound.cursor} max={suppRound.itemIds.length} label="Supplement の周回の進み具合" />
                <p className="sub">
                  {suppRound.cursor} / {suppRound.itemIds.length} {u}（本編の周回とは別に進みます）
                </p>
                <button className="btn" onClick={() => onContinueRound(suppRound)}>
                  Supplement の続きから（{Math.min(setSize, suppRound.itemIds.length - suppRound.cursor)}問）
                </button>
              </div>
            )}
          </section>

          {deck === "deru1000" && <ExamCard store={store} onStart={onStartExam} />}

          {deck === "deru1000" && (
            <section className="card">
              <h2>解き方</h2>
              {store.tips.size > 0 ? (
                <button className="btn ghost" onClick={onOpenTips}>
                  📖 解き方を読む（{store.tips.size}本）
                </button>
              ) : (
                <p className="sub">
                  設定 →「教材データを読み込む」で Drive の <code>deru1000/tips/</code> の .md も選ぶと、章ごとの解き方を読めます（回答後の「この章の解き方」からも開けます）。
                </p>
              )}
            </section>
          )}

          <DeckProgressCard store={store} deck={deck} />

          <ScoreSummaryCard store={store} onOpen={onOpenScore} />

          <section className="card stats-row">
            <div>
              <b>{streak}</b>
              <span>連続日数</span>
            </div>
            <div>
              <b>{formatDuration(studyToday)}</b>
              <span>今日の学習時間</span>
            </div>
            <div>
              <b>{missedEver}</b>
              <span>ミスした{deck === "deru1000" ? "問題" : "語"}</span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
