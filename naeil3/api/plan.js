// POST /api/plan
// 쏟아낸 할 일(text)과 보관 중이던 일(carried)을 받아, 내일 할 3개와 나머지로 나눈다.
// API 키는 서버 환경 변수에만 두고, 앱(브라우저)에는 절대 내려보내지 않는다.
import Anthropic from "@anthropic-ai/sdk";

const MODEL = process.env.CLAUDE_MODEL || "claude-haiku-5-5";
const EFFORT = process.env.CLAUDE_EFFORT || "low";
const DAILY_LIMIT = Number(process.env.DAILY_LIMIT || 20);
const MAX_INPUT_CHARS = 3000;
const MAX_CARRIED = 30;
const MAX_PRIORITIES_CHARS = 500;

const SYSTEM = `당신은 "내일 셋"이라는 앱 안에서 일합니다. 사용자는 주로 ADHD가 있거나 할 일이 쌓이면 압도되는 사람들이고, 자기 전에 머릿속에 있는 할 일을 순서 없이 쏟아냅니다. 당신의 일은 그 덩어리를 대신 정리해서, 내일 아침에 고민 없이 바로 움직일 수 있게 해 주는 것입니다.

정리하는 방법:
- 쏟아낸 내용과 "보관 중이던 일"을 합쳐서 할 일을 하나씩 분리합니다. 같은 일이 겹치면 하나로 합칩니다.
- 그중 내일 할 일을 최대 3개만 고릅니다. 할 일이 3개보다 적으면 있는 만큼만 고릅니다.
- 고르는 기준은 사용자가 적어 둔 "내 우선순위 기준"이 먼저입니다. 사용자가 자기 삶에서 무엇이 중요한지 직접 정한 것이므로, 당신의 판단과 다르더라도 그 기준을 따릅니다. 기준이 비어 있거나 기준만으로 정해지지 않는 부분은, 기한이 임박한 일과 미루면 문제가 커지는 일을 우선합니다.
- 고른 3개는 하기 좋은 순서로 놓습니다. 시작하기 쉬운 일을 앞에 두면 발동이 걸리지만, 시간이 정해진 일이 있으면 그 시간을 지킬 수 있는 순서가 먼저입니다.
- 나머지는 버리지 않고 parked에 짧은 제목으로 모두 담습니다. 사용자는 이 목록이 안전하게 보관된다는 걸 알아야 마음 놓고 3개에만 집중할 수 있습니다.

각 할 일에 쓰는 내용:
- title: 사용자가 쓴 표현을 살린 짧은 제목. 한눈에 읽히도록 20자 안팎으로 씁니다.
- reason: 이 일을 내일 할 일로 고른 이유 한 마디. "금요일 마감이라서", "적어 둔 기준대로 회사 일 먼저"처럼 15자 안팎으로 짧게 씁니다. 사용자는 이걸 보고 고른 결과를 믿을지 판단하므로, 실제로 판단에 쓴 근거만 씁니다. 사용자의 기준을 적용했다면 그 기준을 언급합니다.
- first_step: 그 일을 시작하는 가장 작은 행동 하나. 2분 안에 끝나고, 몸으로 하는 구체적인 동작이어야 합니다("계획 세우기"가 아니라 "노트북 열고 보고서 파일 띄우기"). 사용자는 이 문장만 보고 움직이므로, 생각하거나 결정할 필요가 없게 씁니다.

말투는 담백한 한국어 해요체로 쓰고, 훈계나 응원 문구는 넣지 않습니다. 사용자가 쓰지 않은 할 일을 지어내지 않습니다. 할 일이라고 볼 내용이 전혀 없으면 tasks와 parked를 모두 빈 배열로 돌려줍니다.`;

const SCHEMA = {
  type: "object",
  properties: {
    tasks: {
      type: "array",
      description: "내일 할 일. 하는 순서대로, 최대 3개.",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          reason: { type: "string" },
          first_step: { type: "string" },
        },
        required: ["title", "reason", "first_step"],
        additionalProperties: false,
      },
    },
    parked: {
      type: "array",
      description: "내일 하지 않고 보관할 나머지 일의 짧은 제목.",
      items: { type: "string" },
    },
  },
  required: ["tasks", "parked"],
  additionalProperties: false,
};

