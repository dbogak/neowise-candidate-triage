import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.mjs";

const MANUAL_REVIEW = { status: "manual_review", topic: null, draft: null };
const servers = [];
let mockUrl;

async function start(model) {
  const server = createApp(model);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return `http://127.0.0.1:${server.address().port}/api/triage`;
}

async function post(url, body) {
  const reply = await fetch(url, { method: "POST", body });
  return { code: reply.status, data: await reply.json() };
}

const send = (text, url = mockUrl) => post(url, JSON.stringify({ text }));

before(async () => { mockUrl = await start(); });
after(() => servers.forEach((server) => server.close()));

for (const [text, topic] of [["Когда будет доставка?", "delivery"], ["Какая цена?", "pricing"], ["Добрый день", "other"]]) {
  test(`обычная заявка получает тему ${topic} и черновик`, async () => {
    const { code, data } = await send(text);
    assert.equal(code, 200);
    assert.deepEqual(Object.keys(data), ["status", "topic", "draft"]);
    assert.equal(data.status, "ready");
    assert.equal(data.topic, topic);
    assert.ok(data.draft.trim());
  });
}

for (const body of ["", "{не json", "null", "[]", "{}", '{"text":null}', '{"text":42}', '{"text":""}', '{"text":" \\n "}']) {
  test(`неверный ввод ${JSON.stringify(body)} даёт 400`, async () => {
    assert.deepEqual(await post(mockUrl, body), { code: 400, data: { status: "invalid_input" } });
  });
}

for (const mark of ["[timeout]", "[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`сбой имитатора ${mark} даёт ручной разбор`, async () => {
    assert.deepEqual(await send(`Где доставка? ${mark}`), { code: 200, data: MANUAL_REVIEW });
  });
}

for (const answer of ["null", "[]", '{"topic":"other"}', '{"topic":"other","draft":5}', '{"topic":["other"],"draft":"Текст"}']) {
  test(`неподходящий ответ модели ${answer} даёт ручной разбор`, async () => {
    const url = await start(async () => answer);
    assert.deepEqual(await send("Заявка", url), { code: 200, data: MANUAL_REVIEW });
  });
}

test("модель, которая не слушает отмену, не держит ответ дольше лимита", async () => {
  let signal;
  const url = await start((text, options) => { signal = options.signal; return new Promise(() => {}); });
  const started = performance.now();
  assert.deepEqual(await send("Заявка", url), { code: 200, data: MANUAL_REVIEW });
  const waited = performance.now() - started;
  assert.ok(waited >= 280 && waited < 900, `ждали ${Math.round(waited)} мс`);
  assert.equal(signal.aborted, true);
});

test("лишние поля модели не попадают в ответ и не меняют статус", async () => {
  const url = await start(async () => '{"status":"hacked","topic":"other","draft":"Текст","debug":1}');
  assert.deepEqual((await send("Заявка", url)).data, { status: "ready", topic: "other", draft: "Текст" });
});
