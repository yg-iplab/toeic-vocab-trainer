// 周回の始め方を選ぶ画面（表示中の教材ごとに範囲の選び方が変わる）
import { useEffect, useMemo, useState } from "react";
import { unit, weakIds } from "../data/stats";
import { partName } from "../data/parseKinfre";
import { isMockChapter, isSuppScope, roundItemIds, type RoundScope } from "../srs/session";
import type { DeruItem, KinfreItem, Round } from "../types";
import { TopBar } from "./components";
import type { Store } from "./store";

type Props = {
  store: Store;
  activeRound?: Round;
  nextNo: number;
  suppRound?: Round; // v0.14〜 Supplement・Column の周回（本編と別の枠）
  suppNextNo?: number;
  onStart: (scope: RoundScope, label: string, order: Round["order"]) => void;
  onBack: () => void;
};

type Picked = { scope: RoundScope; label: string };

export function RoundSetup(props: Props) {
  const deck = props.store.settings.deck;
  const [order, setOrder] = useState<Round["order"]>("seq");
  const [picked, setPicked] = useState<Picked | null>(null);
  const scope = picked ?? { scope: { kind: "all" } as RoundScope, label: "" };
  const count = roundItemIds(props.store.items, scope.scope, "seq", Math.random, deck).length;
  // v0.14〜 Supplement・Column を選んだときは、Supplement の枠の周回だけが入れ替わる（本編の周回はそのまま）
  const supp = isSuppScope(scope.scope);
  const activeRound = supp ? props.suppRound : props.activeRound;
  const nextNo = supp ? (props.suppNextNo ?? 1) : props.nextNo;

  return (
    <div className="screen">
      <TopBar title="周回を始める" onBack={props.onBack} />
      {activeRound && (
        <p className="card warn">
          進行中の「{activeRound.label}」（{activeRound.cursor}/{activeRound.itemIds.length}）は、ここで終了扱いになります。記録は残ります。
        </p>
      )}
      {supp && props.activeRound && (
        <p className="card">
          Supplement・Column の周回は本編とは別に進みます。本編の「{props.activeRound.label}」はそのまま続けられます。
        </p>
      )}
      <section className="card form">
        <h2>範囲</h2>
        {deck === "deru1000" ? <DeruScope store={props.store} onChange={setPicked} /> : <KinfreScope store={props.store} onChange={setPicked} />}
        <h2>順番</h2>
        <div className="seg">
          <button className={order === "seq" ? "on" : ""} onClick={() => setOrder("seq")}>
            番号順
          </button>
          <button className={order === "shuffle" ? "on" : ""} onClick={() => setOrder("shuffle")}>
            シャッフル
          </button>
        </div>
      </section>
      <button className="btn big" disabled={count === 0 || !picked} onClick={() => picked && props.onStart(picked.scope, picked.label, order)}>
        {nextNo}周目を始める（{count}
        {unit(deck)}）
      </button>
    </div>
  );
}

/** 選んだ範囲が変わったら親に知らせる */
function useReport(onChange: (p: Picked) => void, p: Picked) {
  const key = JSON.stringify(p);
  useEffect(() => onChange(p), [key]);
}

