import { defineConfig, loadEnv } from "vite";
import { resolve } from "path";
import { posthogSourceMapPlugins } from "./vite.posthog";

// https://vitejs.dev/config
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");

  return {
    plugins: posthogSourceMapPlugins(),
    define: {
      __AMICAL_DEV_PACKAGE: JSON.stringify(
        process.env.AMICAL_DEV_PACKAGE === "1",
      ),
      __BUNDLED_POSTHOG_API_KEY: JSON.stringify(env.POSTHOG_API_KEY || ""),
      __BUNDLED_POSTHOG_HOST: JSON.stringify(env.POSTHOG_HOST || ""),
      __BUNDLED_TELEMETRY_ENABLED: JSON.stringify(
        env.TELEMETRY_ENABLED !== "false",
      ),
      __BUNDLED_AUTH_CLIENT_ID: JSON.stringify(env.AUTH_CLIENT_ID || ""),
      __BUNDLED_AUTH_AUTHORIZATION_ENDPOINT: JSON.stringify(
        env.AUTHORIZATION_ENDPOINT || "",
      ),
      __BUNDLED_AUTH_TOKEN_ENDPOINT: JSON.stringify(
        env.AUTH_TOKEN_ENDPOINT || "",
      ),
      __BUNDLED_API_ENDPOINT: JSON.stringify(env.API_ENDPOINT || ""),
      __BUNDLED_CORE_API_URL: JSON.stringify(env.CORE_API_URL || ""),
      __BUNDLED_FEEDBACK_SURVEY_ID: JSON.stringify(
        env.FEEDBACK_SURVEY_ID || "",
      ),
      __BUNDLED_GLEAP_API_KEY: JSON.stringify(env.GLEAP_API_KEY || ""),
      __BUNDLED_AUTH_REDIRECT_URI: JSON.stringify(env.AUTH_REDIRECT_URI || ""),
      __BUNDLED_SEQUENZY_PUBLIC_KEY: JSON.stringify(
        env.SEQUENZY_PUBLIC_KEY || "",
      ),
      __BUNDLED_SEQUENZY_COMPANY_ID: JSON.stringify(
        env.SEQUENZY_COMPANY_ID || "",
      ),
    },
    build: {
      rollupOptions: {
        input: {
          main: resolve(__dirname, "src/main/main.ts"),
          "whisper-worker-fork": resolve(
            __dirname,
            "src/pipeline/providers/transcription/whisper-worker-fork.ts",
          ),
          "llama-worker-fork": resolve(
            __dirname,
            "src/pipeline/providers/formatting/llama-worker-fork.ts",
          ),
        },
        output: {
          entryFileNames: "[name].js",
        },
        external: [
          "@amical/whisper-wrapper",
          "@amical/llama-wrapper",
          "better-sqlite3",
          "onnxruntime-node",
          /^node:/,
          /^electron$/,
        ],
      },
    },
    resolve: {
      alias: {
        "@": resolve(__dirname, "src"),
      },
    },
    optimizeDeps: {
      exclude: [
        "better-sqlite3",
        "@amical/whisper-wrapper",
        "@amical/llama-wrapper",
        "drizzle-orm",
      ],
    },
  };
});
