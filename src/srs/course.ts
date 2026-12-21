// 基礎固めコース（v0.25〜）：コースの開始日から、単語と文法を本の順に1からもう一度通す
// - 単語：600点 → 730点 → Supplement・Column → 860点 → 990点 の順に、1日の決まった数だけ「コースで初めて出す語」を出し、
//   コースで出した語の復習（時期が来た語を、いま忘れていそうな順に上限まで）と、今日間違えた語のもう1回
// - 文法：第1章〜第7章の問題を本の順に1日の決まった数だけ。章に入る日は先に解き方を読む。章が終わったらタイマー模試を1日1セット。
//   間違えた・遅かった問題の解き直し
// - 1日の量は期間ごとに決まった数（COURSE_PACES）。やらなかった日の分を次の日に足さない（終わる日が後ろへずれるだけ）
// - 日曜と実力試しの日は、新しい語・問題を出さず、その週のミスの総復習だけ
// - 記録は消さない。コースの前に解いた語も、コースの順番が来たら「コースで初めて」として出す（すぐ答えられれば早く進む）
// - v0.26〜 インプットの集中期間（コースの開始日〜INPUT_SPRINT.goal）：単語（990点レベルを除く）と文法の章の問題を「周」で回す。
//   1周目は全部、2周目からは前の周のあいだに一度でも×か「難しい」だったもの（復習で答えた分も含む）だけ。
//   1日の量は、今の周の残り ÷ その周の目標日までの学習日（毎朝計算し直す。やらなかった日の分は残りの日に割り振る）
import type { FSRS } from "ts-fsrs";
import { examRuns, mockSets } from "../data/exam";
import { visibleMocks } from "../data/mocks";
import { addDays, addMonths, dayDiff } from "../data/pace";
import { localDay } from "../lib/date";
import { shuffle, type Rng } from "../lib/random";
import type { CardState, ChapterInfo, DeruItem, Item, KinfreItem, MockScore, Question, ReviewLog, Settings, Trial } from "../types";
import { levelScore, PLAN_LEVEL_MAX, PLAN_SUPP_ORDER, type MockPlan, type WordPlan } from "./plan";
import { retrievability } from "./scheduler";
import { isMockChapter, makeQuestion } from "./session";

/** 期間ごとの1日の量（新しく出す数）。from の日から次の期間の前日まで */
export type CoursePace = { from: string; words: number; grammar: number; minutes: number; note: string };

/**
 * 2026-12-16 決定の週の勉強時間（career-ip 学習計画 5-3）に合わせた、アプリの1日の量。
 * TOEIC の時間の半分弱をアプリに、残りを公式問題集の読み込みに回す。1語25〜30秒・1問45秒ほど（12/1〜12/7 の記録）
 */
export const COURSE_PACES: CoursePace[] = [
  { from: "2026-12-21", words: 20, grammar: 10, minutes: 40, note: "TOEICは週12h・平日1.5h" },
  { from: "2027-02-06", words: 30, grammar: 15, minutes: 55, note: "TOEICは週18h・平日2h" },
  { from: "2027-04-01", words: 15, grammar: 8, minutes: 30, note: "入社直後・週10h・平日1h" },
  { from: "2027-05-01", words: 25, grammar: 12, minutes: 45, note: "TOEICは週17h・平日2h" },
];
/** 復習の上限＝その日の新しい数 × これ（単語・文法） */
export const COURSE_WORD_REVIEW_RATE = 1.5;
export const COURSE_GRAMMAR_REVIEW_RATE = 1;
/** 総復習の日（日曜・実力試しの日）の復習の上限は、いつもの上限 × これ */
export const COURSE_REST_REVIEW_RATE = 2;
/** 新しいものを出さない曜日（0＝日曜） */
export const COURSE_REST_DOW = 0;
/** タイマー模試（章が全部終わってから）：1日のセット数 */
export const COURSE_MOCKS_PER_DAY = 1;
/** 「もう少し進める」で足す数 */
export const COURSE_EXTRA = { words: 10, grammar: 5 };
/** 「この週のミス」を見る日数 */
export const COURSE_WEEK_DAYS = 7;