function KinfreScope({ store, onChange }: { store: Store; onChange: (p: Picked) => void }) {
  type Choice = "all" | "section" | "track" | "range" | "weak" | "part" | "supp";
  const main = useMemo(() => store.items.filter((i): i is KinfreItem => i.deck === "kinfre" && i.part === "main"), [store.items]);
  // v0.14〜 Supplement・Column（本の順）と、それぞれの題（章ファイルの「章」の最初の区切り）と語数
  const parts = useMemo(() => {
    const m = new Map<string, { part: string; title: string; n: number; order: number }>();
    for (const i of store.items) {
      if (i.deck !== "kinfre" || i.part === "main") continue;
      const p = m.get(i.part) ?? { part: i.part, title: i.section.split(" / ")[0] || partName(i.part), n: 0, order: i.order };
      p.n++;
      p.order = Math.min(p.order, i.order);
      m.set(i.part, p);
    }
    return [...m.values()].sort((a, b) => a.order - b.order);
  }, [store.items]);
  const suppTotal = parts.reduce((s, p) => s + p.n, 0);
  const [part, setPart] = useState(parts[0]?.part ?? "");
  const partNow = parts.some((p) => p.part === part) ? part : (parts[0]?.part ?? "");
  const sections = useMemo(() => [...new Set(main.map((i) => i.section))], [main]);
  const tracks = useMemo(() => [...new Set(main.map((i) => i.track).filter((t): t is number => t !== undefined))], [main]);
  const maxNo = main.reduce((m, i) => Math.max(m, i.no), 0);

  const [choice, setChoice] = useState<Choice>("all");
  const [section, setSection] = useState(sections[0] ?? "");
  const [track, setTrack] = useState(tracks[0] ?? 1);
  const [from, setFrom] = useState(1);
  const [to, setTo] = useState(Math.min(100, maxNo || 100));
  // 苦手だけ（v0.8〜）：ミスしたことのある語・最後の回答が「難しい」「あやふや」の語。範囲は既定で本編すべて
  const [weakFrom, setWeakFrom] = useState(1);
  const [weakTo, setWeakTo] = useState(maxNo || 1000);
  const weak = useMemo(() => weakIds(store.items, store.cards, store.logs, weakFrom, weakTo), [store.items, store.cards, store.logs, weakFrom, weakTo]);

  const picked = ((): Picked => {
    switch (choice) {
      case "all":
        return { scope: { kind: "all" }, label: `本編 1–${maxNo}` };
      case "section":
        return { scope: { kind: "section", section }, label: section };
      case "track":
        return { scope: { kind: "track", track }, label: `track ${track}` };
      case "range":
        return { scope: { kind: "range", from, to }, label: `${from}–${to}` };
      case "weak":
        return { scope: { kind: "ids", ids: weak }, label: `苦手だけ ${weakFrom}–${weakTo}` };
      case "part":
        return { scope: { kind: "part", part: partNow }, label: parts.find((p) => p.part === partNow)?.title ?? partName(partNow) };
      case "supp":
        return { scope: { kind: "supp" }, label: "Supplement・Column すべて" };
    }
  })();
  useReport(onChange, picked);

  return (
    <>
      <label className="radio">
        <input type="radio" checked={choice === "all"} onChange={() => setChoice("all")} /> 本編すべて（1–{maxNo}）
      </label>
      <label className="radio">
        <input type="radio" checked={choice === "section"} onChange={() => setChoice("section")} /> レベル別
      </label>
      {choice === "section" && (
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          {sections.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      )}
      <label className="radio">
        <input type="radio" checked={choice === "track"} onChange={() => setChoice("track")} /> track 別（100語ずつ）
      </label>
      {choice === "track" && (
        <select value={track} onChange={(e) => setTrack(Number(e.target.value))}>
          {tracks.map((t) => (
            <option key={t} value={t}>
              track {t}
            </option>
          ))}
        </select>
      )}
      <label className="radio">
        <input type="radio" checked={choice === "range"} onChange={() => setChoice("range")} /> 番号で指定
      </label>
      {choice === "range" && (
        <div className="range-inputs">
          <input type="number" inputMode="numeric" min={1} max={maxNo} value={from} onChange={(e) => setFrom(Number(e.target.value))} />
          <span>〜</span>
          <input type="number" inputMode="numeric" min={1} max={maxNo} value={to} onChange={(e) => setTo(Number(e.target.value))} />
        </div>
      )}
      <label className="radio">
        <input type="radio" checked={choice === "weak"} onChange={() => setChoice("weak")} /> 苦手だけ（ミスした語・最後が「難しい」「あやふや」の語）
      </label>
      {choice === "weak" && (
        <>
          <div className="range-inputs">
            <input type="number" inputMode="numeric" min={1} max={maxNo} value={weakFrom} onChange={(e) => setWeakFrom(Number(e.target.value))} aria-label="苦手だけ：から" />
            <span>〜</span>
            <input type="number" inputMode="numeric" min={1} max={maxNo} value={weakTo} onChange={(e) => setWeakTo(Number(e.target.value))} aria-label="苦手だけ：まで" />
          </div>
          <p className="sub">いまの対象：{weak.length}語。試験前の仕上げ（12/18 など）に使います。</p>
        </>
      )}
      {parts.length > 0 && (
        <>
          <label className="radio">
            <input type="radio" checked={choice === "part"} onChange={() => setChoice("part")} /> Supplement・Column ごと
          </label>
          {choice === "part" && (
            <select value={partNow} onChange={(e) => setPart(e.target.value)} aria-label="Supplement・Column">
              {parts.map((p) => (
                <option key={p.part} value={p.part}>
                  {p.title}（{p.n}問）
                </option>
              ))}
            </select>
          )}
          <label className="radio">
            <input type="radio" checked={choice === "supp"} onChange={() => setChoice("supp")} /> Supplement・Column すべて（{suppTotal}問）
          </label>
          {(choice === "part" || choice === "supp") && <p className="sub">本編の周回とは別に進みます（本編の周回は閉じません）。</p>}
        </>
      )}
    </>
  );
}

function DeruScope({ store, onChange }: { store: Store; onChange: (p: Picked) => void }) {
  type Choice = "all" | "chapters" | "mocks" | "chapter" | "block" | "mock" | "range";
  const items = useMemo(() => store.items.filter((i): i is DeruItem => i.deck === "deru1000"), [store.items]);
  const keys = useMemo(() => {
    const present = new Set(items.map((i) => i.chapter));
    const order = (k: string) => store.chapters.get(k)?.order ?? 999;
    return [...present].sort((a, b) => order(a) - order(b) || a.localeCompare(b));
  }, [items, store.chapters]);
  const chapterKeys = keys.filter((k) => !isMockChapter(k));
  const mockKeys = keys.filter(isMockChapter);
  const labelOf = (k: string) => store.chapters.get(k)?.label ?? k;
  const minNo = items.reduce((m, i) => Math.min(m, i.no), Infinity);
  const maxNo = items.reduce((m, i) => Math.max(m, i.no), 0);

  const [choice, setChoice] = useState<Choice>(chapterKeys.length ? "chapter" : mockKeys.length ? "mock" : "all");
  const [chapter, setChapter] = useState(chapterKeys[0] ?? "");
  const [blockChapter, setBlockChapter] = useState(chapterKeys[0] ?? "");
  const blocks = useMemo(
    () => [...new Set(items.filter((i) => i.chapter === blockChapter).sort((a, b) => a.order - b.order).map((i) => i.block))],
    [items, blockChapter],
  );
  const [block, setBlock] = useState(blocks[0] ?? "");
  const [mock, setMock] = useState(mockKeys[0] ?? "");
  const [from, setFrom] = useState(Number.isFinite(minNo) ? minNo : 1);
  const [to, setTo] = useState(Number.isFinite(minNo) ? Math.min(maxNo, minNo + 29) : 30);
  const blockNow = blocks.includes(block) ? block : (blocks[0] ?? "");

  const count = (kind: RoundScope) => roundItemIds(store.items, kind, "seq", Math.random, "deru1000").length;

  const picked = ((): Picked => {
    switch (choice) {
      case "all":
        return { scope: { kind: "all" }, label: "文法すべて" };
      case "chapters":
        return { scope: { kind: "chapters" }, label: "章すべて" };
      case "mocks":
        return { scope: { kind: "mocks" }, label: "模試すべて" };
      case "chapter":
        return { scope: { kind: "chapter", chapter }, label: labelOf(chapter) };
      case "block":
        return { scope: { kind: "block", chapter: blockChapter, block: blockNow }, label: `${labelOf(blockChapter)}・${blockNow}` };
      case "mock":
        return { scope: { kind: "chapter", chapter: mock }, label: labelOf(mock) };
      case "range":
        return { scope: { kind: "range", from, to }, label: `${String(from).padStart(4, "0")}–${String(to).padStart(4, "0")}` };
    }
  })();
  useReport(onChange, picked);

  const radio = (c: Choice, text: string) => (
    <label className="radio">
      <input type="radio" checked={choice === c} onChange={() => setChoice(c)} /> {text}
    </label>
  );
  const chapterSelect = (value: string, set: (v: string) => void, list: string[], aria: string) => (
    <select value={value} onChange={(e) => set(e.target.value)} aria-label={aria}>
      {list.map((k) => (
        <option key={k} value={k}>
          {labelOf(k)}（{count({ kind: "chapter", chapter: k })}問）
        </option>
      ))}
    </select>
  );

  return (
    <>
      {chapterKeys.length > 0 && radio("chapter", "章ごと")}
      {choice === "chapter" && chapterSelect(chapter, setChapter, chapterKeys, "章")}
      {chapterKeys.length > 0 && radio("block", "ブロックごと（章の中の区切り）")}
      {choice === "block" && (
        <>
          {chapterSelect(blockChapter, setBlockChapter, chapterKeys, "ブロックの章")}
          <select value={blockNow} onChange={(e) => setBlock(e.target.value)} aria-label="ブロック">
            {blocks.map((b) => (
              <option key={b} value={b}>
                {b}（{count({ kind: "block", chapter: blockChapter, block: b })}問）
              </option>
            ))}
          </select>
        </>
      )}
      {mockKeys.length > 0 && radio("mock", "模試セットごと")}
      {choice === "mock" && chapterSelect(mock, setMock, mockKeys, "模試セット")}
      {chapterKeys.length > 0 && radio("chapters", `章すべて（${count({ kind: "chapters" })}問）`)}
      {mockKeys.length > 0 && radio("mocks", `模試すべて（${count({ kind: "mocks" })}問）`)}
      {radio("all", `すべて（${items.length}問）`)}
      {radio("range", "番号で指定")}
      {choice === "range" && (
        <div className="range-inputs">
          <input type="number" inputMode="numeric" min={minNo} max={maxNo} value={from} onChange={(e) => setFrom(Number(e.target.value))} aria-label="から" />
          <span>〜</span>
          <input type="number" inputMode="numeric" min={minNo} max={maxNo} value={to} onChange={(e) => setTo(Number(e.target.value))} aria-label="まで" />
        </div>
      )}
    </>
  );
}
