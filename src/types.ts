// アプリ全体で使うデータの形
// 項目名は既存スキーマ（10_Projects/toeic800/knowledge/schema.md・deru1000_schema.md）に合わせる

/** 教材の種類。kinfre＝単語、deru1000＝文法（Part 5） */
export type Deck = "kinfre" | "deru1000";
export const DECKS: Deck[] = ["kinfre", "deru1000"];

/** 番号の接頭辞から教材を見分ける（記録側は id しか持たないため） */
export function deckOf(id: string): Deck {
  return id.startsWith("deru1000-") ? "deru1000" : "kinfre";
}

/** 教材の1問・1語に共通する部分（読み込むだけ。アプリは書き換えない） */
type ItemBase = {
  id: string;
  no: number;
  order: number; // 並び順（教材の中で）
  section: string;
  quality?: string;
};

/** 単語の1語 */
export type KinfreItem = ItemBase & {
  deck: "kinfre";
  // id: "kinfre-0032" / "kinfre-s01-0021" / "kinfre-c02-0001"（v0.14〜 Column 2）
  part: "main" | string; // 本編は "main"、Supplement は "s01" など、Column は "c02"
  track?: number;
  word: string;
  pos: string[];
  ja: string;
  example_en?: string;
  example_ja?: string;
  example_en_blank?: string;
  notes_right?: string;
  example_fixed?: string; // 抜けていた語を補った例文の印（章ファイルの「例文補完」。補い方の説明）
  appear_parts?: string[];
  appear_text?: string; // v0.14〜 「出るパート」の書き方そのまま（例 "3・4・7"、意味が2つなら "7／3・4"）。表示用
  no_label?: string; // v0.14〜 本の番号の見せ方（章ファイルの「本の番号」。例 "S1 選択肢-1"、"S6-001-2"）。無ければ番号から作る
  prompt_en?: string; // v0.14〜 問題に見出し語と一緒に出すフレーズ（章ファイルの「出題句」。多義語は意味ごとに1問なので、どの意味かをこれで示す）
  example_en2?: string; // v0.14〜 2つ目の例文（意味が2つあり、本に例文が2つある語）
  example_ja2?: string;
  mnemonic_src?: string; // 章ファイルに既に書かれていた覚え方
  wrong_note_src?: string; // 章ファイルに既に書かれていたミス
  dataVersion?: string; // v0.13〜 章ファイルの頭の「- 版: 20261202」（古い章ファイルには無い）
  // v0.16〜 本に無い補足（Supplement・Column の語に AI が足したもの。章ファイルの「AI補足」に何を足したかが書いてある）
  usage?: string; // 用法（語法の型。例「〇〇 S V（後ろは文）」）
  commentary?: string; // 解説（TOEIC での出方）
  example_hl?: string; // 例文の中で太字にする部分（章ファイルの「強調」。2か所なら " | " でつなぐ）
  ai_added?: string; // AI が足した欄の名前（例「品詞・用法・例文・解説・覚え方（2026-12-10）」）
};

/** 文法（Part 5）の1問。選択肢は本のまま（アプリで作らない） */
export type DeruItem = ItemBase & {
  deck: "deru1000";
  // id: "deru1000-0042"
  chapter: string; // 章は "c01"〜、模試セットは "m01"〜
  block: string; // ブロック（末尾の（…）を外したもの）
  blockFull?: string; // 章ファイルの block の値そのまま
  stem: string; // 空所は -------
  choices: string[]; // (A)(B)… の記号を外した本文
  answer: string; // "A"〜
  explanation?: string;
  translation?: string;
  vocab?: string;
};

export type Item = KinfreItem | DeruItem;

/** 文法の章・模試セット（章ファイルの先頭から取る。端末の中だけに置く） */
export type ChapterInfo = {
  key: string; // "c01" / "m01"
  deck: "deru1000";
  label: string; // 章ファイルの見出し
  order: number;
  tips: { k: string; v: string }[]; // 章ファイル冒頭の要点（解き方の手順など）
};

