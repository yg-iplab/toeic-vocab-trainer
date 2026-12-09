// 学習画面（単語：4択 / めくる、文法：Part 5）
import { useEffect, useMemo, useRef, useState } from "react";
import { clipsFor } from "../data/audio";
import { formatClock } from "../data/exam";
import { recordAnswer } from "../data/record";
import { tipsForItem } from "../data/tips";
import { formatInterval } from "../lib/date";
import { aiExample, cleanExample, exampleMissesWord, exampleText, fixOcrCase } from "../lib/itemText";
import { speak, stopSpeaking } from "../lib/speech";
import { RATING_LABEL, ratingForChoice } from "../srs/rating";
import { previewDue } from "../srs/scheduler";
import { poolOf, requeueIfWrong } from "../srs/session";
import { deckSettings, type CardState, type Deck, type Format, type Question, type Rating } from "../types";
import { choiceLabel, ItemInfo, Part5Head, Part5Info, playOfficialNow, preloadClip, ProgressBar, WordHead } from "./components";
import type { Store } from "./store";
import { TipsSheetFor } from "./Tips";

export type Session = {
  deck: Deck;
  mode: "daily" | "round" | "exam";
  label: string;
  questions: Question[];
  rid?: number;
  roundNo?: number;
  extra?: boolean; // 今日の分が終わったあとの「追加で回す」
  plan?: "words" | "grammar"; // 試験日までの計画の、どの段か（v0.15〜）
  exam?: { id: string; setKey: string; limitMs: number }; // タイマー模試（v0.11〜）：1問ごとの正誤を出さず、最後にまとめて答え合わせ
};

export type AnswerResult = { q: Question; correct: boolean; rating: Rating; ms: number; unsure: boolean };

type Feedback = { chosen?: number; correct: boolean; rating: Rating; card: CardState; unsure: boolean };

/** 文法の解いている時間（目安の秒数を過ぎたら色を変える） */
function Timer({ startedAt, limitMs }: { startedAt: number; limitMs: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(t);
  }, []);
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <span className={`timer ${sec * 1000 > limitMs ? "over" : ""}`} aria-label="経過秒数">
      {sec}秒
    </span>
  );
}

/** タイマー模試の残り時間（過ぎたら「時間切れ」とその後の時間） */
function ExamClock({ startedAt, limitMs }: { startedAt: number; limitMs: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    const t = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(t);
  }, []);
  const left = limitMs - (now - startedAt);
  return (
    <p className={`exam-clock ${left <= 0 ? "over" : left <= 60_000 ? "soon" : ""}`} role="timer" aria-label="残り時間">
      {left > 0 ? <>残り {formatClock(left)}</> : <>時間切れ ＋{formatClock(-left)}</>}
    </p>
  );
}

