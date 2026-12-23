// Drive the built page the way a visitor would, in Chromium and WebKit, at desktop and phone
// size. Start the server first: npm run start -- -p 4173
//
//   QUEUEGLASS_ENGINES=chromium npm run test:browser     one engine, which is what CI runs
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";

import { chromium, webkit } from "playwright";

const engines = { chromium, webkit };
const base = process.env.QUEUEGLASS_BASE_URL ?? "http://127.0.0.1:4173";
const wanted = (process.env.QUEUEGLASS_ENGINES ?? "chromium").split(",");
const output = path.join(import.meta.dirname, "..", "output");
await mkdir(output, { recursive: true });

const sizes = {
  desktop: { viewport: { width: 1440, height: 900 } },
  phone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};
const V2_LINK = "#s=Review%3A3&s=Merge%3A2&wip=2&unit=day&start=2026-03-02&a=4,1,0,1";

/** Sixty working days of tickets through one step that runs on Thursdays. */
function thursdayExport() {
  const rows = ["Issue key,Summary,Created,Resolved"];
  const first = Date.UTC(2026, 0, 5);
  const iso = (day) => new Date(first + day * 86_400_000).toISOString().slice(0, 10);
  for (let day = 0; day < 140; day += 1) {
    if (day % 7 > 4) continue;
    const thursday = day + ((3 - (day % 7) + 7) % 7 || 7);
    for (let item = 0; item < 2; item += 1) rows.push(`AB-${day}-${item},Ticket,${iso(day)},${iso(thursday)}`);
  }
  return rows.join("\n");
}

async function drive(engine, size) {
  const label = `${engine} ${size}`;
  const launchPath = process.env[`QUEUEGLASS_${engine.toUpperCase()}`];
  const browser = await engines[engine].launch(launchPath ? { executablePath: launchPath } : {});
  const context = await browser.newContext(sizes[size]);
  const page = await context.newPage();
  const errors = [];
  const outside = [];
  page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin !== new URL(base).origin && !["data:", "blob:"].includes(url.protocol)) outside.push(request.url());
  });
  const title = () => page.locator("#verdict").innerText();
  const detail = () => page.locator(".verdict .then").innerText();

  try {
    // The answer is in the HTML, before any script has run.
    const html = await (await context.request.get(base)).text();
    await page.goto(base, { waitUntil: "load" });
    const opening = await title();
    assert.ok(html.replaceAll("&#x27;", "'").includes(opening), "the verdict is in the served page");
    await page.waitForFunction(() => window.queueglass?.beads() > 20);
    assert.equal(await page.locator(".stage").getAttribute("data-state"), "live");
    await page.screenshot({ path: path.join(output, `${engine}-${size}.png`) });
    const width = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
    assert.ok(width[0] <= width[1], `nothing scrolls sideways: ${width}`);

    await page.screenshot({ path: path.join(output, `${engine}-${size}-full.png`), fullPage: true });
    console.log(`  ${label}: ${(await page.evaluate(() => window.queueglass.work())).toFixed(1)} ms of script a frame`);

    // Drag a tap wider. The line changes, the sentence answers, the address keeps it.
    const grip = page.locator(".grip").first();
    const before = Number(await grip.getAttribute("aria-valuenow"));
    const box = await grip.boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) await page.mouse.move(size === "phone" ? x + step * 3 : x, size === "phone" ? y : y + step * 6);
    await page.mouse.up();
    assert.ok(Number(await grip.getAttribute("aria-valuenow")) > before, "dragging the grip opened the neck");
    const moved = await grip.boundingBox();
    assert.ok(size === "phone" ? Math.abs(moved.y - box.y) < 1 : Math.abs(moved.x - box.x) < 1, "the glass stays put while the sentence changes");
    await page.getByText("With your change").waitFor();
    await page.screenshot({ path: path.join(output, `${engine}-${size}-changed.png`) });
    await page.waitForFunction(() => location.hash.includes("a="));
    await page.waitForFunction(() => /sooner|no real difference/.test(document.querySelector(".verdict").innerText));
    assert.doesNotMatch(await detail(), /later/, "more capacity never makes slow items later");
    const link = page.url();
    await grip.focus();
    await page.keyboard.press("ArrowDown");
    await page.getByRole("button", { name: "Put it back" }).click();
    await page.waitForFunction(() => !location.hash);
    assert.equal(await title(), opening);

    // The same line opens from its link, doubts included.
    const shared = await context.newPage();
    await shared.goto(link, { waitUntil: "load" });
    await shared.waitForFunction((was) => Number(document.querySelector(".grip").getAttribute("aria-valuenow")) > was, before);
    assert.equal(await shared.locator("#dates").count(), 1);
    await shared.close();

    // Turning a working day off and on again from the week under a vessel.
    const monday = page.locator(".labels .week button").first();
    const pressed = await monday.getAttribute("aria-pressed");
    await monday.click();
    assert.notEqual(await monday.getAttribute("aria-pressed"), pressed);
    await page.getByRole("button", { name: "Put it back" }).click();

    // Try the first change in the list.
    await page.locator(".levers .turn").first().click();
    await page.getByText("With your change").waitFor();
    await page.getByRole("button", { name: "Put it back" }).click();

    // Dates in, a line out: the export only closes tickets on Thursdays.
    await page.locator("#arrivals").fill(thursdayExport());
    await page.getByRole("button", { name: "Work it out" }).click();
    await page.waitForFunction(() => /Thursday/.test(document.querySelector(".verdict")?.innerText ?? ""), null, { timeout: 120_000 });
    const days = page.locator(".labels .week button");
    assert.deepEqual(await days.evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-pressed"))), ["false", "false", "false", "true", "false", "false", "false"]);
    console.log(`  ${label}: "${await title()}" ${await detail()}`);

    await page.screenshot({ path: path.join(output, `${engine}-${size}-dates.png`) });

    // A link made by version 2 still opens the line it described.
    await page.goto(`${base}/${V2_LINK}`, { waitUntil: "load" });
    await page.reload({ waitUntil: "load" });
    await page.getByRole("heading", { name: "Merge" }).first().waitFor();
    assert.equal(await page.locator(".labels li").count(), 2);

    // Asked for less motion, nothing plays by itself. The bare glass from this still opening is
    // also the poster in public/, which shows until the real thing has drawn.
    const quiet = await browser.newContext({ ...sizes[size], reducedMotion: "reduce" });
    const rest = await quiet.newPage();
    await rest.goto(base, { waitUntil: "load" });
    await rest.waitForFunction(() => window.queueglass?.beads() > 20);
    const time = await rest.evaluate(() => window.queueglass.time());
    await rest.waitForTimeout(1500);
    assert.equal(await rest.evaluate(() => window.queueglass.time()), time, "the clock stands still");
    await rest.addStyleTag({ content: ".grip, .labels, .marks, .poster { visibility: hidden !important }" });
    await rest.locator(".stage canvas").screenshot({ path: path.join(output, `poster-${size}-${engine}.png`) });

    assert.deepEqual(errors, [], label);
    assert.deepEqual(outside, [], `${label} talked to somebody else`);
    console.log(`ok ${label}`);
  } finally {
    await browser.close();
  }
}

let failed = 0;
for (const engine of wanted) {
  for (const size of Object.keys(sizes)) {
    await drive(engine, size).catch((error) => {
      failed += 1;
      console.error(`FAILED ${engine} ${size}: ${error.message}\n${error.stack?.split("\n").find((line) => line.includes("browser-smoke"))}`);
    });
  }
}
process.exitCode = failed ? 1 : 0;
