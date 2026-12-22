import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { contentSecurityPolicy } from "../csp";

/**
 * StrongLog: the logging app. A separate build from StrongInsight on purpose --
 * this one talks to a backend, that one never does.
 *
 * It imports StrongInsight's stylesheet, primitives and CSV readers from
 * `../src` rather than copying them, so the two cannot drift apart. `fs.allow`
 * lets the dev server read one directory up for exactly that.
 */
export default defineConfig(({ mode }) => {
  // The one outside address the built app may talk to: the Supabase project it
  // was built for. Without one (local mode) it may talk to nothing but itself.
  const supabase = loadEnv(mode, process.cwd(), "VITE_").VITE_SUPABASE_URL;
  let connect: string[] = [];
  try {
    if (supabase) connect = [new URL(supabase).origin];
  } catch {
    connect = [];
  }
  return {
    plugins: [react(), tailwindcss(), contentSecurityPolicy({ connect })],
    server: { port: 5174, fs: { allow: [".."] } },
    test: {
      environment: "node",
      include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    },
  };
});
