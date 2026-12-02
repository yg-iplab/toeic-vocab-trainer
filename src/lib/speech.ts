// 発音の確認：端末の読み上げ機能（Web Speech API の合成音声）で英文を読む
// 公式の音声ではない。端末に入っている英語の声を使うので、電波が無くても動く（iPhone は Siri の声）
// 公式音声（audioPlayer）と同時には鳴らさない
import { primeAudio, stopClip } from "./audioPlayer";

export function canSpeak(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined";
}

/**
 * Mac・iPhone に入っている、効果音のような遊びの声（ふつうの読み上げに使わない）。v0.11〜（AUDIT A3）
 * 声の名前は端末の言語設定で変わらない英語名
 */
export const NOVELTY_VOICES = [
  "Albert", "Bad News", "Bahh", "Bells", "Boing", "Bubbles", "Cellos", "Deranged", "Fred", "Good News", "Hysterical",
  "Jester", "Junior", "Kathy", "Organ", "Pipe Organ", "Princess", "Ralph", "Superstar", "Trinoids", "Whisper", "Wobble", "Zarvox",
];
/** 聞き取りやすい米国英語の声（あれば、この順に使う） */
export const PREFERRED_VOICES = ["Samantha", "Ava", "Allison", "Susan", "Nicky", "Alex", "Tom", "Evan", "Zoe", "Joelle", "Aaron"];

type VoiceLike = Pick<SpeechSynthesisVoice, "name" | "lang" | "localService">;

/**
 * 英語の声を選ぶ（v0.11〜）。遊びの声は使わない。米国英語 → 好きな順の名前（高音質版を先に）→ 端末の中の声 → ほかの英語の声
 */
export function pickEnglishVoice<T extends VoiceLike>(voices: T[]): T | undefined {
  const base = (v: VoiceLike) => v.name.replace(/\s*\(.*\)\s*$/, "").replace(/^com\.apple\.\S+\.(\w+)$/, "$1");
  const ok = voices.filter((v) => /^en/i.test(v.lang) && !NOVELTY_VOICES.includes(base(v)));
  const us = ok.filter((v) => /^en[-_]US/i.test(v.lang));
  const quality = (v: VoiceLike) => (/(Premium|Enhanced|プレミアム|拡張)/.test(v.name) ? 0 : 1);
  for (const name of PREFERRED_VOICES) {
    const hit = us.filter((v) => base(v) === name).sort((a, b) => quality(a) - quality(b))[0];
    if (hit) return hit;
  }
  return us.find((v) => v.localService) ?? us[0] ?? ok[0];
}

/** 英語（米国）の声 */
function englishVoice(): SpeechSynthesisVoice | undefined {
  return pickEnglishVoice(window.speechSynthesis.getVoices());
}

/** 読み上げる（前の読み上げは止める）。読めないときは false */
export function speak(text: string, rate = 1, onFail?: (why: string) => void): boolean {
  if (!canSpeak() || !text.trim()) return false;
  stopClip();
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "en-US";
  u.rate = rate;
  const voice = englishVoice();
  if (voice) u.voice = voice;
  u.onerror = (e) => {
    if (e.error !== "canceled" && e.error !== "interrupted") onFail?.(`読み上げできません（${e.error}）`);
  };
  synth.speak(u);
  return true;
}

/** 合成音声も公式音声も止める */
export function stopSpeaking() {
  stopClip();
  if (canSpeak()) window.speechSynthesis.cancel();
}

/** 文法の問題文の空所（-------）に正解を入れた文 */
export function filledSentence(stem: string, answer: string): string {
  return stem.replace(/-{3,}/, answer).replace(/\s+/g, " ").trim();
}

/**
 * iPhone は、画面を押した処理の中で一度も鳴らしていないと、自動の再生・読み上げを止める（v0.13〜）
 * 最初に画面を押したとき（タップ・キー）に、音声の要素と読み上げを1回ずつ無音で動かしておく
 */
export function unlockAudioOnFirstTap() {
  if (typeof document === "undefined") return;
  const events = ["touchend", "click", "keydown"] as const;
  const once = () => {
    events.forEach((t) => document.removeEventListener(t, once, true));
    primeAudio();
    if (canSpeak()) {
      const u = new SpeechSynthesisUtterance("");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
  };
  events.forEach((t) => document.addEventListener(t, once, true));
}