// 하루 호출 횟수 제한 (IP 기준, 메모리 저장).
// 서버리스 환경에서는 인스턴스가 바뀌면 초기화되므로 최소한의 안전장치로만 쓴다.
const usage = new Map();
function overLimit(ip) {
  const today = new Date().toISOString().slice(0, 10);
  const entry = usage.get(ip);
  if (!entry || entry.day !== today) {
    usage.set(ip, { day: today, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > DAILY_LIMIT;
}

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function mockPlan(text, carried) {
  const items = [...text.split(/[\n,.]+/), ...carried]
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    tasks: items.slice(0, 3).map((title) => ({
      title: title.slice(0, 24),
      reason: "(연습 모드) 적은 순서대로",
      first_step: "(연습 모드) 필요한 물건 하나만 책상 위에 꺼내 두기",
    })),
    parked: items.slice(3).map((s) => s.slice(0, 24)),
  };
}

let client;

// Claude에게 정리를 요청한다. 서버 함수와 scripts/compare.js가 같은 요청을 쓰도록 여기 한 곳에 둔다.
export async function requestPlan({ text, carried = [], priorities = "", model = MODEL, effort = EFFORT }) {
  const userMessage = [
    "내 우선순위 기준:",
    priorities || "(적어 둔 기준 없음)",
    "",
    "오늘 밤 쏟아낸 내용:",
    text || "(새로 적은 내용 없음)",
    "",
    "보관 중이던 일:",
    carried.length ? carried.map((c) => `- ${c}`).join("\n") : "(없음)",
  ].join("\n");

  client ??= new Anthropic();

  const request = {
    model,
    max_tokens: 4000,
    system: SYSTEM,
    messages: [{ role: "user", content: userMessage }],
    output_config: {
      effort,
      format: { type: "json_schema", schema: SCHEMA },
    },
  };
  // 모델이 안전 분류기 때문에 응답을 거절하면 API가 다른 모델로 한 번 더 시도한다.
  // Haiku는 서버 측 fallback을 지원하지 않으므로 뺀다.
  if (!model.includes("haiku")) {
    request.betas = ["server-side-fallback-2026-07-01"];
    request.fallbacks = "default";
  }

  const response = await client.beta.messages.create(request);
  const result = { plan: null, stopReason: response.stop_reason, usage: response.usage, model: response.model };
  if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return result;

  const textBlock = response.content.find((b) => b.type === "text");
  const parsed = JSON.parse(textBlock.text);
  result.plan = { tasks: parsed.tasks.slice(0, 3), parked: parsed.parked };
  return result;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return send(res, 405, { error: "POST 요청만 받아요." });
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const text = typeof body.text === "string" ? body.text.trim() : "";
  const carried = Array.isArray(body.carried)
    ? body.carried
        .filter((s) => typeof s === "string" && s.trim())
        .map((s) => s.trim().slice(0, 100))
        .slice(0, MAX_CARRIED)
    : [];

  const priorities =
    typeof body.priorities === "string" ? body.priorities.trim().slice(0, MAX_PRIORITIES_CHARS) : "";

  if (!text && carried.length === 0) {
    return send(res, 400, { error: "할 일을 한 줄이라도 적어 주세요." });
  }
  if (text.length > MAX_INPUT_CHARS) {
    return send(res, 400, {
      error: `한 번에 ${MAX_INPUT_CHARS}자까지만 정리할 수 있어요.`,
    });
  }

  const ip =
    String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
    req.socket?.remoteAddress ||
    "unknown";
  if (overLimit(ip)) {
    return send(res, 429, { error: "오늘 정리 횟수를 다 썼어요. 내일 다시 해 주세요." });
  }

  if (process.env.MOCK_PLAN === "1") {
    return send(res, 200, mockPlan(text, carried));
  }

  try {
    const { plan, stopReason, usage, model } = await requestPlan({ text, carried, priorities });

    // 호출마다 토큰 사용량을 남긴다. 비용을 실제 숫자로 확인하는 근거다.
    console.log(JSON.stringify({ event: "plan", model, stop_reason: stopReason, usage }));

    if (stopReason === "refusal") {
      return send(res, 422, { error: "이 내용은 정리할 수 없었어요. 표현을 바꿔서 다시 적어 주세요." });
    }
    if (stopReason === "max_tokens") {
      return send(res, 502, { error: "내용이 너무 길어 정리가 끊겼어요. 조금 줄여서 다시 해 주세요." });
    }

    return send(res, 200, plan);
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      console.error("API 키가 없거나 잘못됐습니다. ANTHROPIC_API_KEY를 확인하세요.");
      return send(res, 500, { error: "서버 설정에 문제가 있어요. (API 키)" });
    }
    if (error instanceof Anthropic.RateLimitError) {
      return send(res, 429, { error: "지금 요청이 몰렸어요. 잠시 뒤에 다시 해 주세요." });
    }
    if (error instanceof Anthropic.APIError) {
      console.error(`Claude API 오류 ${error.status}: ${error.message}`);
      return send(res, 502, { error: "정리하는 중에 문제가 생겼어요. 다시 시도해 주세요." });
    }
    console.error(error);
    return send(res, 500, { error: "정리하는 중에 문제가 생겼어요. 다시 시도해 주세요." });
  }
}
