// 試験日までの計画で出す「今日の学習」（v0.15〜）
// - 単語：復習（試験の日に忘れていそうな語から）・まだ解いていない Supplement・Column・本編の新しい語（v0.18〜 730点レベルまで。復習もこの範囲だけ）
// - 文法：Part 5 のタイマー模試・間違えた問題の復習・類題
// - 聞く：本編の例文の音声を200語ずつ（聞くのは別の音声アプリ。ここは範囲と「聞いた」の印だけ）
// 試験の前々日までに新しい語と模試が終わるように1日の量に割り、前日はミスの総復習にする
// 量は毎回、回答の記録から計算し直す（やらなかった日の分は、残りの日に割り直される）
import type { FSRS } from "ts-fsrs";
import { examRuns, mockSets, type MockSet } from "../data/exam";
import { studyTimeByDay } from "../data/pace";
import { recentMissIds } from "../data/stats";
import { daysUntil, localDay } from "../lib/date";
import { shuffle, type Rng } from "../lib/random";
import { deckOf, type AudioSeg, type CardState, type ChapterInfo, type Deck, type Item, type KinfreFormat, type KinfreItem, type Question, type ReviewLog } from "../types";
import { retrievability } from "./scheduler";
import { EXTRA_SKIP_RECENT_MS, examTime, isMockChapter, makeQuestion, similarFresh } from "./session";

/**
 * 計画で出す本編のレベルの上限（点）。これより上のレベルは、新しい語にも復習にも追加にも聞く範囲にも入れない。
 * v0.18〜 860 → 730（2026-12-10：試験までの単語は 730点までと Supplement・Column に絞り、浮いた時間を公式問題集に回す。860点レベルは試験のあと）
 */
export const PLAN_LEVEL_MAX = 730;
/**
 * Supplement・Column を出す順。v0.17〜 Supplement 2（パート1の語）をいちばん先に（2026-12-10：本番のパート1に出そうで、分からない語がまだ多いため）。
 * そのあとは前と同じ（設問文・接続・定型表現・多義語を先に。部署・職業名は後）
 */
export const PLAN_SUPP_ORDER = ["s02", "s01", "s04", "s07", "s06", "c02", "s05", "s03"];
/** 1日に新しく出す上限（やらない日が続いても、1日の量が増えすぎないように） */
export const PLAN_NEW_MAX = { supp: 130, main: 40 };
/**
 * 1日の復習の上限（弱い語から出すので、上限で外れるのは試験の日まで覚えていそうな語）。
 * v0.18〜 100 → 50（単語を1日70分ほどで切っても、Supplement・Column の新しい語が残らないように）
 */
export const PLAN_REVIEW_MAX = 50;
/** 前日（ミスの総復習）と当日に出す語の上限 */
export const PLAN_EVE_WORDS = 250;
export const PLAN_DAY_WORDS = 50;
/** 文法：1日の復習の上限・前日の上限・1日の類題 */
export const PLAN_GRAMMAR_MAX = 25;
export const PLAN_EVE_GRAMMAR = 120;
export const PLAN_SIMILAR_PER_DAY = 5;
/** 文法：試験当日の上限（単語を止めているときだけ。単語の代わりに軽く） */
export const PLAN_DAY_GRAMMAR = 20;
/** 聞く範囲の1つ分（語） */
export const PLAN_LISTEN_STEP = 200;
/**
 * タイマー模試を日ごとにどれだけ寄せるか（重み。書いていない日は1）。残りのセットを、今日から前々日までの重みの割合で割る。
 * v0.19〜 2026-12-10（木）は解けなかったので0、その2セットを土日に1つずつ（12/12 は3・12/13 は2）。
 * v0.21〜 2026-12-12（土）も解く時間が無いので0、その3セットを月〜水に1つずつ（12/14〜16 は2）。
 * v0.22〜 2026-12-13（日）も進められないので0。残り9セットなら 12/14 から 3・2・2・2 で 12/17 に13セット。
 * v0.23〜 2026-12-14（月）も解けないので0。残り9セットなら 12/15〜17 に3つずつ。
 * v0.24〜 2026-12-15（火）も文法を解けないので0。その3セットを 12/16・17・18 に1つずつ（残り9セットなら 4・4・1）。
 * 前日（12/18）は、ここに書いたときだけ模試を出す（書いていない試験日は、いままでどおり前々日まで）。
 * また解けない日があっても、残りはこの割合で割り直す。
 * 試験日ごとに持つ（試験日を変えたら効かない）
 */
