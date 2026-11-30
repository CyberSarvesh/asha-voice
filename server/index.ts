import { createServer, type ServerResponse } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join, resolve, sep } from "node:path";
import { handleApi } from "./api.ts";

/**
 * Production server: the built app (dist/) plus the same /api the dev server mounts.
 * Runs directly with Node 22.18+ (TypeScript types are stripped natively): `node server/index.ts`.
 */

const PORT = Number(process.env.PORT ?? 8080);
const ROOT = resolve(process.env.STATIC_DIR ?? "dist");

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

async function sendFile(res: ServerResponse, file: string, immutable: boolean) {
  const body = await readFile(file);
  res.writeHead(200, {
    "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
    // Vite fingerprints everything under /assets; index.html must always be fresh.
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

async function isFile(p: string) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) return await handleApi(req, res);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405).end();
      return;
    }
    const file = resolve(join(ROOT, decodeURIComponent(url.pathname)));
    // Stay inside dist/ — no ../ escapes.
    if (file !== ROOT && !file.startsWith(ROOT + sep)) {
      res.writeHead(403).end();
      return;
    }
    if (await isFile(file)) return await sendFile(res, file, url.pathname.startsWith("/assets/"));
    // Single-page app: unknown paths get the app shell.
    return await sendFile(res, join(ROOT, "index.html"), false);
  } catch (err) {
    console.error("[server]", err);
    if (!res.headersSent) res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "internal" }));
  }
});

server.listen(PORT, () => {
  const llm = Boolean(process.env.ANTHROPIC_API_KEY);
  console.log(`Asha Awaaz on http://localhost:${PORT}  (Claude extraction: ${llm ? "on" : "off — offline parser only"})`);
});

// Let `docker stop` finish quickly and cleanly.
for (const sig of ["SIGTERM", "SIGINT"] as const) process.on(sig, () => server.close(() => process.exit(0)));
