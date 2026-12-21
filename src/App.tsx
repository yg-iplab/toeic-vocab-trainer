// 画面の切り替え
import { useEffect, useMemo, useState } from "react";
import { db } from "./data/db";
import { buildExamSet, examLimitMs, newExamId, type MockSet } from "./data/exam";
import { ensurePersisted, isStandalone } from "./data/persist";
import { pickActiveRound, pickNextRoundNo, roundDeck, roundLane, startMissedRound, startRound } from "./data/rounds";
import { logsOfDeck, newIntroducedOn, recentMissIds, roundStats } from "./data/stats";
import { localDay } from "./lib/date";
import { buildCourseGrammarSet, buildCoursePlan, courseExtraGrammar, courseExtraWords, courseState } from "./srs/course";
import { buildExamPlan, buildPlanExtraSet, buildPlanGrammarSet, buildPlanWordSet } from "./srs/plan";
import { buildDailySet, buildExtraSet, buildRoundSet, isSuppScope, poolOf, type RoundScope } from "./srs/session";
import { deckSettings, type Round } from "./types";
import { DbErrorScreen } from "./ui/DbErrorScreen";
import { Detail } from "./ui/Detail";
import { ExamResult } from "./ui/Exam";
import { Home } from "./ui/Home";
import { Records } from "./ui/Records";
import { Result } from "./ui/Result";
import { RoundSetup } from "./ui/RoundSetup";
import { Score } from "./ui/Score";
import { exportBackup, Settings } from "./ui/Settings";
import { useStore } from "./ui/store";
import { Study, type AnswerResult, type Session } from "./ui/Study";
import { TipsList } from "./ui/Tips";

type Tab = "home" | "records" | "settings";
type Screen =
  | { name: Tab }
  | { name: "roundSetup" }
  | { name: "tips" }
  | { name: "score" }
  | { name: "study"; session: Session }
  | { name: "result"; session: Session; results: AnswerResult[] }
  | { name: "detail"; id: string; back: Screen };