export const PLAN_MOCK_WEIGHTS: Record<string, Record<string, number>> = {
  "2026-12-19": {
    "2026-12-10": 0, "2026-12-11": 2, "2026-12-12": 0, "2026-12-13": 0, "2026-12-14": 0,
    "2026-12-15": 0, "2026-12-16": 4, "2026-12-17": 4, "2026-12-18": 1,
  },
};
/**
 * ①単語と③文法の復習を日ごとにどれだけ寄せるか（重み。書いていない日は1）。
 * 新しい語は、残りを今日から前々日までの重みの割合で割る。復習・文法の復習・類題の1日の上限は、重みを掛ける。
 * v0.20〜 2026-12-11（金）は解けなかったので0、その分を土日に半分ずつ（12/12・13 は1.5）。
 * v0.21〜 2026-12-12（土）も解く時間が無いので0、その1.5日分を月〜金に0.3ずつ（12/14〜17 は1.3）。
 * v0.22〜 2026-12-13（日）も進められないので0。平日に足すと1日の量が多すぎるので、12/14〜17 は1に戻す（1日の上限はいつもどおり）。
 * 上限で入りきらない新しい語（出す順のいちばん後＝Supplement 3 の部署・職業名など）は、試験のあとに回す。
 * 金曜（12/18）は前日なので新しい語は出さない。金曜の分は、いつものミスの総復習（PLAN_EVE_WORDS まで）に入る。
 * v0.23〜 2026-12-14（月）も解けないので0。12/15〜17 は、止めた単語（PLAN_WORDS_OFF）の時間を文法に回して3
 * （1日の上限が 復習75問・類題15問。1問40秒なら約60分）。
 * v0.24〜 2026-12-15（火）も文法を解けないので0。その3日分を 12/16・17・18 に1日分ずつ：
 * 12/16・17 は4（復習100問・類題20問まで）、前日の 12/18 は1（間違えた問題の総復習の上限に PLAN_GRAMMAR_MAX×1＝25問を足す）。
 * 前日の重みは「総復習に足す日数」で、書いていなければ0（いつもの総復習だけ）。
 * 試験日ごとに持つ（試験日を変えたら効かない）
 */
export const PLAN_STUDY_WEIGHTS: Record<string, Record<string, number>> = {
  "2026-12-19": {
    "2026-12-11": 0, "2026-12-12": 0, "2026-12-13": 0, "2026-12-14": 0,
    "2026-12-15": 0, "2026-12-16": 4, "2026-12-17": 4, "2026-12-18": 1,
  },
};
/**
 * ①単語を止める最初の日（試験日→日付）。この日から試験日まで単語を出さず、文法だけにする。
 * v0.23〜 2026-12-14 から。試験の次の日（12/20）からは計画が終わり、教材ごとの今日の学習で単語も出る。記録は消さない。
 */
export const PLAN_WORDS_OFF: Record<string, string> = { "2026-12-19": "2026-12-14" };

/** build＝前々日まで（新しい語も出す）、eve＝前日（ミスの総復習）、day＝当日 */
export type PlanPhase = "build" | "eve" | "day";

