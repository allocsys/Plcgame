// Performance gate (S1-T9, plan.md 12.9; the scenario list in the budget
// file grows per slice -- walk from Slice 1, sleep from Slice 2 per
// 12.16): builds the Vite bundle, serves it
// statically, and drives it in headless Chrome (playwright-core + a system
// Chrome, never a downloaded browser unless CI installed one) at a phone
// viewport with 4x CPU throttling. Each scripted scenario runs after a warm-up
// while requestAnimationFrame deltas and per-step sim times are recorded;
// the allocation check forces GC before and after and bounds retained heap
// growth. Budgets live in ../perf-budget.json. Exit code is nonzero when any
// budget is exceeded, and the measured numbers are always printed.
// Adaptive resolution lowers the pixel ratio when frames are slow, so
// PERF_ADAPT=0 runs with it off to measure the full-resolution draw; the
// budget file's fullRes block overrides budgets for that mode.
//
// Env overrides: PERF_SECONDS (run length, default from the budget file),
// PERF_SCENARIOS (comma list, a subset of the budget scenarios; CI runs one
// per job), PERF_SKIP_BUILD=1 (reuse an existing dist/), CHROME_PATH (Chrome
// binary).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../", import.meta.url));
const baseBudget = JSON.parse(readFileSync(join(root, "perf-budget.json"), "utf8"));
const fullRes = process.env.PERF_ADAPT === "0";
const budget = fullRes ? { ...baseBudget, ...baseBudget.fullRes } : baseBudget;
const seconds = Number(process.env.PERF_SECONDS ?? budget.seconds);
if (!Number.isFinite(seconds) || seconds <= 0) {
  console.error(`PERF_SECONDS must be a positive number, got ${process.env.PERF_SECONDS}`);
  process.exit(2);
}

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

function serveStatic(dir) {
  const server = createServer((req, res) => {
    const urlPath = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname);
    const rel = normalize(urlPath === "/" ? "index.html" : urlPath.slice(1));
    if (rel.startsWith("..")) {
      res.writeHead(403).end();
      return;
    }
    const file = join(dir, rel);
    if (!existsSync(file)) {
      res.writeHead(404).end("not found");
      return;
    }
    res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
    res.end(readFileSync(file));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve({ server, port: server.address().port }));
  });
}

function chromePath() {
  const candidates = [
    process.env.CHROME_PATH,
    join(process.env.HOME ?? "", ".cache/ms-playwright/chromium-1255/chrome-linux64/chrome"),
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ].filter(Boolean);
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  // Last resort: wherever playwright-core expects its own Chromium (CI may
  // have installed it); launch() reports a clear error if it is absent.
  return chromium.executablePath();
}

const percentile = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;
const fmt = (ms) => `${ms.toFixed(2)} ms`;

async function heapUsedBytes(cdp) {
  await cdp.send("HeapProfiler.collectGarbage");
  const { metrics } = await cdp.send("Performance.getMetrics");
  const metric = metrics.find((m) => m.name === "JSHeapUsedSize");
  if (!metric) throw new Error("JSHeapUsedSize metric missing from Performance.getMetrics");
  return metric.value;
}

