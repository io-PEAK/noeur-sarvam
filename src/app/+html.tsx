import { ScrollViewStyleReset } from "expo-router/html";
import type { PropsWithChildren } from "react";

/**
 * Document wrapper for every statically rendered page. Runs in Node during the export, so no
 * browser APIs and no global CSS.
 *
 * `web.favicon` names a single file, so the light and dark icons are split by
 * `prefers-color-scheme` and served from `public/`.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        {/* Shrink the layout viewport for the keyboard so fixed-bottom UI stays visible. */}
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no, interactive-widget=resizes-content"
        />
        {/* No <title> here: expo-router's Head already emits one via helmet, and an earlier
            tag would win and stay empty. The title lives in the root layout instead. */}
        {/* Native parity for a full-screen ScrollView app; also stops the page itself scrolling. */}
        <ScrollViewStyleReset />
        <link rel="icon" type="image/png" href="/favicon-light.png" media="(prefers-color-scheme: light)" />
        <link rel="icon" type="image/png" href="/favicon-dark.png" media="(prefers-color-scheme: dark)" />
        {/* iOS ignores the scheme-scoped icons and wants one opaque 180px plate. */}
        <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
        {/* Web font smoothing matches the heavier text rendering on native. */}
        <style
          dangerouslySetInnerHTML={{
            __html:
              "html,body{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility;font-optical-sizing:auto}",
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
