import { Html, Head, Main, NextScript } from "next/document";
import { PALETTE_INIT_SCRIPT } from "../lib/palette";

// Иконки сайта: вкладка браузера (favicon), Dock/экран «Домой» в Safari
// (apple-touch-icon — с тёмным фоном, скругление рисует система) и
// установка как приложения в Chrome (manifest). Пути от корня: со
// trailingSlash относительные ломались бы на /filler/ и т.п.
export default function Document() {
  return (
    <Html>
      <Head>
        <link rel="icon" href="/favicon.ico" sizes="48x48" />
        <link rel="icon" href="/favicon-32.png" type="image/png" sizes="32x32" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="apple-mobile-web-app-title" content="Smart Reporting" />
        <meta name="theme-color" content="#09090b" />
        {/* Выбранная цветовая гамма — до первой отрисовки (lib/palette.ts). */}
        <script dangerouslySetInnerHTML={{ __html: PALETTE_INIT_SCRIPT }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