/** 文法の解き方（Drive の deru1000/tips/*.md 1本）。教材なので端末の中だけに置き、バックアップには入れない */
export type TipsDoc = {
  key: string; // 章は "c01"〜（ChapterInfo.key と同じ）、巻頭（使い方のページ）は "intro"
  title: string; // ファイルの見出し
  order: number; // 巻頭 0、章は章の番号
  md: string; // ファイルの中身（Markdown）
  fileName: string;
  importedAt: number;
};

/**
 * 公式音声の1本（端末の中だけに置く。教材なのでバックアップには入れない）
 * 単語は track ごとに1本（key "kinfre-en-01"）を、時間の表（AudioSeg）で区切って鳴らす。文法は1問1本（key "deru1000-0001"）
 */
export type AudioRow = {
  key: string;
  deck: Deck;
  track?: number;
  /** 音声のバイト列（v0.7〜）。iPhone は Blob のままだと IndexedDB に入らない・後で読めないことがあるので、バイト列で持つ */
  data?: ArrayBuffer;
  type?: string; // 例 "audio/mpeg"
  /** v0.6 までに入れた音声（Blob のまま） */
  blob?: Blob;
  size: number; // バイト数（一覧で容量を出すため）
  name: string; // 元のファイル名
  importedAt: number;
};

/** 単語の音声の「何秒〜何秒」（Mac で作る時間の表 kinfre_audio_index.json から）。秒の数字だけで、教材の文は持たない */
export type AudioSeg = {
  id: string; // "kinfre-0001"
  key: string; // AudioRow.key
  word?: [number, number];
  example?: [number, number];
};

/** FSRS のカード（保存用に日付を数値にしたもの） */
export type StoredFsrs = {
  due: number;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number; // 0=New 1=Learning 2=Review 3=Relearning
  last_review: number | null;
};

export type Status = "new" | "learning" | "known" | "missed";

/** 1問の「いまの状態」。ReviewLog を足すたびに更新する */
export type CardState = {
  id: string;
  due: number; // 次に出す日時（ミリ秒）。検索用に fsrs.due と同じ値を持つ
  fsrs: StoredFsrs;
  status: Status;
  miss_count: number;
  correct_count: number;
  last_reviewed?: string; // YYYY-MM-DD
  last_correct?: boolean;
};

export type Mode = "round" | "daily" | "exam"; // exam＝タイマー模試（v0.11〜）
export type Format = "mc" | "flip" | "part5"; // 4択 / めくる / Part 5
export type KinfreFormat = "mc" | "flip";
export type Rating = 1 | 2 | 3 | 4; // もう一度 / 難しい / 正解 / 簡単

/** 1回答 = 1行。消さずに足していく（記録の正本） */
export type ReviewLog = {
  seq?: number;
  id: string;
  ts: number; // 回答した日時（ミリ秒）
  day: string; // YYYY-MM-DD（端末の日付）
  mode: Mode;
  round?: number; // 何周目か
  rid?: number; // どの周回か（Round.rid）
  format: Format;
  correct: boolean;
  // 選んだ答え。単語は取り違えた語の番号、文法は選んだ記号（"B"）。教材の文は入れない
  chosen?: string;
  ms: number;
  unsure: boolean;
  rating: Rating;
  retry: boolean; // セット内のもう一度
  exam?: string; // タイマー模試の1回の印（同じ回の回答に同じ値。v0.11〜）
};

/** 自分のメモ（既存オーバーレイと同じ項目。単語は custom_example、文法は custom_note） */
export type UserNote = {
  id: string;
  mnemonic?: string;
  wrong_note?: string;
  custom_example?: string;
  custom_note?: string;
  updated_at?: number;
};

