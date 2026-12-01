// v0.12：章ファイルの直し（2026-12-01）に合わせた見せ方。教材の文は使わず、架空の文だけで確かめる
import { describe, expect, it } from "vitest";
import { noteLines } from "../src/lib/itemText";
import { meaningParts, meaningsOverlap } from "../src/srs/session";

describe("右欄の2字のアイコン", () => {
  it("品詞が2つある派生語の「名形」を1つの印にする", () => {
    expect(noteLines("※架空の注。 名形 fakeword（架空の人、架空の） 副 fakewordly（架空に）")).toEqual([
      { text: "※架空の注。" },
      { icon: "名形", text: "fakeword（架空の人、架空の）" },
      { icon: "副", text: "fakewordly（架空に）" },
    ]);
  });

  it("元が分からない字が混ざった2字は ▸ にする", () => {
    expect(noteLines("図形 fakeword（架空の）")).toEqual([{ icon: "▸", text: "fakeword（架空の）" }]);
  });
});

describe("動詞の〔自〕〔他〕の印", () => {
  it("意味を比べるときは印を外す", () => {
    expect(meaningParts("〔自〕架空に増える；〔他〕〜を架空に増やす")).toEqual(["架空に増える", "を架空に増やす"]);
  });

  it("印だけが同じ訳は、意味が重なる扱いにしない", () => {
    expect(meaningsOverlap("〔他〕〜を架空に試す", "〔他〕〜を架空で作る")).toBe(false);
    expect(meaningsOverlap("〔他〕〜を架空に試す", "架空に試す")).toBe(true);
  });
});