export type WordPlan = {
  review: Item[]; // 今日まだ出す復習（試験の日に忘れていそうな順）
  supp: Item[]; // 今日まだ出す、新しい Supplement・Column
  main: Item[]; // 今日まだ出す、新しい本編の語
  again: Item[]; // 今日間違えて、まだ出し直していない語（最後に1回だけ）
  done: number; // 今日答えた数（その場のもう一度を除く）
  left: number;
};

export type MockPlan = {
  total: number;
  finished: number; // 最後まで解いたセット
  doneToday: number; // 今日はじめて最後まで解いたセット
  left: number; // 今日あと何セット
  next?: MockSet;
};

export type GrammarPlan = { review: Item[]; similar: Item[]; done: number; left: number };

export type ListenPlan = { from: number; to: number };

export type ExamPlan = {
  phase: PlanPhase;
  daysLeft: number; // 試験まであと何日（当日は0）
  words: WordPlan;
  wordsOff: boolean; // 単語を止めている（PLAN_WORDS_OFF。試験の次の日から再開）
  mocks: MockPlan;
  grammar: GrammarPlan;
  listen?: ListenPlan;
  missingSupp: string[]; // まだ読み込んでいない Supplement・Column（"s03" など）
};

export type PlanArgs = {
  items: Item[];
  cards: Map<string, CardState>;
  logs: ReviewLog[];
  chapters: Map<string, ChapterInfo>;
  now: number;
  examDate: string;
  scheduler: FSRS;
};

/** 本編の語のレベル（分野の名前の「730点」など）。書いていなければ undefined */
export function levelScore(i: KinfreItem): number | undefined {
  const m = i.section.match(/(\d{3,4})\s*点/);
  return m ? Number(m[1]) : undefined;
}

const inPlanLevel = (i: KinfreItem) => (levelScore(i) ?? 0) <= PLAN_LEVEL_MAX;
/** 計画で出す単語か（Supplement・Column と、レベルの上限までの本編） */
const inPlanWords = (i: Item): i is KinfreItem => i.deck === "kinfre" && (i.part !== "main" || inPlanLevel(i));
const isNewCard = (c: CardState | undefined) => !c || c.fsrs.state === 0;

/** その日の終わり（次の日の0時の1ミリ秒前） */
function endOfDay(now: number): number {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - 1;
}

type Seen = {
  firstDay: string;
  firstMode: ReviewLog["mode"];
  last?: ReviewLog; // 最後の回答（その場のもう一度を除く）
  today: ReviewLog[]; // 今日の回答（その場のもう一度を除く）
};

function seenById(logs: ReviewLog[], today: string): Map<string, Seen> {
  const m = new Map<string, Seen>();
  for (const l of logs.slice().sort((a, b) => a.ts - b.ts)) {
    const s = m.get(l.id) ?? { firstDay: l.day, firstMode: l.mode, today: [] };
    if (!l.retry) {
      s.last = l;
      if (l.day === today) s.today.push(l);
    }
    m.set(l.id, s);
  }
  return m;
}

/** 残りを日数で割った、今日の分（今日すでにやった数を引く） */
function quotaLeft(left: number, doneToday: number, days: number, max = Infinity): number {
  if (days <= 0) return 0;
  return Math.min(left, Math.max(0, Math.min(max, Math.ceil((left + doneToday) / days)) - doneToday));
}

/** 今日から days 日分（前々日まで）の重みで、今日の模試のセット数を出す（重みが全部1なら quotaLeft と同じ） */
export function mockQuotaLeft(
  left: number,
  doneToday: number,
  now: number,
  days: number,
  weights: Record<string, number> = {},
  max = Infinity,
): number {
  if (days <= 0) return 0;
  const d = new Date(now);
  const w = Array.from({ length: days }, (_, k) => weights[localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, 12).getTime())] ?? 1);
  const sum = w.reduce((a, b) => a + b, 0);
  if (sum <= 0) return quotaLeft(left, doneToday, days, max);
  return Math.min(left, Math.max(0, Math.min(max, Math.ceil(((left + doneToday) * w[0]) / sum - 1e-9)) - doneToday));
}

