import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // The stylesheets, fonts and pictures of the live diary are used from the repository root.
  server: { fs: { allow: [".."] } },
  // Fonts and pictures stay files: the content security policy and the cache expect them.
  // The stylesheets are served as written, so both versions follow the very same rules.
  build: { assetsInlineLimit: 0, cssMinify: false },
  // The React plugin must run after the TanStack Start plugin.
  plugins: [tanstackStart(), viteReact()],
});
