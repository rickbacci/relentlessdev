import fs from "node:fs";
import path from "node:path";
import { test, expect } from "@playwright/test";

const PHONE = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/;
const EMAIL = "rick@relentlessdev.dev";

function walk(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

function track(page) {
  const problems = { console: [], page: [], missing: [] };
  page.on("console", (msg) => {
    if (msg.type() === "error") problems.console.push(msg.text());
  });
  page.on("pageerror", (error) => {
    problems.page.push(String(error));
  });
  page.on("response", (response) => {
    if (response.status() === 404) problems.missing.push(response.url());
  });
  page.on("requestfailed", (request) => {
    problems.missing.push(`${request.url()} (${request.failure()?.errorText || "failed"})`);
  });
  return problems;
}

function expectClean(problems) {
  expect(problems.console, problems.console.join("\n")).toEqual([]);
  expect(problems.page, problems.page.join("\n")).toEqual([]);
  expect(problems.missing, problems.missing.join("\n")).toEqual([]);
}

async function expectNoOverflow(page) {
  await page.evaluate(() => document.fonts.ready);
  const extra = await page.evaluate(() => {
    const root = document.documentElement;
    const body = document.body;
    return Math.max(root.scrollWidth - root.clientWidth, body.scrollWidth - body.clientWidth);
  });
  expect(extra).toBeLessThanOrEqual(1);
}

test("published assets respond 200", async ({ request }) => {
  for (const asset of ["/", "/styles.css", "/site.js", "/favicon.svg", "/robots.txt", "/sitemap.xml", "/llms.txt"]) {
    const response = await request.get(asset);
    expect(response.status(), asset).toBe(200);
    expect((await response.body()).length, asset).toBeGreaterThan(0);
  }
});

test("robots.txt advertises the sitemap as plain text", async ({ request }) => {
  const response = await request.get("/robots.txt");
  expect(response.status()).toBe(200);
  const type = response.headers()["content-type"] || "";
  expect(type).toMatch(/text\/plain/);
  expect(type).not.toMatch(/text\/html/);
  const body = await response.text();
  expect(body).not.toMatch(/<!DOCTYPE html>/i);
  expect(body).toContain("User-agent: *");
  expect(body).toContain("Allow: /");
  expect(body).toContain("Sitemap: https://relentlessdev.dev/sitemap.xml");
});

test("sitemap.xml lists the homepage as XML", async ({ request }) => {
  const response = await request.get("/sitemap.xml");
  expect(response.status()).toBe(200);
  const type = response.headers()["content-type"] || "";
  expect(type).toMatch(/xml/);
  expect(type).not.toMatch(/text\/html/);
  const body = await response.text();
  expect(body).not.toMatch(/<!DOCTYPE html>/i);
  expect(body).toContain("<urlset");
  expect(body).toContain("https://relentlessdev.dev/");
});

test("llms.txt summarizes the business as plain text", async ({ request }) => {
  const response = await request.get("/llms.txt");
  expect(response.status()).toBe(200);
  const type = response.headers()["content-type"] || "";
  expect(type).toMatch(/text\/plain/);
  expect(type).not.toMatch(/text\/html/);
  const body = await response.text();
  expect(body).not.toMatch(/<!DOCTYPE html>/i);
  expect(body).toContain("RelentlessDev");
  expect(body).toContain("Rick Bacci");
  expect(body).toContain("$950");
  expect(body).toContain("$1,200");
  expect(body).toContain("$500");
  expect(body).toContain("$350");
  expect(body).toContain("$99/mo");
  expect(body).toContain("Monthly Care");
  expect(body).toContain("Cleveland & Northeast Ohio");
  expect(body).toContain("rick@relentlessdev.dev");
  expect(body).toContain("https://relentlessdev.dev");
});

test("homepage structured data is a ProfessionalService", async ({ page }) => {
  const problems = track(page);
  await page.goto("/");
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(blocks.length).toBeGreaterThan(0);

  const parsed = blocks.map((block) => JSON.parse(block));
  const data = parsed.find((item) => item["@type"] === "ProfessionalService");
  expect(data).toBeTruthy();
  expect(data.name).toBe("RelentlessDev");
  expect(data.url).toBe("https://relentlessdev.dev/");
  expect(data.email).toBe(EMAIL);
  expect(data.areaServed).toContain("Cleveland & Northeast Ohio");
  expect(data.founder?.name).toBe("Rick Bacci");

  const offers = data.makesOffer;
  expect(Array.isArray(offers)).toBe(true);
  expect(offers.map((offer) => offer.name)).toEqual(
    expect.arrayContaining(["Local intro rate", "Website Rebuild", "Single-page option", "Quick rescue fix", "Monthly Care"]),
  );
  expect(offers.map((offer) => offer.price)).toEqual(expect.arrayContaining(["950", "1200", "500", "350", "99"]));

  const services = data.hasOfferCatalog?.itemListElement?.map((entry) => entry.itemOffered?.name) ?? [];
  expect(services).toEqual(
    expect.arrayContaining([
      "Small-business websites",
      "Ongoing security patches and backups",
      "Plain-English practical AI and security help",
    ]),
  );
  expectClean(problems);
});

test("security headers are present", async ({ request }) => {
  const file = fs.readFileSync("public/_headers", "utf8");
  expect(file).toContain("Content-Security-Policy:");
  expect(file).toContain("default-src 'self'");
  expect(file).toContain("upgrade-insecure-requests");
  expect(file).toContain("Strict-Transport-Security:");
  expect(file).toContain("max-age=31536000");
  expect(file).toContain("X-Frame-Options: DENY");
  expect(file).toContain("X-Content-Type-Options: nosniff");
  expect(file).toContain("Referrer-Policy: strict-origin-when-cross-origin");
  expect(file).toContain("Permissions-Policy:");

  const response = await request.get("/");
  const headers = response.headers();
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["strict-transport-security"]).toContain("max-age=31536000");
  expect(headers["permissions-policy"]).toContain("camera=()");
  const csp = headers["content-security-policy"];
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("script-src 'self'");
  expect(csp).toContain("style-src 'self'");
  expect(csp).toContain("font-src 'self'");
  expect(csp).not.toContain("upgrade-insecure-requests");
});