/** 今日の①単語・③文法の重み（書いていない日は1） */
export function studyWeight(examDate: string, now: number): number {
  return PLAN_STUDY_WEIGHTS[examDate]?.[localDay(now)] ?? 1;
}

/** 試験の前日（"YYYY-MM-DD"） */
function dayBefore(examDate: string): string {
  const d = new Date(`${examDate}T12:00:00`);
  return localDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1, 12).getTime());
}

/** 前日にもタイマー模試を出すか（PLAN_MOCK_WEIGHTS に前日を書き、重みが0より大きいときだけ） */
export function mockOnEve(examDate: string): boolean {
  return (PLAN_MOCK_WEIGHTS[examDate]?.[dayBefore(examDate)] ?? 0) > 0;
}

/** 前日の文法の総復習に足す問題数（PLAN_STUDY_WEIGHTS の前日の重み × PLAN_GRAMMAR_MAX。書いていなければ0） */
export function eveGrammarExtra(examDate: string): number {
  return Math.round(PLAN_GRAMMAR_MAX * (PLAN_STUDY_WEIGHTS[examDate]?.[dayBefore(examDate)] ?? 0));
}

/** 今日は①単語を止めているか */
export function isWordsOff(examDate: string, now: number): boolean {
  const from = PLAN_WORDS_OFF[examDate];
  const today = localDay(now);
  return from !== undefined && today >= from && today <= examDate;
}

/**
 * 聞く範囲：200語ずつ順番に回し、前々日と前日で全部をもう一度聞く
 * （1000語なら、前々日 1–400・前日 401–1000。その前は、3日前が 801–1000 になるように逆算）
 */
export function listenRange(daysLeft: number, lastNo: number): ListenPlan | undefined {
  if (daysLeft < 1 || lastNo < 1) return undefined;
  const n = Math.ceil(lastNo / PLAN_LISTEN_STEP);
  const head = Math.floor(n * 0.4) * PLAN_LISTEN_STEP; // 前々日に聞く分
  if (daysLeft <= 2) {
    if (head === 0) return { from: 1, to: lastNo };
    return daysLeft === 2 ? { from: 1, to: head } : { from: head + 1, to: lastNo };
  }
  const k = n - 1 - ((daysLeft - 3) % n);
  return { from: k * PLAN_LISTEN_STEP + 1, to: Math.min(lastNo, (k + 1) * PLAN_LISTEN_STEP) };
}

/** 聞く範囲の音声ファイルの番号（"09" など）と長さ。時間の表を読み込んでいなければ空 */
export function listenFiles(range: ListenPlan, segs: Map<string, AudioSeg>): { files: string[]; minutes: number } {
  const end = new Map<string, number>();
  for (let no = range.from; no <= range.to; no++) {
    const s = segs.get(`kinfre-${String(no).padStart(4, "0")}`);
    if (!s) continue;
    end.set(s.key, Math.max(end.get(s.key) ?? 0, s.word?.[1] ?? 0, s.example?.[1] ?? 0));
  }
  const files = [...end.keys()].map((k) => k.replace(/^.*-/, "")).sort();
  const sec = [...end.values()].reduce((a, b) => a + b, 0);
  return { files, minutes: Math.round(sec / 60) };
}

