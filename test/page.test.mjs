import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*)<\/script>/)[1];
const READY = { status: "ready", topic: "delivery", draft: "Спасибо за обращение." };

// Запускает настоящий скрипт страницы на простых заглушках вместо браузера.
// Ответы сервера тест отдаёт сам и в нужном порядке.
function openPage() {
  const elements = {};
  const $ = (selector) => (elements[selector] ??= { textContent: "", value: "", hidden: false });
  $("form").addEventListener = (_, handler) => { $("form").submit = () => handler({ preventDefault() {} }); };
  const requests = [];
  const fetch = () => new Promise((resolve, reject) => {
    requests.push({ answer: (data) => resolve({ json: async () => data }), fail: () => reject(new Error("offline")) });
  });
  new Function("document", "fetch", script)({ querySelector: $ }, fetch);
  const submit = () => {
    const done = $("form").submit();
    const request = requests.at(-1);
    return {
      answer: (data) => { request.answer(data); return done; },
      fail: () => { request.fail(); return done; },
    };
  };
  const screen = () => ({ notice: $("#notice").textContent, topic: $("#topic").textContent, draft: $("#draft").textContent, hidden: $("#answer").hidden });
  return { submit, screen };
}

test("при успехе видны тема и черновик", async () => {
  const page = openPage();
  await page.submit().answer(READY);
  assert.deepEqual(page.screen(), { notice: "", topic: "Доставка", draft: READY.draft, hidden: false });
});

test("ручной разбор убирает прошлый черновик и объясняет, что делать", async () => {
  const page = openPage();
  await page.submit().answer(READY);
  await page.submit().answer({ status: "manual_review", topic: null, draft: null });
  const { notice, ...answer } = page.screen();
  assert.deepEqual(answer, { topic: "", draft: "", hidden: true });
  assert.match(notice, /ответьте клиенту сами/);
});

test("обрыв связи тоже убирает прошлый черновик", async () => {
  const page = openPage();
  await page.submit().answer(READY);
  await page.submit().fail();
  assert.equal(page.screen().draft, "");
  assert.match(page.screen().notice, /Сервер не ответил/);
});

test("запоздалый ответ на старую заявку не меняет экран", async () => {
  const page = openPage();
  const first = page.submit();
  const second = page.submit();
  await second.answer(READY);
  await first.answer({ status: "manual_review", topic: null, draft: null });
  assert.equal(page.screen().draft, READY.draft);
});