/** 周回（1周目・2周目…）。進行中の周回は教材ごとに1つ */
export type Round = {
  rid?: number;
  deck: Deck; // 版1の記録には無い（読み込むときに kinfre を入れる）
  lane?: "supp"; // v0.14〜 単語の Supplement・Column の周回。本編の周回（lane なし）とは別に進む（始めても本編の周回を閉じない）
  no: number; // 何周目か（教材ごと）
  label: string;
  itemIds: string[];
  cursor: number; // 次に出す位置
  order: "seq" | "shuffle";
  startedAt: number;
  finishedAt?: number;
  parentRid?: number; // 「ミスだけもう1周」の元になった周回
};

export type Settings = {
  deck: Deck; // ホームで表示中の教材
  // 単語
  setSize: number;
  hardMs: number; // これより遅い正解は「難しい」扱い
  newPerDay: number;
  newStartNo: number; // 今日の学習の新しい語を、この番号から出す（最後まで行ったら最初へ）。v0.8〜
  format: KinfreFormat;
  includeSupplement: boolean; // 今日の学習に Supplement・Column 2 も入れる
  kinfreAlwaysExplain: boolean; // 4択の回答後、迷わず正解でも訳・例文・右欄の補足を開いたままにする（自動で次へは進まない）
  kinfreFirstEasy: boolean; // はじめての語を4択で迷わず速く正解したら「簡単」（次は1週間ほど先）。v0.8〜
  // 文法（Part 5）
  deruSetSize: number;
  deruHardMs: number;
  deruNewPerDay: number;
  deruAlwaysExplain: boolean; // 回答後、正誤・あやふやに関係なく解説と全訳を開いておく（自動で次へは進まない）
  // 共通
  examPlan: boolean; // 試験日までの計画で「今日の学習」を組む（v0.15〜。srs/plan.ts。オンのあいだ、教材ごとの新しい数・復習の割合は使わない）
  reviewRatio: number; // 今日の学習で復習が占める割合
  examDate: string; // YYYY-MM-DD
  retention: number; // FSRS の目標保持率
  autoNext: boolean;
  speechRate: number; // 合成音声（端末の読み上げ）の速さ（1 がふつう）
  officialRate: number; // 公式音声の速さ（v0.8〜。既定 1＝本番と同じ）
  autoPlayWord: boolean; // 単語の問題を出したときに、単語を読み上げる（v0.8〜 回答の直後 → v0.13〜 問題を出したとき。公式音声が無ければ合成）
  autoPlayExample: boolean; // 単語の答えを出したときに、例文を読み上げる（v0.13〜。公式音声が無ければ合成）
  // バックアップの保存先。アプリからは保存先を選べない（共有の画面で選ぶ）ので、書き出すたびにこの場所を案内する
  backupPlace: string;
  // v0.25〜 基礎固めコース（srs/course.ts）。コースの開始日から、単語と文法を本の順に1からもう一度通す（記録は消さない）
  course: boolean;
  coursePause: string; // YYYY-MM-DD。この日からコースの開始日の前日まで、アプリの演習を休む（公式問題集に集中する期間）
  courseStart: string; // YYYY-MM-DD
  trials: Trial[]; // 実力試し（公式問題集を2時間通しで解く予定。前の回から1か月以上あける）
  inputGoal: string; // v0.26〜 YYYY-MM-DD。コースの開始日からこの日までは、単語と文法のインプットを周で回す（空なら使わない）
  settingsRev?: number; // v0.26〜 保存した設定の版（古い既定の日付を新しい既定へ移すため。data/db.ts の getSettings）
};

/** 実力試しの1回（v0.25〜）。終わったかどうかは「いまの実力の目安」に入れた点（同じ回の名前）で見る */
export type Trial = { label: string; date: string };

/**
 * 実力試しの予定の既定（2026-12-16 AI提案。設定で変えられる）
 * 公式13 TEST2 → 公式12 TEST1 → 公式12 TEST2 を5週ずつあける。
 * v0.26〜 2/28 まではインプットの集中期間なので、1回目を 2/6 → 3/6 へ（2026-12-22）。公式12 TEST1 は 11/24 に途中まで解いたので、記憶が薄れるように後ろへ
 */