export function Study({
  store,
  session,
  onFinish,
}: {
  store: Store;
  session: Session;
  onFinish: (results: AnswerResult[]) => void;
}) {
  const { settings, scheduler } = store;
  // Supplement・Column の語が入るセットは、設定に関係なく、もう一度のときの誤答も Supplement から選べるように（v0.15〜）
  const hasSupp = session.questions.some((x) => x.item.deck === "kinfre" && x.item.part !== "main");
  const pool = useMemo(
    () => poolOf(store.items, hasSupp ? { ...settings, includeSupplement: true } : settings, session.deck),
    [store.items, settings, session.deck, hasSupp],
  );
  const [queue, setQueue] = useState<Question[]>(session.questions);
  const [index, setIndex] = useState(0);
  const [unsure, setUnsure] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [results, setResults] = useState<AnswerResult[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(() => performance.now());
  const [tipsOpen, setTipsOpen] = useState(false);
  const tipsSeen = useRef(false); // 解き方を開いた問題は、自動で次へ進めない
  const retries = useRef(new Map<string, number>());
  const revealMs = useRef(0);
  const busy = useRef(false);
  const cardsSeen = useRef(new Map<string, CardState>());
  const examStart = useRef(performance.now());
  const exam = session.exam;

  const q = queue[index];
  const format: Format = q?.item.deck === "deru1000" ? "part5" : q?.choices ? "mc" : "flip";
  const hardMs = deckSettings(settings, session.deck).hardMs;
  // 回答後の画面を毎回見せるか（そのときは自動で次へ進めない）。文法は解説、単語の4択は訳・例文・右欄の補足。
  // めくるモードは答えを見てから自己採点するので対象外
  const alwaysExplain = q?.item.deck === "deru1000" ? settings.deruAlwaysExplain : format === "mc" && settings.kinfreAlwaysExplain;

  useEffect(() => {
    setStartedAt(performance.now());
    setUnsure(false);
    setRevealed(false);
    setFeedback(null);
    setTipsOpen(false);
    tipsSeen.current = false;
    stopSpeaking();
  }, [index]);

  useEffect(() => stopSpeaking, []);

  // 公式音声の URL を、問題を出したときに用意しておく（回答の直後に鳴らせるように）
  useEffect(() => {
    if (!q) return;
    const c = clipsFor(q.item, store.audioKeys, store.audioSegs);
    preloadClip(c.word ?? c.sentence);
    preloadClip(c.example);
  }, [q?.item.id, store.audioKeys, store.audioSegs]);

  // v0.13〜 単語の読み上げ：問題を出したときに単語、答えを出したときに例文（公式音声があれば公式、無ければ合成音声）
  // 前の問題の音を止める useEffect（[index]）より後に置く
  useEffect(() => {
    if (!q || q.item.deck !== "kinfre" || !settings.autoPlayWord || exam) return;
    const word = clipsFor(q.item, store.audioKeys, store.audioSegs).word;
    if (word) playOfficialNow(word, settings.officialRate);
    else speak(q.item.word, settings.speechRate);
  }, [index, q?.item.id]);

  /** 答えを出したときに例文を読み上げる（押した処理の中で呼ぶ。iPhone は押した直後でないと鳴らないことがある） */
  const sayExample = () => {
    if (!q || q.item.deck !== "kinfre" || !settings.autoPlayExample) return;
    const clip = clipsFor(q.item, store.audioKeys, store.audioSegs).example;
    if (clip) return playOfficialNow(clip, settings.officialRate);
    // 見出し語が読み取れていない例文（⚠）は、合成音声では穴のまま読んでしまうので読まない
    const raw = exampleText(q.item);
    if (raw && !exampleMissesWord(q.item)) speak(aiExample(q.item) ? raw : fixOcrCase(cleanExample(raw, q.item.word)), settings.speechRate);
  };

  // 直前の回答で増えた「もう一度」と結果を取りこぼさないよう、最新の値を受け取れるようにする
  const goNext = (curQueue: Question[] = queue, curResults: AnswerResult[] = results) => {
    if (index + 1 >= curQueue.length) return onFinish(curResults);
    // 次の問題の最初の表示に、前の問題の正誤（押せないボタン）が一瞬残らないよう、同じ更新でリセットする
    setFeedback(null);
    setUnsure(false);
    setRevealed(false);
    setTipsOpen(false);
    setIndex(index + 1);
  };

  // 迷わず正解したときは、テンポよく自動で次へ
  useEffect(() => {
    if (!feedback || !feedback.correct || feedback.rating < 3 || !settings.autoNext || alwaysExplain || tipsOpen || tipsSeen.current) return;
    const t = setTimeout(() => goNext(), 700);
    return () => clearTimeout(t);
    // feedback が変わったとき（と解き方を開いたとき）だけ動かす
  }, [feedback, tipsOpen]);

  async function submit(correct: boolean, rating: Rating, ms: number, chosen?: string) {
    if (busy.current || !q) return null;
    busy.current = true;
    try {
      const card = await recordAnswer(
        {
          id: q.item.id,
          mode: session.mode,
          rid: session.rid,
          roundNo: session.roundNo,
          format,
          correct,
          chosen,
          ms,
          unsure,
          rating,
          retry: q.retry,
          now: Date.now(),
          exam: exam?.id,
        },
        scheduler,
      );
      cardsSeen.current.set(q.item.id, card);
      // タイマー模試は本番と同じく、間違えた問題をその場でもう一度は出さない
      const nextQueue = exam ? queue : requeueIfWrong(queue, q, correct, retries.current, pool, settings.format, Math.random);
      const nextResults = q.retry ? results : [...results, { q, correct, rating, ms, unsure }];
      setQueue(nextQueue);
      setResults(nextResults);
      setError(null);
      return { card, nextQueue, nextResults };
    } catch (e) {
      setError(`記録に失敗しました：${(e as Error).message}`);
      return null;
    } finally {
      busy.current = false;
    }
  }

  async function choose(i: number) {
    if (feedback || !q?.choices) return;
    const ms = performance.now() - startedAt;
    const correct = i === q.answerIndex;
    // はじめて解く単語か（セット内のもう一度ではなく、まだ一度も答えていない）
    const before = cardsSeen.current.get(q.item.id) ?? store.cards.get(q.item.id);
    const firstTime = q.item.deck === "kinfre" && settings.kinfreFirstEasy && !q.retry && (!before || before.fsrs.state === 0);
    const rating = ratingForChoice(correct, ms, unsure, hardMs, firstTime);
    // 答えの画面で例文を読む。迷わず正解で自動で次へ進むときは、すぐ次の単語に切れるので読まない。記録の保存（await）より前に鳴らす
    const autoNextSoon = correct && rating >= 3 && settings.autoNext && !alwaysExplain;
    if (!exam && !autoNextSoon) sayExample();
    const done = await submit(correct, rating, ms, q.choiceIds?.[i]);
    if (!done) return;
    // タイマー模試は正誤を出さずに次へ（答え合わせは最後にまとめて）
    if (exam) goNext(done.nextQueue, done.nextResults);
    else setFeedback({ chosen: i, correct, rating, card: done.card, unsure });
  }

  function reveal() {
    revealMs.current = performance.now() - startedAt;
    sayExample();
    setRevealed(true);
  }

  async function rate(r: Rating) {
    const done = await submit(r > 1, r, revealMs.current);
    if (done) goNext(done.nextQueue, done.nextResults);
  }

  if (!q) {
    return (
      <div className="screen">
        <p className="empty">出題できる問題がありません。</p>
        <button className="btn" onClick={() => onFinish(results)}>
          ホームへ
        </button>
      </div>
    );
  }

  const note = store.notes.get(q.item.id);
  const card = cardsSeen.current.get(q.item.id) ?? store.cards.get(q.item.id);
  const previews = format === "flip" && revealed ? previewDue(card, q.item.id, Date.now(), scheduler) : null;
  const item = q.item;
  const chapter = item.deck === "deru1000" ? store.chapters.get(item.chapter) : undefined;
  const tipsRef = item.deck === "deru1000" ? tipsForItem(item, store.tips, store.chapterOfSection) : undefined;
  const clips = clipsFor(item, store.audioKeys, store.audioSegs);
  const openTips = () => {
    tipsSeen.current = true;
    setTipsOpen(true);
  };

  return (
    <div className={`screen study ${format === "part5" ? "part5" : ""}`}>
      <div className="study-top">
        <button
          className="icon-btn"
          onClick={() => {
            if (confirm("ここでやめますか？（ここまでの回答は保存済みです）")) onFinish(results);
          }}
        >
          ✕ やめる
        </button>
        <span className="study-label">{session.label}</span>
        <span className="study-count">
          {index + 1} / {queue.length}
        </span>
      </div>
      <ProgressBar value={index} max={queue.length} label="セットの進み具合" />
      {exam && <ExamClock startedAt={examStart.current} limitMs={exam.limitMs} />}
      {q.retry && <p className="retry-tag">さっき間違えた{item.deck === "deru1000" ? "問題" : "語"}：もう一度</p>}
      {q.source === "similar" && item.deck === "deru1000" && <p className="similar-tag">類題：最近ミスした分野（{item.section}）</p>}

      {item.deck === "deru1000" ? (
        <>
          <Part5Head item={item} chapter={chapter} />
          {!feedback && !exam && <Timer key={index} startedAt={startedAt} limitMs={hardMs} />}
        </>
      ) : (
        <WordHead item={item} />
      )}

      {(format === "mc" || format === "part5") && q.choices && (
        <>
          <div className={`choices ${format === "part5" ? "p5-choices" : ""}`}>
            {q.choices.map((c, i) => {
              let cls = "choice";
              if (feedback) {
                if (i === q.answerIndex) cls += " correct";
                else if (i === feedback.chosen) cls += " wrong";
                else cls += " dim";
              }
              return (
                <button
                  key={i}
                  className={cls}
                  onClick={() => choose(i)}
                  disabled={!!feedback}
                  lang={format === "part5" ? "en" : undefined}
                >
                  {item.deck === "deru1000" ? choiceLabel(item, i) : c}
                </button>
              );
            })}
          </div>
          {!feedback && (
            <button className={`unsure ${unsure ? "on" : ""}`} onClick={() => setUnsure(!unsure)} aria-pressed={unsure}>
              🤔 あやふや{unsure ? "（オン）" : ""}
            </button>
          )}
        </>
      )}

      {format === "flip" && !revealed && (
        <button className="btn big" onClick={reveal}>
          答えを見る
        </button>
      )}

      {format === "flip" && revealed && previews && item.deck === "kinfre" && (
        <>
          <ItemInfo item={item} note={note} card={card} speechRate={settings.speechRate} officialRate={settings.officialRate} clips={clips} />
          <div className="rate-grid">
            {([1, 2, 3, 4] as Rating[]).map((r) => (
              <button key={r} className={`rate rate-${r}`} onClick={() => rate(r)}>
                {RATING_LABEL[r]}
                <small>{formatInterval(Date.now(), previews[r])}</small>
              </button>
            ))}
          </div>
        </>
      )}

      {feedback && (
        <div className={`feedback ${feedback.correct ? "ok" : "ng"}`}>
          <p className="verdict">
            {feedback.correct ? "○ 正解" : "× 不正解"}
            <small>
              {RATING_LABEL[feedback.rating]}・次は{formatInterval(Date.now(), feedback.card.due)}
            </small>
          </p>
          {item.deck === "kinfre" &&
            !feedback.correct &&
            feedback.chosen !== undefined &&
            (() => {
              const picked = store.itemsById.get(q.choiceIds?.[feedback.chosen] ?? "");
              return picked?.deck === "kinfre" ? (
                <p className="confused">
                  選んだ「{picked.ja}」は <b lang="en">{picked.word}</b> の意味
                </p>
              ) : null;
            })()}
          {item.deck === "deru1000" ? (
            <Part5Info
              item={item}
              chapter={chapter}
              openExplanation={alwaysExplain || !feedback.correct || feedback.unsure}
              note={note}
              card={feedback.card}
              tips={tipsRef}
              onOpenTips={openTips}
              speechRate={settings.speechRate}
              officialRate={settings.officialRate}
              clips={clips}
            />
          ) : (
            <ItemInfo item={item} note={note} card={feedback.card} speechRate={settings.speechRate} officialRate={settings.officialRate} clips={clips} />
          )}
          <button className="btn big" onClick={() => goNext()}>
            次へ
          </button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {tipsOpen && tipsRef && <TipsSheetFor tipsRef={tipsRef} onClose={() => setTipsOpen(false)} />}
    </div>
  );
}
