import { defineConfig, loadEnv, type Connect } from "vite";
import react from "@vitejs/plugin-react";
import { handleApi } from "./server/api";

// Mounts the small /api backend (LLM extraction + mock sync) on both
// `vite` (dev) and `vite preview`, so the prototype runs as one process.
function ashaApi() {
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    if (!req.url?.startsWith("/api/")) return next();
    handleApi(req, res).catch((err) => {
      console.error("[api]", err);
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "internal" }));
    });
  };
  return {
    name: "asha-api",
    configureServer(server: { middlewares: Connect.Server }) {
      server.middlewares.use(middleware);
    },
    configurePreviewServer(server: { middlewares: Connect.Server }) {
      server.middlewares.use(middleware);
    },
  };
}

export default defineConfig(({ mode }) => {
  // Make the server keys from a local .env visible to the server code only
  // (no VITE_ prefix, so they never reach the browser bundle).
  const env = loadEnv(mode, process.cwd(), "");
  for (const k of ["ANTHROPIC_API_KEY", "AZURE_SPEECH_KEY", "AZURE_SPEECH_REGION", "GOOGLE_TTS_API_KEY"]) {
    if (env[k] && !process.env[k]) process.env[k] = env[k];
  }
  return { plugins: [react(), ashaApi()] };
});