/**
 * v0.26〜 インプットの集中期間（2026-12-22 の依頼：12/26〜2/28 に単語と文法のインプットを何周かして、ある程度終わらせる）。
 * 期間はコースの開始日〜設定「インプットの目標日」（既定 2027-02-27。空なら集中期間なし＝v0.25 のまま）。
 * この期間の TOEIC は、アプリ＋公式13 TEST1 の読み込み・聞き込みを少しずつ。
 * 周ごとの目標日は目標日から数える：1周目 21日前（2/6）→ 2周目 7日前（2/20）→ 3周目から 目標日。過ぎたら次の目標日で割る。
 * 12/26〜2/27 を本番と同じ量（単語1776・文法659）で回した試算で、1日 約45〜50分に平らになる割り方（DESIGN.md §36）
 */
export const SPRINT_CYCLE_OFFSETS = [-21, -7, 0];
/** 集中期間の1日の新しい数（周の残りから出す数）の下限・上限 */
export const SPRINT_NEW = { words: { min: 10, max: 80 }, grammar: { min: 5, max: 30 } };
/** 集中期間の復習の上限（学習日）。日曜・実力試しの日は × COURSE_REST_REVIEW_RATE */
export const SPRINT_REVIEW_MAX = { words: 40, grammar: 15 };
/** 集中期間で出さない単語のレベル（これより上の本編は、集中期間のあとに） */
export const SPRINT_LEVEL_MAX = 860;

export type CourseState = "pause" | "course";

/** 今日はコースのどの期間か（null＝コースを使わない／まだ休みの前） */
export function courseState(s: Pick<Settings, "course" | "coursePause" | "courseStart">, now: number): CourseState | null {
  if (!s.course) return null;
  const today = localDay(now);
  if (today >= s.courseStart) return "course";
  if (s.coursePause && today >= s.coursePause) return "pause";
  return null;
}

/** その日の1日の量 */
export function paceOn(day: string): CoursePace {
  let p = COURSE_PACES[0];
  for (const x of COURSE_PACES) if (x.from <= day) p = x;
  return p;
}

// ---- 実力試し ----

/** 回の名前をくらべる形に（空白・全角・「TEST」「テスト」「T」の書き方のちがいをそろえる） */
export function trialKey(label: string): string {
  return label
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/test|テスト/g, "t");
}

export type TrialRow = {
  trial: Trial;
  date: string; // 解く日（予定と、前の回から1か月以上あける決まりの遅いほう）
  doneOn?: string; // 点を入れた日
  shifted: boolean; // 前の回がずれたので、予定より後ろになった
};

/**
 * 実力試しの予定と結果。点（公式問題集・そのほか）を、同じ回の名前で、コースの休みの日以降に入れたら終わり。
 * 前の回（終わっていればその日、まだなら解く日）から1か月以上あける
 */
export function trialRows(trials: Trial[], mocks: MockScore[], since: string): TrialRow[] {
  const done = new Map<string, string>();
  for (const m of visibleMocks(mocks)) {
    if (m.kind === "ip" || m.date < since) continue;
    const k = trialKey(m.label);
    if (!done.has(k) || m.date < done.get(k)!) done.set(k, m.date);
  }
  const rows: TrialRow[] = [];
  let prev: string | undefined;
  for (const t of trials.filter((t) => t.label.trim() && t.date)) {
    const earliest = prev ? addMonths(prev, 1) : t.date;
    const date = earliest > t.date ? earliest : t.date;
    const doneOn = done.get(trialKey(t.label));
    rows.push({ trial: t, date, doneOn, shifted: date !== t.date });
    prev = doneOn ?? date;
  }
  return rows;
}

/** 次に解く回（全部終わっていれば undefined） */
export function nextTrial(rows: TrialRow[]): TrialRow | undefined {
  return rows.find((r) => !r.doneOn);
}

// ---- 1日の組み立て ----

export type CourseDay = "study" | "rest" | "trial";

export type CourseGrammar = {
  review: Item[]; // 間違えた・遅かった問題の解き直し
  fresh: Item[]; // 今日まだ出す、コースで初めての問題（本の順）
  done: number; // 今日答えた数（タイマー模試を除く）
  left: number;
};

export type CourseProgress = { done: number; total: number };

