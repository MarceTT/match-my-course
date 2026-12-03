/**
 * Checks each item Luis listed, on our site AND on the source, side by side.
 *
 * The point is to separate two very different cases:
 *   - the source already does it and we do not  -> a porting gap, we fix it
 *   - the source does not do it either          -> a new feature, not a port
 *
 * Both answers are useful; conflating them is how a bug report turns into
 * unscoped work.
 *
 *   node scripts/microsite/checkLuisRequests.mjs [ourBase]
 */
import { chromium } from "playwright";

const OURS = process.argv[2] ?? "https://matchmycourse.com";
const SOURCE = "https://matchmycourse-beneficios.netlify.app";

const COUNTRY = "/beneficios-empresa/irlanda";
const PROGRAMME = "/beneficios-empresa/irlanda/junior/cork-english-college/ingles-golf";

/** Runs in the page. Returns the observable facts behind each request. */
const probe = () => {
  const header = document.querySelector("header");
  const h1 = document.querySelector("h1");
  const images = [...document.images];
  const flag = document.querySelector(".mmc-currency-flag");
  const select = document.querySelector("#mmc-currency-select");
  const whatsapp = [...document.querySelectorAll('a[href*="whatsapp"], a[href*="wa.me"]')];

  return {
    // 2. sticky menus
    headerPosition: header ? getComputedStyle(header).position : null,
    headerClass: header?.className ?? null,

    // 3. white H1
    h1Color: h1 ? getComputedStyle(h1).color : null,
    h1Align: h1 ? getComputedStyle(h1).textAlign : null,

    // 4. currency selector
    hasCurrency: !!select,
    currencyOptions: [...document.querySelectorAll("#mmc-currency-select option")].map(
      (o) => o.value
    ),
    flagIsImage: flag ? flag.querySelector("img") !== null : null,
    flagRadius: flag ? getComputedStyle(flag).borderRadius : null,
    flagText: flag ? (flag.textContent ?? "").trim().slice(0, 4) : null,

    // 7. lazy loading
    images: images.length,
    lazyImages: images.filter((i) => i.getAttribute("loading") === "lazy").length,
    nonWebp: images
      .map((i) => i.getAttribute("src") ?? "")
      .filter((s) => /\.(jpe?g|png)(\?|$)/i.test(s)).length,

    // 6. WhatsApp with a personalised message
    whatsappLinks: whatsapp.length,
    whatsappHasText: whatsapp.filter((a) => /[?&]text=/.test(a.href)).length,
  };
};

const browser = await chromium.launch();
const results = {};

for (const [label, path] of [["country", COUNTRY], ["programme", PROGRAMME]]) {
  for (const [side, base] of [["ours", OURS], ["source", SOURCE]]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const url = base + path + (side === "source" ? "/" : "");
    try {
      await page.goto(url, { waitUntil: "load", timeout: 45000 });
      await page.waitForTimeout(1500);
      results[`${label}/${side}`] = await page.evaluate(probe);
    } catch (error) {
      results[`${label}/${side}`] = { error: error.message.split("\n")[0] };
    }
    await page.close();
  }
}

// Currency persistence: pick MXN, navigate, see whether it survives.
for (const [side, base] of [["ours", OURS], ["source", SOURCE]]) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto(base + COUNTRY + (side === "source" ? "/" : ""), { waitUntil: "load", timeout: 45000 });
    await page.waitForTimeout(1500);
    const picked = await page.evaluate(() => {
      const select = document.querySelector("#mmc-currency-select");
      if (!select) return false;
      select.value = "MXN";
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    });
    await page.waitForTimeout(600);
    await page.goto(base + "/beneficios-empresa/canada" + (side === "source" ? "/" : ""), {
      waitUntil: "load",
      timeout: 45000,
    });
    await page.waitForTimeout(1500);
    const after = await page.evaluate(
      () => document.querySelector("#mmc-currency-select")?.value ?? null
    );
    results[`persistence/${side}`] = { picked, afterNavigation: after };
  } catch (error) {
    results[`persistence/${side}`] = { error: error.message.split("\n")[0] };
  }
  await page.close();
}

console.log(JSON.stringify(results, null, 1));
await browser.close();