export function buildExamPlan(a: PlanArgs): ExamPlan | null {
  const daysLeft = daysUntil(a.examDate, a.now);
  if (daysLeft < 0) return null;
  const phase: PlanPhase = daysLeft === 0 ? "day" : daysLeft === 1 ? "eve" : "build";
  const newDays = daysLeft - 1; // 新しい語と模試を進める日（今日から試験の前々日まで）
  const today = localDay(a.now);
  const sw = studyWeight(a.examDate, a.now); // 今日の①単語・③文法の重み（解けなかった日の分を寄せる）
  const studyW = PLAN_STUDY_WEIGHTS[a.examDate];
  const todayEnd = endOfDay(a.now);
  const seen = seenById(a.logs, today);
  const at = Math.max(a.now, examTime(a.examDate));
  const r = new Map<string, number>();
  const rAt = (id: string) => {
    let v = r.get(id);
    if (v === undefined) r.set(id, (v = retrievability(a.cards.get(id), at, a.scheduler)));
    return v;
  };
  const byWeak = (x: Item, y: Item) =>
    rAt(x.id) - rAt(y.id) || (a.cards.get(y.id)?.miss_count ?? 0) - (a.cards.get(x.id)?.miss_count ?? 0) || x.order - y.order;
  const weak = (i: Item) => (a.cards.get(i.id)?.miss_count ?? 0) > 0 || (seen.get(i.id)?.last?.rating ?? 4) <= 2;
  const answeredToday = (i: Item) => (seen.get(i.id)?.today.length ?? 0) > 0;

  // ---- 単語 ----
  const words = a.items.filter(inPlanWords);
  const fresh = words.filter((i) => isNewCard(a.cards.get(i.id)));
  const studied = words.filter((i) => !isNewCard(a.cards.get(i.id)));
  const suppRank = (i: KinfreItem) => {
    const k = PLAN_SUPP_ORDER.indexOf(i.part);
    return k < 0 ? PLAN_SUPP_ORDER.length : k;
  };
  const freshSupp = fresh.filter((i) => i.part !== "main").sort((x, y) => suppRank(x) - suppRank(y) || x.order - y.order);
  const freshMain = fresh.filter((i) => i.part === "main").sort((x, y) => x.order - y.order);
  const firstToday = studied.filter((i) => seen.get(i.id)?.firstDay === today);
  const suppToday = firstToday.filter((i) => i.part !== "main").length;
  const mainToday = firstToday.filter((i) => i.part === "main").length;

  const wordLogsToday = words.reduce((n, i) => n + (seen.get(i.id)?.today.length ?? 0), 0);
  const reviewedToday = studied.filter((i) => answeredToday(i) && seen.get(i.id)?.firstDay !== today).length;
  const open = studied.filter((i) => !answeredToday(i));
  let review: Item[];
  if (phase === "build") {
    // 今日のうちに時期が来る復習を、試験の日に忘れていそうな順に、1日の上限まで
    review = open
      .filter((i) => a.cards.get(i.id)!.due <= todayEnd)
      .sort(byWeak)
      .slice(0, Math.max(0, Math.round(PLAN_REVIEW_MAX * sw) - reviewedToday));
  } else {
    const max = phase === "eve" ? PLAN_EVE_WORDS : PLAN_DAY_WORDS;
    const doneIds = studied.filter(answeredToday).length;
    review = open
      .filter(weak)
      .sort(byWeak)
      .slice(0, Math.max(0, max - doneIds));
  }
  const supp = freshSupp.slice(0, mockQuotaLeft(freshSupp.length, suppToday, a.now, newDays, studyW, Math.round(PLAN_NEW_MAX.supp * sw)));
  const main = freshMain.slice(0, mockQuotaLeft(freshMain.length, mainToday, a.now, newDays, studyW, Math.round(PLAN_NEW_MAX.main * sw)));
  // 今日間違えた語は、その日の最後にもう1回だけ（次の日からは、いつもの復習に戻る）
  const again =
    phase === "day"
      ? []
      : studied.filter((i) => {
          const t = seen.get(i.id)?.today ?? [];
          return t.length === 1 && !t[0].correct;
        });
  const wordsOff = isWordsOff(a.examDate, a.now);
  const wordPlan: WordPlan = wordsOff
    ? { review: [], supp: [], main: [], again: [], done: wordLogsToday, left: 0 }
    : { review, supp, main, again, done: wordLogsToday, left: review.length + supp.length + main.length + again.length };

  // ---- タイマー模試 ----
  const sets = mockSets(a.items, a.chapters);
  const firstDone = new Map<string, number>();
  for (const run of examRuns(a.logs, a.items)) {
    if (run.answered >= run.total) firstDone.set(run.setKey, Math.min(firstDone.get(run.setKey) ?? Infinity, run.startedAt));
  }
  const openSets = sets.filter((s) => !firstDone.has(s.key));
  const setsToday = sets.filter((s) => firstDone.has(s.key) && localDay(firstDone.get(s.key)!) === today).length;
  const mocks: MockPlan = {
    total: sets.length,
    finished: sets.length - openSets.length,
    doneToday: setsToday,
    // 模試を進める日：ふだんは前々日まで。前日にも出すと決めた試験日は前日まで
    left: mockQuotaLeft(openSets.length, setsToday, a.now, newDays + (mockOnEve(a.examDate) ? 1 : 0), PLAN_MOCK_WEIGHTS[a.examDate]),
    next: openSets[0],
  };

  // ---- 文法の復習（間違えた・遅かった問題）と類題 ----
  const deru = a.items.filter((i) => i.deck === "deru1000");
  const deruLogs = a.logs.filter((l) => deckOf(l.id) === "deru1000");
  // 模試のあとに解き直すので、今日の模試で間違えた問題も入れる。解き直した問題は、その日はもう出さない
  const redoneToday = (i: Item) => (seen.get(i.id)?.today ?? []).some((l) => l.mode !== "exam");
  const deruDone = deru.reduce((n, i) => n + (seen.get(i.id)?.today ?? []).filter((l) => l.mode === "daily").length, 0);
  const similarDone = deru.filter((i) => seen.get(i.id)?.firstDay === today && seen.get(i.id)?.firstMode === "daily").length;
  const wrongLast = (i: Item) => Number(seen.get(i.id)?.last?.correct === false);
  const grammarMax = phase === "eve" ? PLAN_EVE_GRAMMAR + eveGrammarExtra(a.examDate) : phase === "day" ? PLAN_DAY_GRAMMAR : Math.round(PLAN_GRAMMAR_MAX * sw);
  const deruReview =
    phase === "day" && !wordsOff
      ? []
      : deru
          .filter((i) => {
            const c = a.cards.get(i.id);
            if (isNewCard(c) || redoneToday(i)) return false;
            if (phase !== "build") return weak(i);
            return (seen.get(i.id)?.last?.rating ?? 4) <= 2 || (c!.miss_count > 0 && c!.due <= todayEnd);
          })
          .sort((x, y) => wrongLast(y) - wrongLast(x) || byWeak(x, y))
          .slice(0, Math.max(0, grammarMax - (deruDone - similarDone)));
  let similar: Item[] = [];
  if (phase === "build") {
    const byId = new Map(deru.map((i) => [i.id, i]));
    const missed = recentMissIds(deruLogs, a.now)
      .map((id) => byId.get(id))
      .filter((i): i is (typeof deru)[number] => i !== undefined);
    // 模試セットの問題は、タイマー模試のためにとっておく
    const freshDeru = deru.filter((i) => i.deck === "deru1000" && !isMockChapter(i.chapter) && isNewCard(a.cards.get(i.id)));
    similar = similarFresh(freshDeru, missed).slice(0, Math.max(0, Math.round(PLAN_SIMILAR_PER_DAY * sw) - similarDone));
  }
  const grammar: GrammarPlan = { review: deruReview, similar, done: deruDone, left: deruReview.length + similar.length };

  const parts = new Set(words.map((i) => i.part));
  return {
    phase,
    daysLeft,
    words: wordPlan,
    wordsOff,
    mocks,
    grammar,
    listen: listenRange(
      daysLeft,
      words.reduce((n, i) => (i.part === "main" ? Math.max(n, i.no) : n), 0),
    ),
    missingSupp: words.length ? PLAN_SUPP_ORDER.filter((p) => !parts.has(p)).sort() : [],
  };
}

