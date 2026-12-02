import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { unlockAudioOnFirstTap } from "./lib/speech";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

// iPhone：問題を出したときに単語を自動で読み上げられるよう、最初のタップで音声を使える状態にする（v0.13〜）
unlockAudioOnFirstTap();

// 本番（公開版）だけオフライン用の Service Worker を登録する
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {
      // 登録に失敗してもアプリは使える
    });
  });
}
