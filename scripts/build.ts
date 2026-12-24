// Builds the page into dist/ with nothing but Node: types are blanked out of src, the example
// is worked out once, and the page is printed with its answer in it. No package takes part.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { stripTypeScriptTypes } from "node:module";
import path from "node:path";

import "./print.ts";
import { example } from "../src/engine/example.ts";
import { type Benchmark, type Calibration, method } from "../src/page/method.ts";
import { type Built, queueglass } from "../src/page/page.ts";

const root = path.join(import.meta.dirname, "..");
const read = (...file: string[]) => readFile(path.join(root, ...file), "utf8");
const data = (file: string) => read("data", file);

/** A module and everything it imports, as JavaScript by path. */
async function modules(entry: string, found = new Map<string, string>()) {
  if (found.has(entry)) return found;
  found.set(entry, "");
  const code = stripTypeScriptTypes(await read("src", entry)).replace(/^import \{[\s,]*\} from .*\n/gm, "");
  for (const [, file] of code.matchAll(/^(?:import|export) .*from "(.+)";$/gm)) await modules(path.posix.join(path.posix.dirname(entry), file), found);
  return found.set(entry, code.replace(/(["']\.{1,2}\/[^"'\n]+)\.ts(["'])/g, "$1.js$2"));
}

export async function build() {
  const page = await modules("page/main.ts");
  const all = await modules("engine/worker.ts", new Map(page));
  const style = await read("src", "style.css");
  const assets = `/assets/${createHash("sha256").update(JSON.stringify([...all, style])).digest("hex").slice(0, 12)}`;

  const { about, understood, built } = await example(data);
  const printed: Built = { example: understood, about, answers: built };
  const [calibration, benchmark] = (await Promise.all([data("calibration.json"), data("benchmark-311.json")])).map((text) => JSON.parse(text)) as [Calibration, Benchmark];
  const { nodes, show } = queueglass(printed, method(calibration, benchmark));
  show();
  const parts: Record<string, string> = {
    assets,
    modules: [...page.keys()].map((file) => `<link rel="modulepreload" href="${assets}/${file.replace(/ts$/, "js")}">`).join("\n"),
    page: nodes.join(""),
    built: JSON.stringify(printed).replaceAll("<", "\\u003c"),
  };
  const fill = (html: string) => html.replace(/%(assets|modules|page|built)%/g, (_, name) => parts[name]);

  const dist = path.join(root, "dist");
  await rm(dist, { recursive: true, force: true });
  await cp(path.join(root, "public"), dist, { recursive: true });
  await cp(path.join(root, "src", "fonts"), path.join(dist, assets, "fonts"), { recursive: true });
  const files = [...[...all].map(([file, code]) => [`${assets}/${file.replace(/ts$/, "js")}`, code]), [`${assets}/style.css`, style], ["index.html", fill(await read("src", "index.html"))], ["404.html", fill(await read("src", "404.html"))]];
  for (const [file, text] of files) {
    await mkdir(path.dirname(path.join(dist, file)), { recursive: true });
    await writeFile(path.join(dist, file), text);
  }
  return files.length;
}

if (import.meta.main) console.log(`Built ${await build()} files into dist/.`);