/** 単語の1セット。復習・Supplement・本編の新しい語を、残りの数の割合でまぜる。どれも無くなったら、今日間違えた語 */
export function pickPlanWords(w: WordPlan, size: number): { item: Item; source: Question["source"] }[] {
  const lanes: { list: Item[]; source: Question["source"] }[] = [
    { list: w.review, source: "due" },
    { list: w.supp, source: "new" },
    { list: w.main, source: "new" },
  ];
  const total = lanes.reduce((n, l) => n + l.list.length, 0);
  const want = Math.min(size, total);
  const share = lanes.map((l) => (total ? (want * l.list.length) / total : 0));
  const n = share.map(Math.floor);
  // 端数は、割合の小数が大きい列から1つずつ
  const order = share.map((s, k) => ({ k, rest: s - Math.floor(s) })).sort((x, y) => y.rest - x.rest);
  for (let k = 0, short = want - n.reduce((x, y) => x + y, 0); short > 0; k = (k + 1) % order.length) {
    const i = order[k].k;
    if (n[i] < lanes[i].list.length) {
      n[i]++;
      short--;
    }
  }
  const out = lanes.flatMap((l, k) => l.list.slice(0, n[k]).map((item) => ({ item, source: l.source })));
  for (const item of w.again.slice(0, size - out.length)) out.push({ item, source: "due" });
  return out;
}