export type CoursePlan = {
  day: CourseDay;
  trialToday?: TrialRow;
  pace: CoursePace;
  dayNo: number; // コースの何日目か（1〜）
  words: WordPlan; // main＝今日まだ出す、コースで初めての語（本の順）。supp は使わない
  grammar: CourseGrammar;
  mocks: MockPlan; // 章が全部終わってから
  startsChapter?: { key: string; label: string; order: number }; // 今日から入る章（先に解き方を読む）
  progress: { words: CourseProgress; grammar: CourseProgress; mocks: CourseProgress };
  finish: { words?: string; grammar?: string }; // 第1周が終わる見込みの日（いまの量のまま）
  trials: TrialRow[];
  sprint?: { goal: string; words: SprintDeck; grammar: SprintDeck }; // v0.26〜 集中期間のときだけ
  extra: { words: KinfreItem[]; grammar: DeruItem[] }; // 「もう少し進める」で出すもの
};

/** 集中期間の、教材ごとの周の様子 */
export type SprintDeck = {
  no: number; // 今の周
  done: number; // 今の周で出した数
  total: number; // 今の周の数
  end: string; // 今の周の目標日
  quota: number; // 今日の新しい数（周の残りから）
  days: number; // 目標日までの学習日（今日を含む）
  complete: boolean; // 全部覚えた
  ended: { no: number; size: number; day: string }[];
};

export type CourseArgs = {
  items: Item[];
  cards: Map<string, CardState>;
  logs: ReviewLog[];
  chapters: Map<string, ChapterInfo>;
  mocks: MockScore[];
  settings: Pick<Settings, "courseStart" | "coursePause" | "trials"> & { inputGoal?: string };
  now: number;
  scheduler: FSRS;
};

const suppRank = (i: KinfreItem) => {
  const k = PLAN_SUPP_ORDER.indexOf(i.part);
  return k < 0 ? PLAN_SUPP_ORDER.length : k;
};

/** コースで単語を出す順：730点レベルまでの本編 → Supplement・Column（PLAN_SUPP_ORDER）→ 860点より上の本編 */
export function courseWordOrder(items: Item[]): KinfreItem[] {
  const words = items.filter((i): i is KinfreItem => i.deck === "kinfre");
  const group = (i: KinfreItem) => (i.part !== "main" ? 1 : (levelScore(i) ?? 0) <= PLAN_LEVEL_MAX ? 0 : 2);
  return words.sort((a, b) => group(a) - group(b) || (a.part !== "main" && b.part !== "main" ? suppRank(a) - suppRank(b) : 0) || a.order - b.order);
}

/** コースで文法を出す順：章の問題（模試セットを除く）を本の順に */
export function courseGrammarOrder(items: Item[]): DeruItem[] {
  return items.filter((i): i is DeruItem => i.deck === "deru1000" && !isMockChapter(i.chapter)).sort((a, b) => a.order - b.order);
}

/** その日は何の日か（実力試しの日 → 日曜 → ふつう） */
export function courseDayKind(day: string, rows: TrialRow[]): { kind: CourseDay; trial?: TrialRow } {
  const trial = rows.find((r) => r.date === day && (!r.doneOn || r.doneOn === day));
  if (trial) return { kind: "trial", trial };
  const [y, m, d] = day.split("-").map(Number);
  return { kind: new Date(y, m - 1, d).getDay() === COURSE_REST_DOW ? "rest" : "study" };
}

/**
 * いまの量のまま進めたら、第1周がいつ終わるか（今日の残りを今日に、そのあとは学習日ごとに1日の量ずつ）。
 * 文法は章の問題のあとにタイマー模試（1日1セット）
 */
export function courseFinish(
  today: string,
  left: { words: number; grammar: number; mocks: number },
  todayLeft: { words: number; grammar: number; mocks: number },
  rows: TrialRow[],
): { words?: string; grammar?: string } {
  let w = left.words - todayLeft.words;
  let g = left.grammar - todayLeft.grammar;
  let m = left.mocks - todayLeft.mocks;
  const hasW = left.words > 0;
  const hasG = left.grammar + left.mocks > 0;
  const out: { words?: string; grammar?: string } = {};
  if (hasW && w <= 0) out.words = today;
  if (hasG && g <= 0 && m <= 0) out.grammar = today;
  for (let k = 1; k <= 730; k++) {
    if ((!hasW || out.words) && (!hasG || out.grammar)) break;
    const day = addDays(today, k);
    if (courseDayKind(day, rows).kind !== "study") continue;
    const p = paceOn(day);
    if (w > 0) {
      w -= p.words;
      if (w <= 0) out.words = day;
    }
    if (g > 0) g -= p.grammar;
    else if (m > 0) m -= COURSE_MOCKS_PER_DAY;
    if (hasG && !out.grammar && g <= 0 && m <= 0) out.grammar = day;
  }
  return out;
}


