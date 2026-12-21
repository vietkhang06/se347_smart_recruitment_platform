/**
 * Local browser regression check. Run against a local API-backed Vite or Docker
 * frontend with Chrome and playwright-core available to Node (e.g. NODE_PATH).
 * No credentials, form submissions or backend writes.
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin = new URL(process.argv[2] || "http://localhost:5174");
assert.ok(["localhost", "127.0.0.1"].includes(origin.hostname));
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
try {
  const page = await browser.newPage({ hasTouch: true });
  page.setDefaultTimeout(60000);
  page.on("pageerror", (error) => errors.push(error.message));
  const visit = async (path) => {
    await page.goto(new URL(path, origin).href, {
      waitUntil: "domcontentloaded",
    });
    await page.locator("h1").first().waitFor();
  };
  const picker = page.getByRole("group", { name: /Chọn bằng/ });
  const active = picker.locator('[aria-current="true"]');
  const steps = page.locator("[data-transition-mode]").first();
  await visit("/");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(
      (value) => localStorage.setItem("matchajob-theme", value),
      theme,
    );
    for (const path of [
      "/",
      "/login",
      "/role",
      "/register",
      "/register?role=employer",
      "/forgot-password",
      "/verify-email?role=employer&email=preview@example.com",
    ]) {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await visit(path);
      if (path === "/") await active.waitFor();
      else {
        await steps.waitFor();
        assert.notEqual(
          await steps.evaluate((el) => getComputedStyle(el).animationName),
          "none",
          path,
        );
      }
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const width of [390, 768, 1366, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(120);
        const state = await page.evaluate(() => ({
          width: document.documentElement.scrollWidth,
          theme: document.documentElement.dataset.bsTheme,
          animations: document
            .getAnimations()
            .filter(
              (a) =>
                a.animationName &&
                a.effect.target.closest("main") &&
                a.effect.getTiming().duration > 1,
            )
            .map((a) => a.animationName),
        }));
        assert.equal(state.width, width, theme + path);
        assert.equal(state.theme, theme);
        assert.deepEqual(state.animations, [], path);
      }
      console.log(theme, path, "OK");
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await visit("/");
  await active.waitFor();
  await picker.evaluate((el) =>
    el.scrollIntoView({ block: "center", behavior: "instant" }),
  );
  const rect = await picker.boundingBox();
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  const client = await page.context().newCDPSession(page);
  async function swipe(dx, dy) {
    for (const [type, d] of [
      ["touchStart", 0],
      ["touchMove", 0.5],
      ["touchMove", 1],
      ["touchEnd", 0],
    ]) {
      await client.send("Input.dispatchTouchEvent", {
        type,
        touchPoints:
          type === "touchEnd" ? [] : [{ x: x + dx * d, y: y + dy * d }],
      });
    }
    await page.waitForTimeout(350);
  }
  const first = await active.textContent();
  await swipe(-100, 0);
  assert.notEqual(await active.textContent(), first);
  const top = await page.evaluate(() => scrollY);
  await swipe(0, -100);
  assert.ok((await page.evaluate(() => scrollY)) > top);
  await picker.focus();
  const categoryLink = page.getByRole("link", { name: /Xem việc / }).first();
  const href = await categoryLink.getAttribute("href");
  assert.match(href, /categoryId=/);
  const filter = page.waitForResponse(
    (r) => r.url().includes("/v1/jobs?") && r.url().includes("categoryId="),
  );
  await page.keyboard.press("Enter");
  assert.equal((await filter).status(), 200);
  assert.equal(page.url(), new URL(href, origin).href);
  await visit("/");
  await page.getByRole("button", { name: "Vị trí nghề nghiệp" }).click();
  const title = await active.textContent();
  const search = page.waitForResponse(
    (r) =>
      r.url().includes("/v1/jobs?") &&
      new URL(r.url()).searchParams.get("keyword") === title,
  );
  await page.getByLabel("Tìm nhanh").fill(title);
  assert.equal((await search).status(), 200);
  await active.waitFor();
  await active.click();
  assert.equal(new URL(page.url()).searchParams.get("q"), title);
  await visit("/register?role=employer");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.locator("#register-name").fill("Nguyễn Minh Anh");
  await page.locator("#register-email").fill("hr@example.com");
  for (const id of ["register-password", "register-confirm-password"])
    await page.locator("#" + id).fill("Preview@2026");
  await page.locator("form button[type=submit]").click();
  await page.locator("#register-company").waitFor();
  assert.equal(await steps.getAttribute("data-transition-mode"), "form");
  assert.notEqual(
    await steps.evaluate((el) => getComputedStyle(el).animationName),
    "none",
  );
  await page
    .getByRole("button", { name: /Quay lại/ })
    .first()
    .click();
  assert.equal(
    await page.locator("#register-name").inputValue(),
    "Nguyễn Minh Anh",
  );
  assert.deepEqual(errors, []);
  console.log("Touch, search, API routes and employer form OK");
} finally {
  await browser.close();
}