test("public contains only site files", () => {
  const files = walk("public").map((file) => file.split(path.sep).join("/"));
  const banned = ["MEMORY.md", "package.json", "package-lock.json", "site.spec.js"];
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    expect(banned, file).not.toContain(path.posix.basename(file));
    expect(file).not.toMatch(/\/tests\//);
    expect(file).not.toMatch(/\.github/);
  }
  for (const required of [
    "public/index.html",
    "public/styles.css",
    "public/site.js",
    "public/favicon.svg",
    "public/robots.txt",
    "public/sitemap.xml",
    "public/llms.txt",
    "public/_headers",
  ]) {
    expect(files.some((file) => file.endsWith(required))).toBe(true);
  }

  const phoneSources = files.filter((file) => /\.(html|css|js|svg|txt)$/.test(file) || file.endsWith("/_headers"));
  for (const file of phoneSources) {
    expect(fs.readFileSync(file, "utf8"), file).not.toMatch(PHONE);
  }
});

test("renders the locked page without errors or overflow", async ({ page }) => {
  const problems = track(page);
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);

  await expect(page).toHaveTitle(/RelentlessDev — Websites, Security & Practical AI for Cleveland & Northeast Ohio/);
  await expect(page).not.toHaveTitle(/Greater Cleveland|Cuyahoga Heights|Valley View|Brooklyn Heights|Independence/);
  const description = await page.locator('meta[name="description"]').getAttribute("content");
  const ogDescription = await page.locator('meta[property="og:description"]').getAttribute("content");
  for (const copy of [description, ogDescription]) {
    expect(copy).toMatch(/Cleveland & Northeast Ohio/);
    expect(copy).not.toMatch(/Greater Cleveland/);
    expect(copy).toMatch(/happy to meet locally or work remotely anywhere/i);
    expect(copy).toMatch(/ongoing security patches, backups, and plain-English help adopting practical AI tools — no jargon or scare tactics/i);
    expect(copy).not.toMatch(/Cuyahoga Heights|Valley View|Brooklyn Heights|Independence/);
  }
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", "https://relentlessdev.dev/");
  await expect(page.locator('meta[property="og:title"]')).toHaveAttribute("content", /.+/);
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "website");
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute("content", "https://relentlessdev.dev/");

  await expect(page.getByRole("heading", { level: 1, name: /actually use/i })).toBeVisible();
  await expect(page.getByText("Sample layout", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Website Rebuilds" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Custom Web Apps & Rails Tools" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bot-Ready Data & Automation" })).toBeVisible();
  await expect(page.getByText("Fast, mobile-first 3–5 pages").first()).toBeVisible();
  await expect(page.getByText("Rails 8 apps, hosted cleanly")).toBeVisible();
  await expect(page.getByText("AI workflow automation")).toBeVisible();
  await expect(page.getByText("$1,200")).toBeVisible();
  await expect(page.getByText("$950")).toBeVisible();
  await expect(page.getByText("$500")).toBeVisible();
  await expect(page.getByText("$350")).toBeVisible();
  await expect(page.getByText("$99")).toBeVisible();
  await expect(page.getByText("/mo")).toBeVisible();
  await expect(page.getByText("50% upfront / 50% at launch")).toBeVisible();
  await expect(page.getByText("First local clients", { exact: true })).toBeVisible();
  await expect(page.getByText(/50% upfront and 50% at launch/)).toBeVisible();

  await expect(page.locator(".corridor, .town, .dot")).toHaveCount(0);
  await expect(page.getByText(/proudly serving/i)).toHaveCount(0);
  await expect(page.locator(".top")).not.toContainText(/Cleveland|Cuyahoga|Valley View|Brooklyn Heights|Independence/);
  await expect(page.locator(".lead")).toContainText("Cleveland & Northeast Ohio");
  await expect(page.locator(".lead")).toContainText("happy to meet locally or work remotely anywhere");
  await expect(page.locator("footer")).toContainText("Cleveland & Northeast Ohio");
  await expect(page.locator("footer")).not.toContainText(/Valley View|Brooklyn Heights|Independence|Cuyahoga|Greater Cleveland/);
  await expect(page.locator(".checks")).toContainText("Happy to meet locally or work remotely anywhere");

  const plainHelp = "ongoing security patches, backups, and plain-English help adopting practical AI tools — no jargon or scare tactics";
  await expect(page.locator("#security")).toContainText(plainHelp);
  await expect(page.getByRole("heading", { name: /Plain-English help with security and AI/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Website & account security basics" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Safe, practical AI guidance" })).toBeVisible();
  await expect(page.getByText(/Tighten SSL, DNS, and email security/)).toBeVisible();
  await expect(page.getByText(/Lock down logins and backups/)).toBeVisible();
  await expect(page.getByText(/spam and phishing risk/)).toBeVisible();
  await expect(page.getByText(/where AI saves time — and where it doesn't/)).toBeVisible();
  await expect(page.getByText(/without exposing customer data or getting locked into bloated subscriptions/)).toBeVisible();

  const care = page.getByRole("rowheader", { name: /Monthly Care/ });
  await expect(care).toBeVisible();
  await expect(page.getByText("Up to 30 minutes of small changes each month, like new hours, photos or prices. I test your quote form every month, monitor your site around the clock, and get to work if it goes down. Security updates, HTTPS renewal and backups are included. Unused time doesn't roll over, and custom web apps are quoted separately.")).toBeVisible();

  const html = await page.content();
  for (const town of ["Valley View", "Brooklyn Heights", "Independence", "Greater Cleveland"]) {
    expect(html, town).not.toContain(town);
  }
  expect(html).not.toContain("corridor");
  expect(html).not.toContain("Proudly serving");
  const bodyText = await page.locator("body").innerText();
  const visibleTowns = ["Cuyahoga Heights", "Valley View", "Brooklyn Heights", "Independence"].filter((town) =>
    bodyText.includes(town),
  );
  expect(visibleTowns).toEqual(["Cuyahoga Heights"]);

  await expect(page.getByRole("heading", { name: /Cuyahoga Heights Firefighter\/Paramedic/ })).toBeVisible();
  await expect(page.getByText(/Reply yes and I'll send a custom 1-page preview/).first()).toBeVisible();

  const profile = page.locator('a[href="https://rickbacci.me"]');
  expect(await profile.count()).toBeGreaterThan(0);
  for (const link of await profile.all()) {
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }

  const mail = page.locator(`a[href="mailto:${EMAIL}"]`);
  expect(await mail.count()).toBeGreaterThan(0);
  for (const link of await mail.all()) {
    await expect(link).toBeVisible();
  }

  expect(await page.locator('a[href^="tel:"]').count()).toBe(0);
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(PHONE);
  expect(text).not.toMatch(/testimonial|★★|5-star|trusted by/i);

  const families = await page.evaluate(() => {
    return [...new Set([...document.fonts].filter((face) => face.status === "loaded").map((face) => face.family))];
  });
  expect(families).toContain("Fraunces");
  expect(families).toContain("Source Sans 3");

  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expectNoOverflow(page);
  expectClean(problems);
});

test("text on brick backgrounds meets contrast", async ({ page }, testInfo) => {
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  if (testInfo.project.name === "mobile") {
    await menu.click();
    await expect(menu).toHaveAttribute("aria-expanded", "true");
  }
  const previewLink = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Free homepage preview" });
  await expect(previewLink).toBeVisible();

  const report = await page.evaluate(() => {
    const brick = [181, 67, 44];

    function parse(color) {
      const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!match) return null;
      return {
        rgb: [Number(match[1]), Number(match[2]), Number(match[3])],
        alpha: match[4] === undefined ? 1 : Number(match[4]),
      };
    }

    function luminance(rgb) {
      const channels = rgb.map((channel) => {
        const value = channel / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
    }

    function contrast(foreground, background) {
      const lighter = Math.max(luminance(foreground), luminance(background));
      const darker = Math.min(luminance(foreground), luminance(background));
      return (lighter + 0.05) / (darker + 0.05);
    }

    function backgroundOf(element) {
      let node = element;
      while (node) {
        const parsed = parse(getComputedStyle(node).backgroundColor);
        if (parsed && parsed.alpha > 0.9) return parsed.rgb;
        node = node.parentElement;
      }
      return null;
    }

    function measure(element) {
      const background = backgroundOf(element);
      const foreground = parse(getComputedStyle(element).color);
      return {
        text: element.textContent.trim(),
        ratio: Number(contrast(foreground.rgb, background).toFixed(2)),
      };
    }

    const brickFailures = [];
    for (const element of document.body.querySelectorAll("*")) {
      const text = [...element.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent.trim())
        .filter(Boolean)
        .join(" ");
      if (!text) continue;
      const background = backgroundOf(element);
      if (!background || background.some((channel, index) => Math.abs(channel - brick[index]) > 2)) continue;
      const foreground = parse(getComputedStyle(element).color);
      const ratio = contrast(foreground.rgb, background);
      if (ratio < 4.5) {
        brickFailures.push({ text, ratio: Number(ratio.toFixed(2)), color: getComputedStyle(element).color });
      }
    }

    return {
      brickFailures,
      preview: measure(document.querySelector(".links a.btn")),
      flag: measure(document.querySelector(".flag")),
      ctas: [...document.querySelectorAll("a.btn:not(.out)")].map(measure),
      browserLabel: measure(document.querySelector(".wb span:last-child")),
      photoLabel: measure(document.querySelector(".ph")),
    };
  });

  expect(report.brickFailures).toEqual([]);
  expect(report.preview.text).toBe("Free homepage preview");
  expect(report.preview.ratio).toBeGreaterThanOrEqual(4.5);
  expect(report.flag.text).toBe("Front door");
  expect(report.flag.ratio).toBeGreaterThanOrEqual(4.5);
  expect(report.ctas.map((item) => item.text)).toEqual(
    expect.arrayContaining(["Free homepage preview", "Get my free homepage preview"]),
  );
  for (const cta of report.ctas) {
    expect(cta.ratio, cta.text).toBeGreaterThanOrEqual(4.5);
  }
  expect(report.browserLabel.text).toBe("your homepage preview");
  expect(report.browserLabel.ratio).toBeGreaterThanOrEqual(4.5);
  expect(report.photoLabel.text).toBe("Your photos · your work");
  expect(report.photoLabel.ratio).toBeGreaterThanOrEqual(4.5);
});

test("null bytes in the path do not crash the preview server", async ({ request }) => {
  const bad = await request.get("/%00");
  expect(bad.status()).toBe(400);
  const home = await request.get("/");
  expect(home.status()).toBe(200);
});

test("copies the email when clipboard access works", async ({ page, context }) => {
  const problems = track(page);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("button", { name: "Copy Email" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied");
  await expect(page.getByRole("button", { name: "Copied" })).toBeVisible();
  await expect(page.locator("#email-fallback")).toBeHidden();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(EMAIL);
  await expectNoOverflow(page);
  expectClean(problems);
});

test("shows a selectable address when clipboard access fails", async ({ page }) => {
  const problems = track(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error("clipboard unavailable")),
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Copy Email" }).click();
  const field = page.getByLabel("Email address");
  await expect(field).toBeVisible();
  await expect(field).toHaveValue(EMAIL);
  await expect(page.getByRole("status")).toHaveText("Select the address below and copy it.");
  await expectNoOverflow(page);
  expectClean(problems);
});

test("navigation reaches pricing without horizontal overflow", async ({ page }, testInfo) => {
  const problems = track(page);
  await page.goto("/");
  const menu = page.getByRole("button", { name: "Menu" });
  const pricing = page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Pricing" });

  if (testInfo.project.name === "mobile") {
    await expect(menu).toBeVisible();
    await expect(pricing).toBeHidden();
    await menu.click();
    await expect(pricing).toBeVisible();
    await pricing.click();
    await expect(menu).toHaveAttribute("aria-expanded", "false");
  } else {
    await expect(menu).toBeHidden();
    await expect(pricing).toBeVisible();
    await pricing.click();
  }

  await expect(page).toHaveURL(/#pricing/);
  await expect(page.locator("#pricing")).toBeInViewport();
  await expectNoOverflow(page);
  expectClean(problems);
});

test("stays within the viewport down to a 375px phone", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile", "width sweep runs once");
  const problems = track(page);
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [375, 390, 414, 768, 900, 960, 1024, 1100, 1280, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(extra, `overflow at ${width}px`).toBeLessThanOrEqual(1);
  }
  expectClean(problems);
});