export default function App() {
  const store = useStore();
  const [screen, setScreen] = useState<Screen>({ name: "home" });
  const [studyKey, setStudyKey] = useState(0);
  const [standalone] = useState(isStandalone);

  // 起動のたびに「データを消さないで」と頼む
  useEffect(() => {
    void ensurePersisted();
  }, []);

  // 進行中の周回と「何周目」は、表示中の教材ごと
  const deck = store.settings.deck;
  const activeRound = pickActiveRound(store.rounds, deck);
  const nextNo = pickNextRoundNo(store.rounds, deck);
  // v0.14〜 単語の Supplement・Column の周回は本編と別の枠（始めても本編の周回は閉じない）
  const suppRound = deck === "kinfre" ? pickActiveRound(store.rounds, deck, "supp") : undefined;
  const suppNextNo = pickNextRoundNo(store.rounds, "kinfre", "supp");

  // v0.25〜 基礎固めコース。お休みの期間（pause）とコースのあいだは、試験日までの計画も教材ごとの今日の学習も出さない
  const today = localDay(Date.now());
  const cState = courseState(store.settings, Date.now());
  const makeCourse = (now: number) =>
    courseState(store.settings, now) === "course"
      ? buildCoursePlan({
          items: store.items,
          cards: store.cards,
          logs: store.logs,
          chapters: store.chapters,
          mocks: store.mocks,
          settings: store.settings,
          now,
          scheduler: store.scheduler,
        })
      : null;
  const course = useMemo(
    () => (store.loaded ? makeCourse(Date.now()) : null),
    [store.loaded, store.items, store.cards, store.logs, store.chapters, store.mocks, store.settings, store.scheduler, today],
  );

  // v0.15〜 試験日までの計画（今日の学習）。試験日を過ぎたら null で、教材ごとの今日の学習に戻る
  const makePlan = (now: number) =>
    store.settings.examPlan && courseState(store.settings, now) === null
      ? buildExamPlan({
          items: store.items,
          cards: store.cards,
          logs: store.logs,
          chapters: store.chapters,
          now,
          examDate: store.settings.examDate,
          scheduler: store.scheduler,
        })
      : null;
  const plan = useMemo(
    () => (store.loaded ? makePlan(Date.now()) : null),
    [store.loaded, store.items, store.cards, store.logs, store.chapters, store.settings, store.scheduler, today],
  );

  const begin = (session: Session) => {
    if (session.questions.length === 0) {
      alert("いま出せる問題がありません。教材の読み込みや設定を確かめてください。");
      return;
    }
    setStudyKey((k) => k + 1);
    setScreen({ name: "study", session });
  };

  const startDaily = () => {
    const now = Date.now();
    const deckLogs = logsOfDeck(store.logs, deck);
    const questions = buildDailySet({
      items: store.items,
      cards: store.cards,
      settings: store.settings,
      now,
      rng: Math.random,
      scheduler: store.scheduler,
      newIntroducedToday: newIntroducedOn(deckLogs, localDay(now)),
      recentMissIds: recentMissIds(deckLogs, now),
    });
    // 今日の分が終わっていたら、ホームの「今日の分は終わりました」に戻る
    if (questions.length === 0) return setScreen({ name: "home" });
    begin({ deck, mode: "daily", label: "今日の学習", questions });
  };

  const startExtra = () => {
    const questions = buildExtraSet({
      items: store.items,
      cards: store.cards,
      settings: store.settings,
      now: Date.now(),
      rng: Math.random,
      scheduler: store.scheduler,
    });
    if (questions.length === 0) {
      alert("いま追加で回せる語がありません（直前の1時間に答えた語は出しません）。");
      return;
    }
    begin({ deck, mode: "daily", label: "追加（期限前）", questions, extra: true });
  };

  // v0.15〜 試験日までの計画の1セット（単語・文法の復習）。Supplement の語も出すので、誤答も Supplement から選べるように
  const wordPool = () => poolOf(store.items, { ...store.settings, includeSupplement: true }, "kinfre");
  const startPlan = (step: "words" | "grammar") => {
    const { settings } = store;
    const c = makeCourse(Date.now());
    if (c) {
      const questions =
        step === "words"
          ? buildPlanWordSet(c.words, wordPool(), deckSettings(settings, "kinfre").setSize, settings.format, Math.random)
          : buildCourseGrammarSet(c.grammar, deckSettings(settings, "deru1000").setSize, Math.random);
      if (questions.length === 0) return setScreen({ name: "home" });
      begin({ deck: step === "words" ? "kinfre" : "deru1000", mode: "daily", label: step === "words" ? "今日の単語" : "今日の文法", questions, plan: step });
      return;
    }
    const p = makePlan(Date.now());
    const questions = !p
      ? []
      : step === "words"
        ? buildPlanWordSet(p.words, wordPool(), deckSettings(settings, "kinfre").setSize, settings.format, Math.random)
        : buildPlanGrammarSet(p.grammar, deckSettings(settings, "deru1000").setSize, Math.random);
    if (questions.length === 0) return setScreen({ name: "home" });
    begin({ deck: step === "words" ? "kinfre" : "deru1000", mode: "daily", label: step === "words" ? "今日の単語" : "文法の復習", questions, plan: step });
  };

  // v0.25〜 コースの「もう少し進める」（1日の量の外で、次の新しい語・問題）
  const startCourseExtra = (step: "words" | "grammar") => {
    const { settings } = store;
    const a = { items: store.items, logs: store.logs, settings };
    // v0.26〜 集中期間は今の周の続き（コースの計算が出す）。それより後は前と同じ
    const c = makeCourse(Date.now());
    const sprintExtra = c?.sprint ? c.extra : undefined;
    const questions =
      step === "words"
        ? buildPlanWordSet(
            { review: [], supp: [], main: sprintExtra?.words ?? courseExtraWords(a), again: [], done: 0, left: 0 },
            wordPool(),
            deckSettings(settings, "kinfre").setSize,
            settings.format,
            Math.random,
          )
        : buildCourseGrammarSet({ review: [], fresh: sprintExtra?.grammar ?? courseExtraGrammar(a) }, deckSettings(settings, "deru1000").setSize, Math.random);
    if (questions.length === 0) return setScreen({ name: "home" });
    begin({ deck: step === "words" ? "kinfre" : "deru1000", mode: "daily", label: step === "words" ? "もう少し進める（単語）" : "もう少し進める（文法）", questions, plan: step, extra: true });
  };

  const startPlanExtra = () => {
    const { settings } = store;
    const questions = buildPlanExtraSet(
      { cards: store.cards, now: Date.now(), examDate: settings.examDate, scheduler: store.scheduler },
      wordPool(),
      deckSettings(settings, "kinfre").setSize,
      settings.format,
      Math.random,
    );
    if (questions.length === 0) {
      alert("いま追加で回せる語がありません（直前の1時間に答えた語は出しません）。");
      return;
    }
    begin({ deck: "kinfre", mode: "daily", label: "追加（試験の日に忘れていそうな語）", questions, plan: "words", extra: true });
  };

  // Part 5 タイマー模試（v0.11〜）
  const startExam = (set: MockSet) => {
    const questions = buildExamSet(set, store.itemsById);
    const now = Date.now();
    begin({
      deck: "deru1000",
      mode: "exam",
      label: `タイマー模試：${set.label}`,
      questions,
      exam: { id: newExamId(now), setKey: set.key, limitMs: examLimitMs(questions.length) },
    });
  };

  const continueRound = async (r: Round) => {
    const fresh = (await db.rounds.get(r.rid!)) ?? r;
    const rDeck = roundDeck(fresh);
    // Supplement・Column の周回は、設定（今日の学習に入れるか）に関係なく、誤答も Supplement から選べるように
    const poolSettings = roundLane(fresh) === "supp" ? { ...store.settings, includeSupplement: true } : store.settings;
    const questions = buildRoundSet(fresh, store.itemsById, poolOf(store.items, poolSettings, rDeck), store.settings, Math.random);
    begin({ deck: rDeck, mode: "round", label: fresh.label, questions, rid: fresh.rid, roundNo: fresh.no });
  };

  const newRound = async (scope: RoundScope, label: string, order: Round["order"]) => {
    const r = await startRound(store.items, scope, label, order, Math.random, Date.now(), deck, isSuppScope(scope) ? "supp" : "main");
    await store.reload();
    await continueRound(r);
  };

  const missedRound = async (parent: Round, ids: string[]) => {
    const r = await startMissedRound(parent, ids, Date.now());
    await store.reload();
    await continueRound(r);
  };

  const finish = async (session: Session, results: AnswerResult[]) => {
    await store.reload();
    if (results.length === 0) setScreen({ name: "home" });
    else setScreen({ name: "result", session, results });
  };

  const tab: Tab | null = screen.name === "home" || screen.name === "records" || screen.name === "settings" ? screen.name : null;

  if (store.error) return <DbErrorScreen error={store.error} onRetry={store.reload} />;
  if (!store.loaded) return <div className="screen loading">読み込み中…</div>;

  let body;
  switch (screen.name) {
    case "home":
      body = (
        <Home
          store={store}
          plan={plan}
          course={course}
          courseState={cState}
          onCourseExtra={startCourseExtra}
          onPlan={startPlan}
          onPlanExtra={startPlanExtra}
          activeRound={activeRound}
          suppRound={suppRound}
          standalone={standalone}
          onDaily={startDaily}
          onExtra={startExtra}
          onContinueRound={continueRound}
          onNewRound={() => setScreen({ name: "roundSetup" })}
          onBackup={() => exportBackup(store)}
          onGoSettings={() => setScreen({ name: "settings" })}
          onOpenTips={() => setScreen({ name: "tips" })}
          onOpenScore={() => setScreen({ name: "score" })}
          onStartExam={startExam}
        />
      );
      break;
    case "records":
      body = <Records store={store} onOpen={(id) => setScreen({ name: "detail", id, back: screen })} onMissedRound={missedRound} />;
      break;
    case "settings":
      body = <Settings store={store} />;
      break;
    case "score":
      body = <Score store={store} onBack={() => setScreen({ name: "home" })} />;
      break;
    case "tips":
      body = <TipsList store={store} onBack={() => setScreen({ name: "home" })} />;
      break;
    case "roundSetup":
      body = (
        <RoundSetup
          store={store}
          activeRound={activeRound}
          nextNo={nextNo}
          suppRound={suppRound}
          suppNextNo={suppNextNo}
          onStart={newRound}
          onBack={() => setScreen({ name: "home" })}
        />
      );
      break;
    case "study":
      body = <Study key={studyKey} store={store} session={screen.session} onFinish={(res) => finish(screen.session, res)} />;
      break;
    case "result": {
      if (screen.session.mode === "exam") {
        body = (
          <ExamResult
            session={screen.session}
            results={screen.results}
            redo={(course ?? plan)?.grammar.review.length ?? 0}
            onRedo={() => startPlan("grammar")}
            onOpen={(id) => setScreen({ name: "detail", id, back: screen })}
            onHome={() => setScreen({ name: "home" })}
          />
        );
        break;
      }
      const round = screen.session.rid !== undefined ? store.rounds.find((r) => r.rid === screen.session.rid) : undefined;
      const missedIds = round ? (roundStats([round], store.logs)[0]?.missedIds ?? []) : [];
      body = (
        <Result
          session={screen.session}
          results={screen.results}
          round={round}
          roundMissedIds={missedIds}
          planLeft={(course ?? plan) && screen.session.plan && !screen.session.extra ? (course ?? plan)![screen.session.plan].left : undefined}
          onAgain={() => {
            const s = screen.session;
            if (s.mode === "round" && round) return void continueRound(round);
            if (s.plan) return s.extra ? (course ? startCourseExtra(s.plan) : startPlanExtra()) : startPlan(s.plan);
            return s.extra ? startExtra() : startDaily();
          }}
          onMissedRound={() => round && missedRound(round, missedIds)}
          onHome={() => setScreen({ name: "home" })}
          onOpen={(id) => setScreen({ name: "detail", id, back: screen })}
        />
      );
      break;
    }
    case "detail":
      body = <Detail key={screen.id} store={store} id={screen.id} onBack={() => setScreen(screen.back)} />;
      break;
  }

  return (
    <div className="app">
      <main>{body}</main>
      {tab && (
        <nav className="tabbar" aria-label="メニュー">
          {(
            [
              ["home", "ホーム", "⌂"],
              ["records", "記録", "☰"],
              ["settings", "設定", "⚙"],
            ] as const
          ).map(([name, label, icon]) => (
            <button key={name} className={tab === name ? "on" : ""} onClick={() => setScreen({ name })}>
              <span aria-hidden>{icon}</span>
              {label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