export const DEFAULT_TRIALS: Trial[] = [
  { label: "公式13 TEST2", date: "2027-03-06" },
  { label: "公式12 TEST1", date: "2027-04-10" },
  { label: "公式12 TEST2", date: "2027-05-15" },
];
/** v0.25 の既定（保存した設定がこれと同じなら、v0.26 で DEFAULT_TRIALS へ移す） */
export const V025_TRIALS: Trial[] = [
  { label: "公式13 TEST2", date: "2027-02-06" },
  { label: "公式12 TEST1", date: "2027-03-13" },
  { label: "公式12 TEST2", date: "2027-04-17" },
];
/** 設定の版。上げたら data/db.ts の getSettings に移し方を書く */
export const SETTINGS_REV = 26;

/** 模試・IPの種類（v0.10〜） */
export type MockKind = "official" | "ip" | "other";

/**
 * 模試・IPの点（v0.10〜）。自分で入れる。meta "mockScores" に置くのでバックアップにも入る。教材の文は入れない
 * 公式問題集は本の換算表の参考スコア範囲を範囲のまま、IP は画面の点（下限＝上限）
 */
export type MockScore = {
  id: string;
  date: string; // YYYY-MM-DD
  kind: MockKind;
  label: string; // 例「公式12 T1」（自分で書く）
  l?: [number, number]; // リスニングの範囲（Rだけの回は無し）
  r?: [number, number]; // リーディングの範囲
  updatedAt: number;
  deletedAt?: number; // 消した印（ほかの端末の記録と合わせたときに戻ってこないように）
};

export const DEFAULT_BACKUP_PLACE ="iCloud Drive › TOEICトレーナー › バックアップ";

export const DEFAULT_SETTINGS: Settings = {
  deck: "kinfre",
  setSize: 10,
  hardMs: 3000,
  newPerDay: 20,
  newStartNo: 1,
  format: "mc",
  includeSupplement: false,
  kinfreAlwaysExplain: true,
  kinfreFirstEasy: true,
  deruSetSize: 10,
  deruHardMs: 30000, // 本の目安は1問20〜30秒
  deruNewPerDay: 20,
  deruAlwaysExplain: true,
  examPlan: true,
  reviewRatio: 0.7,
  examDate: "2026-12-19",
  retention: 0.9,
  autoNext: true,
  speechRate: 0.9,
  officialRate: 1,
  autoPlayWord: true,
  autoPlayExample: true,
  backupPlace: DEFAULT_BACKUP_PLACE,
  course: true,
  coursePause: "2026-12-16",
  courseStart: "2026-12-26", // v0.26〜 12/21 → 12/26（2026-12-22：12/26 から再開）
  trials: DEFAULT_TRIALS,
  inputGoal: "2027-02-27", // v0.26〜 インプットの集中期間の終わり
  settingsRev: 26,
};

/** 教材ごとに分かれている設定を取り出す */
export function deckSettings(s: Settings, deck: Deck): { setSize: number; hardMs: number; newPerDay: number; newStartNo: number } {
  return deck === "deru1000"
    ? { setSize: s.deruSetSize, hardMs: s.deruHardMs, newPerDay: s.deruNewPerDay, newStartNo: 1 }
    : { setSize: s.setSize, hardMs: s.hardMs, newPerDay: s.newPerDay, newStartNo: s.newStartNo };
}

/** 出題1問分 */
export type Question = {
  item: Item;
  choices?: string[]; // 4択・Part 5 のとき（表示する選択肢）
  choiceIds?: string[]; // 記録用：単語は各選択肢がどの語の訳か、文法は記号（"A"…）
  answerIndex?: number;
  retry: boolean;
  // similar＝最近ミスした分野と同じ分野の、まだ解いていない問題（文法の類題）
  source: "due" | "leech" | "new" | "similar" | "other" | "round" | "retry";
};

export const LETTERS = "ABCDEFGH";
