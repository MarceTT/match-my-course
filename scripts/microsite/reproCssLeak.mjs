/**
 * Reproduces the reported hero styling bug on client-side navigation.
 *
 * The report's hypothesis is that the new route's styles are not ready when the
 * page paints. This checks a different one: that the PREVIOUS route's styles
 * are still applied and win on document order, because both sheets define the
 * same generic selectors (`.hero h1`, `.eyebrow`) at the same specificity.
 *
 * Those two causes need opposite fixes, so the distinction matters:
 *   - not ready  -> a loading/ordering problem, likely a framework issue
 *   - still applied -> our sheets collide with each other, and we own that
 *
 *   node scripts/microsite/reproCssLeak.mjs [base]
 */
import { chromium } from "playwright";

const BASE = process.argv[2] ?? "https://matchmycourse.com";
const FROM = "/beneficios-empresa/irlanda";
const TO = "/beneficios-empresa/irlanda/junior/emerald-cultural-institute/sandford-park-school";

/** The exact properties the report describes as wrong. */
const probe = () => {
  const el = (s) => document.querySelector(s);
  const hero = el(".hero") ?? el("[class*='hero']");
  const h1 = el("h1");
  const eyebrow = el(".eyebrow") ?? el(".kicker");
  const styleSheets = [...document.styleSheets].map((s) => s.href).filter(Boolean);

  // Which rule actually wins on the h1, and from which sheet.
  const winners = [];
  for (const sheet of document.styleSheets) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of rules) {
      if (!rule.selectorText || !rule.style?.color) continue;
      try {
        if (h1 && h1.matches(rule.selectorText)) {
          winners.push(`${(sheet.href ?? "").split("/").pop()} :: ${rule.selectorText} => ${rule.style.color}`);
        }
      } catch {}
    }
  }

  return {
    sheets: styleSheets.length,
    h1Color: h1 ? getComputedStyle(h1).color : null,
    h1Align: h1 ? getComputedStyle(h1).textAlign : null,
    eyebrowColor: eyebrow ? getComputedStyle(eyebrow).color : null,
    eyebrowAlign: eyebrow ? getComputedStyle(eyebrow).textAlign : null,
    heroBg: hero ? getComputedStyle(hero).backgroundImage.slice(0, 60) : null,
    // Last one listed is the one that wins on equal specificity.
    colorRules: winners.slice(-4),
  };
};

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });

// 1. Direct load — the state the report says looks correct.
await page.goto(BASE + TO, { waitUntil: "load" });
await page.waitForTimeout(1500);
const direct = await page.evaluate(probe);

// 2. Arrive by clicking, the way a visitor does.
await page.goto(BASE + FROM, { waitUntil: "load" });
await page.waitForTimeout(1500);
const clicked = await page.evaluate((target) => {
  const link = [...document.querySelectorAll("a[href]")].find(
    (a) => new URL(a.href).pathname.replace(/\/$/, "") === target
  );
  if (!link) return false;
  link.click();
  return true;
}, TO);
await page.waitForTimeout(2500);
const afterClick = clicked ? await page.evaluate(probe) : { error: "link not found" };

// 3. Reload from there — the report says this fixes it.
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(1500);
const afterReload = await page.evaluate(probe);

console.log(JSON.stringify({ direct, afterClick, afterReload }, null, 1));
await browser.close();
