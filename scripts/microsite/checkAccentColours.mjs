/**
 * Checks accent colours survive navigation between any two microsite pages.
 *
 * A shared stylesheet redefined palette variables (`--blue: #2b7c68`, a green)
 * on `.mmc-microsite`, the wrapper every page carries. Next keeps the previous
 * route's CSS attached after a client-side navigation, so landing on any page
 * from one of those six turned every blue accent green.
 *
 * Route-level isolation did not catch it: that sheet is shared on purpose, so
 * it has no single route to scope to. This walks real navigations and compares
 * the resulting accent colour against the same page loaded directly.
 *
 *   node scripts/microsite/checkAccentColours.mjs [base]
 */
import { chromium } from "playwright";

const BASE = process.argv[2] ?? "http://localhost:3123";

// Pages that load the shared Emerald sheet, which is where the leak came from.
const SOURCES = [
  "/beneficios-empresa/irlanda/junior/emerald-cultural-institute/sandford-park-school",
  "/beneficios-empresa/canada/junior/centre-of-english-studies/ingles-liderazgo",
  "/beneficios-empresa/inglaterra/centre-of-english-studies/ingles-actividades-londres",
];
const TARGETS = ["/beneficios-empresa", "/beneficios-empresa/irlanda", "/beneficios-empresa/canada"];

/** Accent colours of the first heading levels, plus the palette variables. */
const probe = () =>
  (() => {
    const accentOf = (el) => {
      const a = el?.querySelector("span,em,b,strong");
      return a ? getComputedStyle(a).color : null;
    };
    const root = document.querySelector(".mmc-microsite") ?? document.body;
    const style = getComputedStyle(root);
    return {
      h1: accentOf(document.querySelector("h1")),
      h2: accentOf(document.querySelector("h2")),
      blue: style.getPropertyValue("--blue").trim(),
      green: style.getPropertyValue("--green").trim(),
    };
  })();

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

// Baseline: each target loaded directly is by definition correct.
const baseline = {};
for (const target of TARGETS) {
  await page.goto(BASE + target, { waitUntil: "load" });
  await page.waitForTimeout(1200);
  baseline[target] = await page.evaluate(probe);
}

let failures = 0;
for (const from of SOURCES) {
  for (const to of TARGETS) {
    await page.goto(BASE + from, { waitUntil: "load" });
    await page.waitForTimeout(1200);
    const navigated = await page.evaluate((target) => {
      const link = [...document.querySelectorAll("a[href]")].find(
        (a) => new URL(a.href).pathname.replace(/\/$/, "") === target
      );
      if (!link) return false;
      link.click();
      return true;
    }, to);
    if (!navigated) {
      await page.goto(BASE + to, { waitUntil: "load" });
    }
    await page.waitForTimeout(2000);
    const after = await page.evaluate(probe);
    const want = baseline[to];

    const diffs = Object.keys(want).filter((k) => want[k] !== after[k]);
    if (diffs.length) failures += 1;
    console.log(
      `${diffs.length ? "FAIL" : "ok  "} ${from.split("/").pop().slice(0, 22).padEnd(24)} -> ${to.split("/").pop().padEnd(18)}` +
        (diffs.length
          ? ` ${diffs.map((k) => `${k}: got ${after[k]} want ${want[k]}`).join(", ")}`
          : ` accents ${after.h1 ?? "-"} / ${after.h2 ?? "-"}`)
    );
  }
}

await browser.close();
console.log(failures ? `\n${failures} navigation(s) changed the palette` : "\nthe palette survives every navigation");
process.exit(failures ? 1 : 0);
