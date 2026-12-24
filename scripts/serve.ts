// Serves dist/ the way the host does. With --dev it builds again on every page load; restart it
// after changing src/engine, because the example is only worked out once.
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { parseArgs } from "node:util";

const { values } = parseArgs({ options: { port: { type: "string", short: "p", default: "3000" }, dev: { type: "boolean" } } });
const dist = path.join(import.meta.dirname, "..", "dist");
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".woff2": "font/woff2" };
const build = values.dev ? (await import("./build.ts")).build : null;

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost");
  const file = path.join(dist, pathname === "/" ? "index.html" : pathname);
  try {
    if (pathname === "/") await build?.();
    response.setHeader("Content-Type", TYPES[path.extname(file)] ?? "text/plain; charset=utf-8");
    response.end(await readFile(file));
  } catch (error) {
    if (pathname === "/") console.error(error);
    response.setHeader("Content-Type", TYPES[".html"]);
    response.writeHead(404).end(await readFile(path.join(dist, "404.html")).catch(() => "Run npm run build first."));
  }
}).listen(Number(values.port), "127.0.0.1", () => console.log(`http://localhost:${values.port}`));