// ---- 周（v0.26〜 集中期間） ----

/** 「覚えた」とみなす答え：正解で、判定が「正解」以上（「難しい」〔遅い・あやふや〕は入れない） */
export function masteredLog(l: ReviewLog | undefined): boolean {
  return l !== undefined && l.correct && l.rating >= 3;
}

export type CycleWalk = {
  no: number; // 今の周（1〜）
  target: Item[]; // 今の周で出すもの（本の順）
  left: Item[]; // 今の周でまだ出していないもの（本の順）
  introducedToday: number; // 今日、周の残りから出した数
  startNo: number; // 今日の始まりの時点の周
  startLeft: number; // 今日の始まりの時点の、その周の残り（1日の量の計算用）
  ended: { no: number; size: number; day: string }[]; // 終わった周
  complete: boolean; // 前の周が終わった時点で、全部覚えていた（次の周が空）
};

/**
 * 回答の記録（時刻順・その場のもう一度を除く・開始日から）を順にたどって、いまが何周目か・残りはどれかを出す。
 * 周の残りが全部答えられた時点でその周は終わり、その周のあいだに一度でも覚えていない答え（×・難しい）があったもの、
 * または最後の答えがそうだったものが次の周になる（同じ日のうちでも次の周へ進む）
 */
export function walkCycles(order: Item[], logs: ReviewLog[], today: string): CycleWalk {
  const inScope = new Set(order.map((i) => i.id));
  const last = new Map<string, ReviewLog>();
  let trouble = new Set<string>(); // 今の周のあいだに、覚えていない答えがあったもの
  let no = 1;
  let target = order;
  let left = new Set(order.map((i) => i.id));
  let introducedToday = 0;
  let startNo = 0;
  let startLeft = 0;
  let complete = order.length === 0;
  const ended: CycleWalk["ended"] = [];
  for (const l of logs) {
    if (!inScope.has(l.id)) continue;
    if (!startNo && l.day >= today) {
      startNo = no;
      startLeft = left.size;
    }
    last.set(l.id, l);
    if (!masteredLog(l)) trouble.add(l.id);
    if (complete || !left.delete(l.id)) continue;
    if (l.day === today) introducedToday++;
    if (left.size === 0) {
      ended.push({ no, size: target.length, day: l.day });
      const tr = trouble;
      target = order.filter((i) => tr.has(i.id) || !masteredLog(last.get(i.id)));
      left = new Set(target.map((i) => i.id));
      trouble = new Set();
      if (target.length === 0) complete = true;
      else no++;
    }
  }
  if (!startNo) {
    startNo = no;
    startLeft = complete ? 0 : left.size;
  }
  return { no, target, left: target.filter((i) => left.has(i.id)), introducedToday, startNo, startLeft: startNo === no && complete ? 0 : startLeft, ended, complete };
}

/** 周の目標日（その周の日。過ぎていたら次の目標日、最後は goal） */
export function cycleEnd(no: number, today: string, goal: string): string {
  const ends = SPRINT_CYCLE_OFFSETS.map((k) => addDays(goal, k));
  const own = ends[no - 1] ?? goal;
  if (own >= today) return own;
  return ends.find((d) => d >= today) ?? goal;
}

/** today〜end の学習日の数（日曜・実力試しの日を除く。少なくとも1） */
export function studyDaysUntil(today: string, end: string, rows: TrialRow[]): number {
  let n = 0;
  for (let k = 0; k <= 400; k++) {
    const day = addDays(today, k);
    if (day > end) break;
    if (courseDayKind(day, rows).kind === "study") n++;
  }
  return Math.max(1, n);
}

/** 集中期間の1日の新しい数：周の残り ÷ 目標日までの学習日（切り上げ）を下限・上限で */
export function sprintQuota(left: number, days: number, cap: { min: number; max: number }): number {
  if (left <= 0) return 0;
  return Math.min(cap.max, Math.max(Math.min(cap.min, left), Math.ceil(left / days)));
}

/** 集中期間か（コースの開始日〜目標日。目標日が空なら使わない） */
export function inSprint(today: string, start: string, goal: string | undefined): goal is string {
  return !!goal && today >= start && today <= goal;
}

