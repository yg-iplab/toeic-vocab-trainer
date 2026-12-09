// 回答後に見せる教材の文の整え方（例文・語彙）。教材の文そのものは書き換えず、見せ方だけを決める

type ExampleSource = { word: string; example_en?: string; example_en_blank?: string; example_hl?: string };

/** v0.16〜 本に例文が無く、AI が足した例文か（章ファイルの「AI補足」に「例文」がある） */
export function aiExample(item: { ai_added?: string }): boolean {
  return !!item.ai_added?.includes("例文");
}

/** 回答後に見せる例文。全文（例文EN）を優先する。穴あき（頭文字＋---）は出題用なので、全文が無いときだけ */
export function exampleText(item: ExampleSource): string | undefined {
  return item.example_en ?? item.example_en_blank;
}

/**
 * 例文に見出し語が入っていないか（教材データを作ったときの読み取り漏れ。赤字の語が落ちて頭文字だけ残るなど）
 * 活用形（-s・-ed・-ing など）も入っている扱いにするため、見出し語の最初の語の語幹（末尾3文字を除く・最低3文字）で探す
 */
export function exampleMissesWord(item: ExampleSource): boolean {
  const text = exampleText(item);
  // v0.16〜 太字にする部分が章ファイルに書いてあり（AI が足した例文）、例文に全部あれば、見出し語は入っている
  if (text && hlParts(item.example_hl).length && hlParts(item.example_hl).every((h) => text.includes(h))) return false;
  const head = item.word.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z'-]/g, "") ?? "";
  if (!text || !head) return false;
  const stem = head.slice(0, Math.max(3, head.length - 3));
  if (text.toLowerCase().includes(stem)) return false;
  // v0.14〜 語幹で探せない不規則な活用（過去形など）も入っている扱いにする
  const tokens: string[] = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return !(IRREGULAR[head] ?? []).some((f) => tokens.includes(f));
}

/**
 * 語幹（末尾3文字を除く）では見つからない不規則な活用（v0.14〜。例文の中の見出し語を探すときだけ使う）
 * 見出し語が原形で、例文では過去形・過去分詞になっているとき（一般的な不規則動詞の表。教材の語の一覧ではない）
 */
const IRREGULAR: Record<string, string[]> = {
  arise: ["arose", "arisen"],
  bear: ["bore", "borne"],
  become: ["became"],
  bring: ["brought"],
  build: ["built"],
  buy: ["bought"],
  catch: ["caught"],
  come: ["came"],
  deal: ["dealt"],
  do: ["did"],
  draw: ["drew", "drawn"],
  drive: ["drove"],
  fall: ["fell"],
  feel: ["felt"],
  find: ["found"],
  fly: ["flew", "flown"],
  get: ["got"],
  give: ["gave"],
  go: ["went"],
  grow: ["grew", "grown"],
  hang: ["hung"],
  have: ["had"],
  hold: ["held"],
  keep: ["kept"],
  know: ["knew", "known"],
  lay: ["laid"],
  lead: ["led"],
  leave: ["left"],
  lend: ["lent"],
  lie: ["lay", "lain"],
  make: ["made"],
  mean: ["meant"],
  meet: ["met"],
  overcome: ["overcame"],
  pay: ["paid"],
  rise: ["rose", "risen"],
  run: ["ran"],
  say: ["said"],
  see: ["saw", "seen"],
  seek: ["sought"],
  sell: ["sold"],
  send: ["sent"],
  shake: ["shook"],
  sit: ["sat"],
  sleep: ["slept"],
  speak: ["spoke", "spoken"],
  spend: ["spent"],
  stand: ["stood"],
  stick: ["stuck"],
  strike: ["struck"],
  take: ["took"],
  teach: ["taught"],
  tear: ["tore", "torn"],
  tell: ["told"],
  think: ["thought"],
  throw: ["threw", "thrown"],
  understand: ["understood"],
  undertake: ["undertook"],
  wear: ["wore", "worn"],
  win: ["won"],
  write: ["wrote", "written"],
};