async function main() {
  if (process.env.PERF_SKIP_BUILD !== "1") {
    execFileSync(join(root, "node_modules/.bin/vite"), ["build"], { cwd: root, stdio: "inherit" });
  }
  const dist = join(root, "dist");
  if (!existsSync(join(dist, "index.html"))) {
    console.error("dist/index.html missing; run npm run build first");
    process.exit(2);
  }
  const { server, port } = await serveStatic(dist);
  const budgetScenarios = budget.scenarios ?? [budget.scenario];
  const requested = (process.env.PERF_SCENARIOS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const unknown = requested.filter((s) => !budgetScenarios.includes(s));
  if (unknown.length) {
    console.error(`PERF_SCENARIOS has unknown scenario(s): ${unknown.join(",")}; budget has ${budgetScenarios.join(",")}`);
    process.exit(2);
  }
  const scenarios = requested.length ? requested : budgetScenarios;
  const executablePath = chromePath();
  console.log(`perf: scenarios=${scenarios.join(",")}`);
  console.log(
    `perf: chrome=${executablePath} viewport=${budget.viewport.width}x${budget.viewport.height}` +
      `@${budget.viewport.deviceScaleFactor} cpuThrottle=${budget.cpuThrottleRate}x ` +
      `warmup=${budget.warmupSeconds}s run=${seconds}s`,
  );
  const browser = await chromium.launch({
    executablePath,
    // Background Chrome services (component update, variations, sync) can
    // stall the renderer for >100 ms once a minute on CI runners while the
    // game itself never blocks (sim max 3.3 ms, draw max 5.4 ms throttled
    // in the run that still showed a 183 ms rAF gap). Disable them so the
    // gate measures the game, not Chrome housekeeping.
    args: [
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--disable-background-networking",
      "--disable-component-update",
      "--disable-default-apps",
      "--disable-extensions",
      "--disable-sync",
      "--no-first-run",
      "--disable-features=Translate,OptimizationHints,MediaRouter,InterestFeedContentSuggestions",
    ],
  });
  const allFailures = [];
  try {
    for (const scenario of scenarios) {
      const failures = await runScenario(browser, port, scenario);
      allFailures.push(...failures.map((f) => `${scenario}: ${f}`));
    }
  } finally {
    await browser.close();
    server.close();
  }
  if (allFailures.length) {
    console.error(`perf gate FAILED:\n- ${allFailures.join("\n- ")}`);
    process.exitCode = 1;
  } else {
    console.log("perf gate PASSED");
  }
}

// One scenario in a fresh page: warm-up, reset the recorders, run,
// then judge frames, sim steps, retained heap and steps advanced.
async function runScenario(browser, port, scenario) {
  const url = `http://127.0.0.1:${port}/?scenario=${scenario}&seed=${budget.seed}` +
    (fullRes ? "&adapt=0" : "");
  console.log(`perf: scenario=${scenario} ${url}`);
  {
    const page = await browser.newPage({
      viewport: { width: budget.viewport.width, height: budget.viewport.height },
      deviceScaleFactor: budget.viewport.deviceScaleFactor,
      isMobile: true,
      hasTouch: true,
    });
    page.on("pageerror", (error) => console.error(`pageerror: ${error.message}`));
    // Independent rAF delta recorder, installed before the game loads.
    await page.addInitScript(() => {
      const frames = [];
      // Pixel ratio seen at each recorded frame, so frames around an
      // adaptive-resolution step can be told apart afterwards.
      const ratios = [];
      let last = null;
      const tick = (now) => {
        if (last !== null) {
          frames.push(now - last);
          ratios.push(window.__plcgame?.perf?.pixelRatio?.().now ?? null);
        }
        last = now;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      window.__perfFrames = frames;
      window.__perfRatios = ratios;
      // Clear samples and the last timestamp together: clearing only the
      // array leaves the first recorded delta spanning the reset itself
      // (GC + CDP round trip), which showed up as a 116-200 ms "frame" at
      // index 0 in every CI run while sim/draw max stayed under 6 ms.
      window.__perfReset = () => {
        frames.length = 0;
        ratios.length = 0;
        last = null;
      };
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: budget.cpuThrottleRate });
    await cdp.send("Performance.enable");
    await cdp.send("HeapProfiler.enable");

    await page.goto(url, { waitUntil: "load" });
    await page.waitForFunction(() => window.__plcgame && window.__plcgame.step > 0, null, {
      timeout: 30000,
    });

    await page.waitForTimeout(budget.warmupSeconds * 1000);
    // Full-party scenario also runs with the party sheet open, so
    // sheet rebuilds are inside the frame budget (S4-T5).
    if (scenario === "party") {
      await page.evaluate(() => window.__plcgame.openSheet("party"));
    }
    const heapBefore = await heapUsedBytes(cdp);
    const stepBefore = await page.evaluate(() => {
      window.__perfReset();
      window.__plcgame.perf.reset();
      return window.__plcgame.step;
    });

    await page.waitForTimeout(seconds * 1000);

    const heapAfter = await heapUsedBytes(cdp);
    const sample = await page.evaluate(() => ({
      frames: window.__perfFrames.slice(),
      ratios: window.__perfRatios.slice(),
      simSteps: window.__plcgame.perf.simStepMs(),
      draws: window.__plcgame.perf.drawMs(),
      ratio: window.__plcgame.perf.pixelRatio(),
      step: window.__plcgame.step,
      hero: window.__plcgame.hero(),
    }));

    const frames = sample.frames.slice().sort((a, b) => a - b);
    // An adaptive-resolution step (down on sustained slow frames, up after a
    // clean stretch) resizes the canvas and rebuilds the render layers: one
    // 200-400 ms frame at 4x CPU throttle, by design and once per step. CI
    // flaked on exactly that frame (p95 16.8 ms, frame max 400 ms, draw max
    // 386 ms, ratio back at 1.25), so frames around a ratio change are judged
    // against resizeFrameMaxMs instead of frameMaxMs; every other frame keeps
    // the strict budget.
    const resizeAt = new Set();
    const resizeNotes = [];
    for (let i = 1; i < sample.ratios.length; i++) {
      if (sample.ratios[i] === sample.ratios[i - 1]) continue;
      resizeNotes.push(`frame ${i}: ratio ${sample.ratios[i - 1]} -> ${sample.ratios[i]}`);
      for (let j = i - 1; j <= i + 2; j++) resizeAt.add(j);
    }
    const steadyFrames = sample.frames.filter((_, i) => !resizeAt.has(i)).sort((a, b) => a - b);
    const resizeFrames = sample.frames.filter((_, i) => resizeAt.has(i)).sort((a, b) => a - b);
    const steadyMax = steadyFrames.length ? steadyFrames[steadyFrames.length - 1] : 0;
    const resizeMax = resizeFrames.length ? resizeFrames[resizeFrames.length - 1] : 0;
    const simSteps = sample.simSteps.slice().sort((a, b) => a - b);
    const retained = heapAfter - heapBefore;
    const result = {
      frames: frames.length,
      frameP50: percentile(frames, 50),
      frameP95: percentile(frames, 95),
      frameP99: percentile(frames, 99),
      frameMax: frames.length ? frames[frames.length - 1] : 0,
      simSteps: simSteps.length,
      simP50: percentile(simSteps, 50),
      simP95: percentile(simSteps, 95),
      simMax: simSteps.length ? simSteps[simSteps.length - 1] : 0,
      heapBefore,
      heapAfter,
      retained,
      gameSteps: sample.step - stepBefore,
    };
    console.log(
      `frames: n=${result.frames} p50=${fmt(result.frameP50)} p95=${fmt(result.frameP95)} ` +
        `(budget ${fmt(budget.frameP95Ms)}) p99=${fmt(result.frameP99)} ` +
        `(budget ${fmt(budget.frameP99Ms)}) max=${fmt(result.frameMax)} ` +
        `(budget ${fmt(budget.frameMaxMs)})`,
    );
    console.log(
      `sim steps: n=${result.simSteps} p50=${fmt(result.simP50)} p95=${fmt(result.simP95)} ` +
        `(budget ${fmt(budget.simStepP95Ms)}) max=${fmt(result.simMax)}`,
    );
    console.log(
      `heap: before=${(heapBefore / 1048576).toFixed(2)} MB after=${(heapAfter / 1048576).toFixed(2)} MB ` +
        `retained=${(retained / 1048576).toFixed(2)} MB ` +
        `(budget ${(budget.retainedHeapMaxBytes / 1048576).toFixed(2)} MB)`,
    );
    const draws = sample.draws.slice().sort((a, b) => a - b);
    console.log(
      `draw (JS side, info only): n=${draws.length} p50=${fmt(percentile(draws, 50))} ` +
        `p95=${fmt(percentile(draws, 95))} max=${fmt(draws.length ? draws[draws.length - 1] : 0)}`,
    );
    console.log(`game steps advanced: ${result.gameSteps} in ${seconds}s, hero=${JSON.stringify(sample.hero)}`);
    console.log(
      `resize frames: ${resizeNotes.length ? resizeNotes.join("; ") : "none"} ` +
        `(resize max=${fmt(resizeMax)}, steady max=${fmt(steadyMax)})`,
    );
    // Lowest ratio since boot (warm-up included).
    console.log(
      `pixel ratio: now=${sample.ratio.now} min=${sample.ratio.min} ` +
        `(base ${budget.viewport.deviceScaleFactor}${fullRes ? ", adaptation off" : ""})`,
    );

    // Frame budgets get a small tolerance for rAF timestamp quantization:
    // at a perfect 60 fps the vsync interval is 16.666... ms and recorded
    // deltas land on 16.7 or 16.8 by rounding alone (CI run: 3601 frames
    // in 60 s, p95 16.80). A missed frame is 33.3 ms, far outside this.
    const frameTol = budget.frameToleranceMs ?? 0;
    const failures = [];
    if (!frames.length) failures.push("no frames recorded");
    if (!simSteps.length) failures.push("no sim steps recorded");
    if (result.gameSteps <= 0) failures.push("sim did not advance");
    // Sleeping runs at SLEEP_TIME_SCALE (8x = 160 steps/s); require at
    // least half that on average so a broken speed-up fails the gate.
    if (scenario === "sleep" && result.gameSteps < seconds * 20 * 4)
      failures.push(`sleep speed-up missing: ${result.gameSteps} steps in ${seconds}s`);
    if (result.frameP95 > budget.frameP95Ms + frameTol)
      failures.push(`frame p95 ${fmt(result.frameP95)} > ${fmt(budget.frameP95Ms)}`);
    if (result.frameP99 > budget.frameP99Ms + frameTol)
      failures.push(`frame p99 ${fmt(result.frameP99)} > ${fmt(budget.frameP99Ms)}`);
    const resizeBudget = budget.resizeFrameMaxMs ?? budget.frameMaxMs;
    // One isolated hitch (a GC pause or a CPU-steal blip on a shared runner:
    // CI flaked on single 116-150 ms frames in every scenario while p95, p99
    // and sim time were fine) is tolerated up to frameHitchMaxMs. A recurring
    // stall (more than frameHitchesAllowed frames over frameMaxMs) or one big
    // stall still fails.
    const hitchMax = budget.frameHitchMaxMs ?? budget.frameMaxMs;
    const hitchesAllowed = budget.frameHitchesAllowed ?? 0;
    const hitches = steadyFrames.filter((f) => f > budget.frameMaxMs + frameTol).length;
    if (hitches > hitchesAllowed)
      failures.push(`${hitches} frames over ${fmt(budget.frameMaxMs)} (allowed ${hitchesAllowed}, max ${fmt(steadyMax)}; outside resize frames)`);
    else if (steadyMax > hitchMax + frameTol)
      failures.push(`frame max ${fmt(steadyMax)} > ${fmt(hitchMax)} (outside resize frames)`);
    if (resizeMax > resizeBudget + frameTol)
      failures.push(`resize frame max ${fmt(resizeMax)} > ${fmt(resizeBudget)}`);
    if (result.simP95 > budget.simStepP95Ms)
      failures.push(`sim step p95 ${fmt(result.simP95)} > ${fmt(budget.simStepP95Ms)}`);
    if (retained > budget.retainedHeapMaxBytes)
      failures.push(
        `retained heap ${(retained / 1048576).toFixed(2)} MB > ${(budget.retainedHeapMaxBytes / 1048576).toFixed(2)} MB`,
      );
    if (fullRes && sample.ratio.min < budget.viewport.deviceScaleFactor)
      failures.push(`adaptation off but pixel ratio dropped to ${sample.ratio.min}`);
    // In CI, also emit the numbers as a workflow annotation so they are
    // readable through the API without downloading job logs.
    if (process.env.GITHUB_ACTIONS) {
      const maxAt = sample.frames.indexOf(result.frameMax);
      const summary =
        `${scenario}: frames n=${result.frames} p50=${fmt(result.frameP50)} p95=${fmt(result.frameP95)} ` +
        `maxAtFrame=${maxAt} ` +
        `p99=${fmt(result.frameP99)} max=${fmt(result.frameMax)}; ` +
        `sim p95=${fmt(result.simP95)} max=${fmt(result.simMax)}; retained=${(retained / 1048576).toFixed(2)} MB; ` +
        `ratio min=${sample.ratio.min} now=${sample.ratio.now}; ` +
        `draw p95=${fmt(percentile(draws, 95))} max=${fmt(draws.length ? draws[draws.length - 1] : 0)}`;
      console.log(
        failures.length && !budget.reportOnly
          ? `::error title=Perf gate failed::${summary}; ${failures.join("; ")}`
          : `::notice title=Perf gate ${failures.length ? "over budget (report only)" : "passed"}::` +
            `${summary}${failures.length ? `; ${failures.join("; ")}` : ""}`,
      );
    }
    await page.close();
    if (budget.reportOnly) {
      if (failures.length) console.log(`report only: ${failures.join("; ")}`);
      return [];
    }
    return failures;
  }
}

main().catch((error) => {
  console.error(`perf gate error: ${error.stack ?? error}`);
  process.exit(2);
});