/** 集中期間に出す単語（SPRINT_LEVEL_MAX より上の本編を除く） */
export function sprintWordOrder(items: Item[]): KinfreItem[] {
  return courseWordOrder(items).filter((i) => i.part !== "main" || (levelScore(i) ?? 0) <= SPRINT_LEVEL_MAX);
}

/** その日の終わり（次の日の0時の1ミリ秒前） */
function endOfDay(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;
}

export function buildCoursePlan(a: CourseArgs): CoursePlan {
  const today = localDay(a.now);
  const start = a.settings.courseStart;
  const todayEnd = endOfDay(a.now);
  const rows = trialRows(a.settings.trials, a.mocks, a.settings.coursePause || start);
  const { kind: day, trial: trialToday } = courseDayKind(today, rows);
  const pace = paceOn(today);
  const studyDay = day === "study";
  const restRate = studyDay ? 1 : COURSE_REST_REVIEW_RATE;
  const weekFrom = addDays(today, -(COURSE_WEEK_DAYS - 1));
  const goal = a.settings.inputGoal;
  const sprint = inSprint(today, start, goal);
  const courseLogs = a.logs.filter((l) => !l.retry && l.day >= start).sort((x, y) => x.ts - y.ts);

  // コースが始まってからの回答（その場のもう一度を除く）を、問題ごとに
  type Seen = { first: string; last: ReviewLog; today: ReviewLog[]; weekMiss: boolean };
  const seen = new Map<string, Seen>();
  for (const l of courseLogs) {
    const s = seen.get(l.id) ?? { first: l.day, last: l, today: [], weekMiss: false };
    s.last = l;
    if (l.day === today) s.today.push(l);
    if (!l.correct && l.day >= weekFrom) s.weekMiss = true;
    seen.set(l.id, s);
  }
  const r = new Map<string, number>();
  const rAt = (id: string) => {
    let v = r.get(id);
    if (v === undefined) r.set(id, (v = retrievability(a.cards.get(id), a.now, a.scheduler)));
    return v;
  };
  // いま忘れていそうな順
  const weakFirst = (x: Item, y: Item) => rAt(x.id) - rAt(y.id) || x.order - y.order;
  const introducedBefore = (i: Item) => {
    const s = seen.get(i.id);
    return s !== undefined && s.first < today;
  };
  const answeredToday = (i: Item) => (seen.get(i.id)?.today.length ?? 0) > 0;

  // ---- 単語 ----
  const wordOrder = sprint ? sprintWordOrder(a.items) : courseWordOrder(a.items);
  const wordsNew = wordOrder.filter((i) => !seen.has(i.id));
  // v0.26〜 集中期間は周で回す
  const wWalk = sprint ? walkCycles(wordOrder, courseLogs, today) : undefined;
  const wLeftIds = new Set(wWalk?.left.map((i) => i.id));
  const wDays = wWalk ? studyDaysUntil(today, cycleEnd(wWalk.startNo, today, goal!), rows) : 0;
  const wQuota = wWalk && studyDay ? sprintQuota(wWalk.startLeft, wDays, SPRINT_NEW.words) : 0;
  const wordsNewToday = wWalk ? wWalk.introducedToday : wordOrder.filter((i) => seen.get(i.id)?.first === today).length;
  const wordsReviewedToday = wordOrder.filter((i) => introducedBefore(i) && answeredToday(i) && !(wWalk && wLeftIds.has(i.id))).length;
  const wordNewCap = wWalk ? wQuota : studyDay ? pace.words : 0;
  const wordReviewCap = wWalk
    ? Math.round((studyDay ? Math.min(Math.max(wQuota, SPRINT_NEW.words.min), SPRINT_REVIEW_MAX.words) : SPRINT_REVIEW_MAX.words) * restRate)
    : Math.round(pace.words * COURSE_WORD_REVIEW_RATE * restRate);
  const wordPool = wWalk ? (wWalk.left as KinfreItem[]) : wordsNew;
  const freshWords = wordPool.slice(0, Math.max(0, wordNewCap - wordsNewToday));
  const wordReview = wordOrder
    .filter((i) => {
      if (!introducedBefore(i) || answeredToday(i) || wLeftIds.has(i.id)) return false;
      const c = a.cards.get(i.id);
      return (c !== undefined && c.due <= todayEnd) || (!studyDay && seen.get(i.id)!.weekMiss);
    })
    .sort(weakFirst)
    .slice(0, Math.max(0, wordReviewCap - wordsReviewedToday));
  const again = wordOrder.filter((i) => {
    const t = seen.get(i.id)?.today ?? [];
    return t.length === 1 && !t[0].correct;
  });
  const wordLogsToday = wordOrder.reduce((n, i) => n + (seen.get(i.id)?.today.length ?? 0), 0);
  const words: WordPlan = {
    review: wordReview,
    supp: [],
    main: freshWords,
    again,
    done: wordLogsToday,
    left: wordReview.length + freshWords.length + again.length,
  };

  // ---- 文法（章の問題） ----
  const gOrder = courseGrammarOrder(a.items);
  const gNew = gOrder.filter((i) => !seen.has(i.id));
  const gWalk = sprint ? walkCycles(gOrder, courseLogs, today) : undefined;
  const gLeftIds = new Set(gWalk?.left.map((i) => i.id));
  const gDays = gWalk ? studyDaysUntil(today, cycleEnd(gWalk.startNo, today, goal!), rows) : 0;
  const gQuota = gWalk && studyDay ? sprintQuota(gWalk.startLeft, gDays, SPRINT_NEW.grammar) : 0;
  const gNewToday = gWalk ? gWalk.introducedToday : gOrder.filter((i) => seen.get(i.id)?.first === today).length;
  const gPool = gWalk ? (gWalk.left as DeruItem[]) : gNew;
  const freshGrammar = gPool.slice(0, Math.max(0, (gWalk ? gQuota : studyDay ? pace.grammar : 0) - gNewToday));
  const deru = a.items.filter((i): i is DeruItem => i.deck === "deru1000");
  const redoneToday = (i: Item) => (seen.get(i.id)?.today ?? []).some((l) => l.mode !== "exam");
  const examMissToday = (i: Item) => {
    const s = seen.get(i.id);
    return s !== undefined && s.last.mode === "exam" && s.last.day === today && !s.last.correct;
  };
  const gDoneToday = deru.reduce((n, i) => n + (seen.get(i.id)?.today ?? []).filter((l) => l.mode !== "exam").length, 0);
  const gReviewedToday = deru.filter((i) => introducedBefore(i) && redoneToday(i) && !gLeftIds.has(i.id)).length;
  const gReviewCap = gWalk
    ? Math.round((studyDay ? Math.min(Math.max(gQuota, SPRINT_NEW.grammar.min), SPRINT_REVIEW_MAX.grammar) : SPRINT_REVIEW_MAX.grammar) * restRate)
    : Math.round(pace.grammar * COURSE_GRAMMAR_REVIEW_RATE * restRate);
  const reviewable = deru.filter((i) => {
    const s = seen.get(i.id);
    if (!s || redoneToday(i) || gLeftIds.has(i.id)) return false;
    if (examMissToday(i)) return true;
    if (s.first >= today) return false;
    const c = a.cards.get(i.id);
    return s.last.rating <= 2 || (c !== undefined && c.miss_count > 0 && c.due <= todayEnd) || (!studyDay && s.weekMiss);
  });
  const wrongLast = (i: Item) => Number(seen.get(i.id)?.last.correct === false);
  // 今日のタイマー模試で間違えた問題は上限に関係なく解き直す。ほかは上限まで、最後に間違えた問題から
  const exMiss = reviewable.filter(examMissToday);
  const others = reviewable
    .filter((i) => !examMissToday(i))
    .sort((x, y) => wrongLast(y) - wrongLast(x) || weakFirst(x, y))
    .slice(0, Math.max(0, gReviewCap - gReviewedToday));
  const grammar: CourseGrammar = {
    review: [...exMiss, ...others],
    fresh: freshGrammar,
    done: gDoneToday,
    left: exMiss.length + others.length + freshGrammar.length,
  };

  // 今日から入る章（今日の新しい問題のうち、コースでまだ1問も解いていない章の最初）。先に解き方を読む
  let startsChapter: CoursePlan["startsChapter"];
  const started = new Set(gOrder.filter((i) => seen.has(i.id)).map((i) => i.chapter));
  const newCh = gWalk && gWalk.no > 1 ? undefined : (freshGrammar as DeruItem[]).find((i) => !started.has(i.chapter))?.chapter;
  if (newCh) {
    const ch = a.chapters.get(newCh);
    startsChapter = { key: newCh, label: ch?.label ?? newCh, order: ch?.order ?? 0 };
  }

  // ---- タイマー模試（章の問題を全部出してから。1日1セット） ----
  const sets = mockSets(a.items, a.chapters);
  const doneSets = new Map<string, string>();
  for (const run of examRuns(a.logs, a.items)) {
    const d = localDay(run.startedAt);
    if (run.answered >= run.total && d >= start && (!doneSets.has(run.setKey) || d < doneSets.get(run.setKey)!)) doneSets.set(run.setKey, d);
  }
  const openSets = sets.filter((s) => !doneSets.has(s.key));
  const setsToday = [...doneSets.values()].filter((d) => d === today).length;
  const chaptersLeft = gNew.length;
  const mockCap = studyDay && chaptersLeft === 0 && !sprint ? COURSE_MOCKS_PER_DAY : 0;
  const mocks: MockPlan = {
    total: sets.length,
    finished: sets.length - openSets.length,
    doneToday: setsToday,
    left: Math.min(openSets.length, Math.max(0, mockCap - setsToday)),
    next: openSets[0],
  };

  const finish = courseFinish(
    today,
    { words: wordsNew.length, grammar: gNew.length, mocks: openSets.length },
    { words: freshWords.length, grammar: freshGrammar.length, mocks: mocks.left },
    rows,
  );

  return {
    day,
    trialToday,
    pace,
    dayNo: dayDiff(start, today) + 1,
    words,
    grammar,
    mocks,
    startsChapter,
    progress: {
      words: { done: wordOrder.length - wordsNew.length, total: wordOrder.length },
      grammar: { done: gOrder.length - gNew.length, total: gOrder.length },
      mocks: { done: sets.length - openSets.length, total: sets.length },
    },
    finish: sprint ? {} : finish,
    trials: rows,
    sprint:
      wWalk && gWalk
        ? {
            goal: goal!,
            words: sprintDeck(wWalk, wQuota, wDays, today, goal!),
            grammar: sprintDeck(gWalk, gQuota, gDays, today, goal!),
          }
        : undefined,
    extra: {
      words: (wordPool as KinfreItem[]).slice(freshWords.length, freshWords.length + COURSE_EXTRA.words),
      grammar: (gPool as DeruItem[]).slice(freshGrammar.length, freshGrammar.length + COURSE_EXTRA.grammar),
    },
  };
}