export function buildPlanWordSet(w: WordPlan, pool: Item[], size: number, format: KinfreFormat, rng: Rng): Question[] {
  return shuffle(
    pickPlanWords(w, size).map((p) => makeQuestion(p.item, pool, format, rng, p.source)),
    rng,
  );
}

/** 文法の1セット。間違えた問題を先に、無くなったら類題 */
export function buildPlanGrammarSet(g: GrammarPlan, size: number, rng: Rng): Question[] {
  const review = g.review.slice(0, size).map((i) => makeQuestion(i, [], "mc", rng, "due"));
  const similar = g.similar.slice(0, size - review.length).map((i) => makeQuestion(i, [], "mc", rng, "similar"));
  return shuffle([...review, ...similar], rng);
}

/** 今日の分が終わったあと、押したときだけ：試験の日に忘れていそうな語から（直前の1時間に答えた語と、レベルの上限より上の語は出さない） */
export function buildPlanExtraSet(
  a: Pick<PlanArgs, "cards" | "now" | "examDate" | "scheduler">,
  pool: Item[],
  size: number,
  format: KinfreFormat,
  rng: Rng,
): Question[] {
  const at = Math.max(a.now, examTime(a.examDate));
  const list = pool
    .filter((i) => {
      const c = a.cards.get(i.id);
      return inPlanWords(i) && !isNewCard(c) && (c!.fsrs.last_review === null || a.now - c!.fsrs.last_review >= EXTRA_SKIP_RECENT_MS);
    })
    .map((i) => ({ i, r: retrievability(a.cards.get(i.id), at, a.scheduler) }))
    .sort((x, y) => x.r - y.r)
    .slice(0, size);
  return shuffle(
    list.map((x) => makeQuestion(x.i, pool, format, rng, "other")),
    rng,
  );
}

/** 1問にかかる秒数の目安（直近7日の学習時間 ÷ 回答数。記録が少なければ決めた秒数） */
export function secPerAnswer(logs: ReviewLog[], deck: Deck, now: number): number {
  const since = localDay(now - 6 * 86400000);
  const recent = logs.filter((l) => l.day >= since && l.mode !== "exam");
  const answers = recent.filter((l) => !l.retry && deckOf(l.id) === deck).length;
  if (answers < 30) return deck === "deru1000" ? 40 : 15;
  let ms = 0;
  for (const t of studyTimeByDay(recent).values()) ms += t[deck];
  return Math.min(60, Math.max(6, ms / 1000 / answers));
}
