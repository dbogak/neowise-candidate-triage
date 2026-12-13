export const MODEL_TIMEOUT_MS = 300;

const TOPICS = new Set(["delivery", "pricing", "other"]);

// Возвращает текст заявки или null, если тело запроса не подходит.
export function readText(body) {
  try {
    const text = JSON.parse(body)?.text;
    return typeof text === "string" && text.trim() ? text : null;
  } catch {
    return null;
  }
}

// Любой сбой модели превращается в manual_review, наружу ошибки не выходят.
export async function triage(text, model) {
  try {
    const { topic, draft } = parseAnswer(await askModel(text, model));
    return { status: "ready", topic, draft };
  } catch (error) {
    // Текст заявки в лог не пишем: там могут быть данные клиента.
    console.warn(`manual_review: ${error.message}`);
    return { status: "manual_review", topic: null, draft: null };
  }
}

// Сигнал отменяет запрос к модели, а race ограничивает ожидание,
// даже если модель этот сигнал не слушает.
async function askModel(text, model) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error("model timeout"));
      controller.abort();
    }, MODEL_TIMEOUT_MS);
  });
  try {
    return await Promise.race([model(text, { signal: controller.signal }), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function parseAnswer(raw) {
  let answer;
  try {
    answer = JSON.parse(raw);
  } catch {
    throw new Error("model returned invalid JSON");
  }
  if (!TOPICS.has(answer?.topic)) throw new Error("model returned unknown topic");
  if (typeof answer.draft !== "string" || !answer.draft.trim()) throw new Error("model returned empty draft");
  return answer;
}