function sprintDeck(w: CycleWalk, quota: number, days: number, today: string, goal: string): SprintDeck {
  return {
    no: w.no,
    done: w.target.length - w.left.length,
    total: w.target.length,
    end: cycleEnd(w.no, today, goal),
    quota,
    days,
    complete: w.complete,
    ended: w.ended,
  };
}

/** 単語の「もう少し進める」：次のコースで初めての語（1日の量の外） */
export function courseExtraWords(a: Pick<CourseArgs, "items" | "logs" | "settings">, n = COURSE_EXTRA.words): KinfreItem[] {
  const ids = courseSeenIds(a.logs, a.settings.courseStart);
  return courseWordOrder(a.items)
    .filter((i) => !ids.has(i.id))
    .slice(0, n);
}

/** 文法の「もう少し進める」：次のコースで初めての章の問題 */
export function courseExtraGrammar(a: Pick<CourseArgs, "items" | "logs" | "settings">, n = COURSE_EXTRA.grammar): DeruItem[] {
  const ids = courseSeenIds(a.logs, a.settings.courseStart);
  return courseGrammarOrder(a.items)
    .filter((i) => !ids.has(i.id))
    .slice(0, n);
}

function courseSeenIds(logs: ReviewLog[], start: string): Set<string> {
  return new Set(logs.filter((l) => !l.retry && l.day >= start).map((l) => l.id));
}

/** 文法の1セット：解き直しを先に（まぜる）、そのあと新しい問題を本の順に */
export function buildCourseGrammarSet(g: Pick<CourseGrammar, "review" | "fresh">, size: number, rng: Rng): Question[] {
  const review = shuffle(
    g.review.slice(0, size).map((i) => makeQuestion(i, [], "mc", rng, "due")),
    rng,
  );
  const fresh = g.fresh.slice(0, size - review.length).map((i) => makeQuestion(i, [], "mc", rng, "new"));
  return [...review, ...fresh];
}