/** 見出し語の最初の語（小文字・前後の記号なし）と、その語幹（末尾3文字を除く・最低3文字）と、不規則な活用 */
function headOf(word: string): { head: string; stem: string; forms: string[] } {
  const head = (word.trim().split(/\s+/)[0] ?? "").toLowerCase().replace(/[^a-z0-9'-]/g, "").replace(/^[-']+|[-']+$/g, "");
  return { head, stem: head.slice(0, Math.max(3, head.length - 3)), forms: IRREGULAR[head] ?? [] };
}

/** 語の芯（小文字・前後の記号を外す。語の中のハイフンは残す） */
const coreOf = (token: string) => token.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");

/** いくつかの語の中で、見出し語に当たるもの（同じ語 → 見出し語で始まる語 → 語幹で始まる語 の順）。無ければ -1 */
function findHead(cores: (string | null)[], word: string): number {
  const { head, stem, forms } = headOf(word);
  if (!head) return -1;
  for (const ok of [(c: string) => c === head, (c: string) => c.startsWith(head), (c: string) => forms.includes(c), (c: string) => c.startsWith(stem)]) {
    const i = cores.findIndex((c) => c !== null && c !== "" && ok(c));
    if (i >= 0) return i;
  }
  return -1;
}

/**
 * 例文の読み取りのかけらを、表示のときだけ落とす（v0.8〜。章ファイルは書き換えない）
 * - 全角の英数字・記号を半角に（NFKC）
 * - 見出し語の語のすぐ前後に残ったハイフン、隣に1つだけ立つハイフン・「頭文字＋---」のかけらを落とす
 *   （公式音声の聞き取りで補った語のそばに、元の穴あきの印が残っているため）
 * - 見出し語が例文に無いとき（⚠ の語）は、穴の手がかりを残すため何も落とさない。ハイフンでつないだ本物の語は変えない
 */
export function cleanExample(text: string, word: string): string {
  const t = text.normalize("NFKC");
  const parts = t.split(/(\s+)/); // 偶数番目が語、奇数番目が空白
  const hit = findHead(
    parts.map((p, i) => (i % 2 === 0 ? coreOf(p) : null)),
    word,
  );
  if (hit < 0) return t;
  const w = word.trim();
  if (!w.startsWith("-")) parts[hit] = parts[hit].replace(/^-+/, "");
  if (!w.endsWith("-")) parts[hit] = parts[hit].replace(/-+(?=[^A-Za-z0-9]*$)/, "");
  // かけら：ハイフンと記号（| ! = _ ~ *）だけの語、または「頭文字1〜3字＋ハイフン2つ以上」。見出し語の隣から続く分だけ落とす
  const junk = (p: string) => /^[-|!=_~*]*-[-|!=_~*]*[.,;:!?]?$/.test(p) || /^[A-Za-z]{1,3}-{2,}[.,;:!?]?$/.test(p);
  for (const dir of [-1, 1]) {
    for (let j = hit + 2 * dir; j >= 0 && j < parts.length && junk(parts[j]); j += 2 * dir) {
      parts[j] = parts[j].match(/[.,;:!?]$/)?.[0] ?? ""; // 句読点は残す
      parts[j - dir] = ""; // 見出し語の側の空白
    }
  }
  return parts
    .join("")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export type TextPart = { text: string; hit: boolean };

/** 例文の中の見出し語を太字にするための区切り（2語以上の見出し語は、続いて出てくればまとめて） */
/** 章ファイルの「強調」（" | " で区切る）を部分ごとに */
function hlParts(hl: string | undefined): string[] {
  return (hl ?? "").split("|").map((h) => h.trim()).filter(Boolean);
}

/**
 * 例文の中の見出し語を太字にする部分に分ける。v0.16〜 章ファイルに「強調」があれば、その文字どおりの部分（2か所まで可）を太字にする。
 * 無い・例文に見つからないときは見出し語から探す（highlightParts）
 */
export function highlightExample(text: string, word: string, hl?: string): TextPart[] {
  const want = hlParts(hl);
  if (want.length) {
    const out: TextPart[] = [];
    let rest = text;
    for (const h of want) {
      const at = rest.indexOf(h);
      if (at < 0) return highlightParts(text, word);
      if (at > 0) out.push({ text: rest.slice(0, at), hit: false });
      out.push({ text: h, hit: true });
      rest = rest.slice(at + h.length);
    }
    if (rest) out.push({ text: rest, hit: false });
    return out;
  }
  return highlightParts(text, word);
}

export function highlightParts(text: string, word: string): TextPart[] {
  const split = (at: number, len: number): TextPart[] =>
    [
      { text: text.slice(0, at), hit: false },
      { text: text.slice(at, at + len), hit: true },
      { text: text.slice(at + len), hit: false },
    ].filter((p) => p.text !== "");
  const words = word.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) {
    const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // v0.14〜 2語以上の見出し語の最初の語は、不規則な活用でもよい（原形 → 過去形）
    const first = [words[0], ...headOf(word).forms].map(esc).join("|");
    const m = new RegExp(`\\b(?:${first})\\s+${words.slice(1).map(esc).join("\\s+")}\\b`, "i").exec(text);
    if (m) return split(m.index, m[0].length);
  }
  const tokens = [...text.matchAll(/[A-Za-z0-9][A-Za-z0-9'-]*[A-Za-z0-9]|[A-Za-z0-9]/g)];
  const i = findHead(
    tokens.map((m) => coreOf(m[0])),
    word,
  );
  if (i < 0) return [{ text, hit: false }];
  return split(tokens[i].index ?? 0, tokens[i][0].length);
}

export type VocabPair = { en: string; ja: string };

// 「英語（日本語の訳）」の組。英語は直前の英字の並び、かっこの中には かな・漢字・〜 を含むもの
const PAIR = /([A-Za-z][A-Za-z'’ -]*[A-Za-z])\s*[（(]([^（）()]*[぀-ヿ一-鿿〜～][^（）()]*)[)）]/g;

/**
 * 解説の中に出てくる「英語（訳）」の組を拾う（本に語注〔注〕が無い問題の語彙の代わり）
 * 英語は最後の5語まで、訳は30文字までのものだけ。同じ英語は1回だけ
 */
export function vocabFromExplanation(explanation: string | undefined, max = 8): VocabPair[] {
  if (!explanation) return [];
  const out: VocabPair[] = [];
  const seen = new Set<string>();
  for (const m of explanation.matchAll(PAIR)) {
    const en = m[1].trim().split(/\s+/).slice(-5).join(" ");
    const ja = m[2].trim();
    if (en.length < 2 || ja.length > 30 || notVocab({ en, ja })) continue;
    const key = en.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ en, ja });
    if (out.length >= max) break;
  }
  return out;
}

// ---- 右欄の補足・訳の見せ方（v0.11〜。章ファイルは書き換えない） ----

/** 日本語の字（かな・漢字・全角の記号） */
const JA = "\\u3040-\\u30ff\\u4e00-\\u9fff々〆〜～、。・「」『』（）？！％＜＞";
const JA_SPACE = new RegExp(`(?<=[${JA}])[ \\u3000]+(?=[${JA}])`, "g");

/** 本の行の折り返しで入った、日本語の字と字のあいだの空白を落とす（「製 品」→「製品」） */
export function joinJaSpaces(text: string): string {
  return text.replace(JA_SPACE, "");
}

/** 右欄の補足用：1字だけで立つアイコン（「名 〜」）のすぐ後ろの空白は残す */
function joinNoteSpaces(text: string): string {
  return text.replace(new RegExp(`(?<=[${JA}])(?<!(?:^|[\\s）)。、])[${ICONS}${Object.keys(ICON_FIX).join("")}${ICON_UNKNOWN}])[ \\u3000]+(?=[${JA}])`, "g"), "");
}

/** 大文字と小文字の形がほぼ同じで、読み取りで取り違えやすい字 */
const CASE_AMBIGUOUS = "CIKOSUVWXZ";

/**
 * 読み取りで大文字・小文字が混ざった英単語を小文字にする（「SuCceSs」→「success」「procesS」→「process」）
 * 大文字がすべて形の紛らわしい字のときだけ。SDGs・TeX・McDonald のような本物の大文字は変えない
 */
export function fixOcrCase(text: string): string {
  return text.replace(/[A-Za-z]+/g, (w) => {
    if (!/[a-z]/.test(w) || !/[A-Z]/.test(w.slice(1))) return w;
    const uppers = w.replace(/[^A-Z]/g, "");
    return [...uppers].every((c) => CASE_AMBIGUOUS.includes(c)) ? w.toLowerCase() : w;
  });
}

/** 本のアイコン（品詞・類義語・反意語・関連語・例）として、そのまま出す字 */
const ICONS = "例類関動名形副前反接略複"; // v0.14〜 略（略語）・複（複数形）は Supplement 2・3、Column 2 の添え書き
/** 読み取りで別の字になったアイコンのうち、字の形と中身（後ろの語）がそろって確かなもの */
export const ICON_FIX: Record<string, string> = { 題: "類", 各: "名", 型: "形" };
/** 読み取りで別の字になったアイコンのうち、元が分からないもの（中身が品詞・関連語・語句でまちまち）。「▸」で出す */
export const ICON_UNKNOWN = "図園國西回宮同国";
// v0.12〜 品詞が2つある派生語は「名形 fakeword」のようにアイコンを2字並べる（章ファイルの直し 2026-12-01）
const ICON_RE = new RegExp(`(?:^|(?<=[\\s）)。、]))([${ICONS}${Object.keys(ICON_FIX).join("")}${ICON_UNKNOWN}]{1,2})\\s?(?=['A-Za-z])`, "g");

/** アイコンの字（1〜2字）を印にする。確かな読み違いは直し、元が分からない字が混ざれば「▸」 */
function iconOf(chars: string): string {
  if ([...chars].some((c) => ICON_UNKNOWN.includes(c))) return "▸";
  return [...chars].map((c) => ICON_FIX[c] ?? c).join("");
}

export type NoteLine = { icon?: string; text: string }; // icon は "類" など。元が分からないものは "▸"

/**
 * 右欄の補足を、読みやすい行に分ける（v0.11〜）
 * - 行の折り返しで入った日本語の空白と、英単語の途中の「- 」を落とす（「illustra- tion」→「illustration」）
 * - 本のアイコン（類・関・動・名 など）の前で行を分け、アイコンは印にする。読み違えたアイコンは確かなものだけ直し、ほかは「▸」
 * - 「※」の読み違い（「＆」「&」。どれも注の書き出しにある）を直し、「※」の前でも行を分ける
 * - 「|」の読み違いを直す：英語の文の頭は「I」（「|m」は「I'm」）、日本語の前は「「」、1語だけの前（アイコンのかけら）は落とす
 */
export function noteLines(text: string): NoteLine[] {
  const t = fixOcrCase(joinNoteSpaces(text.trim()))
    .replace(/([a-z])- (?=[a-z])/g, "$1")
    .replace(/(^|(?<=[\s。）)]))[＆&]\s?/g, "※")
    .replace(/[|｜]m(?= )/g, "I'm")
    .replace(/[|｜]\s?(?=[a-z][a-z']*\s+[a-z])/g, "I ")
    .replace(/[|｜]\s?(?=[\u3040-\u30ff\u4e00-\u9fff][^「」|｜]*」)/g, "「")
    .replace(/\s?[|｜]\s?/g, " ")
    .replace(/ {2,}/g, " ");
  const marks: { at: number; icon?: string; len: number }[] = [];
  for (const m of t.matchAll(ICON_RE)) {
    marks.push({ at: m.index ?? 0, icon: iconOf(m[1]), len: m[0].length });
  }
  for (const m of t.matchAll(/(?<=\S)\s*※/g)) marks.push({ at: m.index ?? 0, len: m[0].length - 1 });
  marks.sort((a, b) => a.at - b.at);
  const out: NoteLine[] = [];
  let pos = 0;
  let icon: string | undefined;
  for (const mk of marks) {
    const chunk = t.slice(pos, mk.at).trim();
    if (chunk || icon) out.push(icon ? { icon, text: chunk } : { text: chunk });
    icon = mk.icon;
    pos = mk.at + mk.len;
  }
  const last = t.slice(pos).trim();
  if (last || icon) out.push(icon ? { icon, text: last } : { text: last });
  return out.filter((l) => l.text || l.icon);
}

/** 解説から拾った「英語（訳）」のうち、語の意味ではないもの（文法の説明・語尾の説明・文） */
export function notVocab(p: VocabPair): boolean {
  // 文法の説明（th：名詞・his schedule：単数名詞・two-year：ハイフンの付いた単語は通常形容詞 など）
  if (/(名詞|動詞|形容詞|副詞|前置詞|接続詞|分詞|不定詞|受動態|主語|述語|目的語|補語|単数|複数|修飾|節|文型|品詞)/.test(p.ja)) return true;
  // 「◯◯は〜た」の形の文（語の意味ではなく、選択肢を入れたときの訳の説明）。S・O・X などの記号を使った型は残す
  if (/^[^〜]{2,}は.+(た|る|ない)$/.test(p.ja) && !/[SOVXYC]/.test(p.ja)) return true;
  return false;
}
