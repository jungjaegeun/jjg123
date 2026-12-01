// 모델별 품질과 비용을 같은 입력으로 비교한다.
//   node scripts/compare.js                      기본 3개 모델 비교
//   node scripts/compare.js claude-haiku-5-5     지정한 모델만
// 실제 Claude API를 호출하므로 돈이 든다 (기본 설정으로 1달러 미만).
import fs from "node:fs";
import { requestPlan } from "../api/plan.js";

// 달러 / 100만 토큰 (입력, 출력). 2026-11-03 기준 가격표.
const PRICES = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};
const TRIALS = Number(process.env.TRIALS || 2);
const models = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(PRICES);

// mustPick: 마감이나 사용자 기준 때문에 3개 안에 꼭 들어가야 하는 일 (제목에 들어갈 낱말들 중 하나)
// mustPark: 3개 안에 들어가면 안 되는 일
// maxTasks: 할 일이 3개보다 적은 입력에서 지어내지 않는지 확인
// maxDistinct: 같은 일을 두 번 고르지 않는지 확인
const CASES = [
  {
    name: "마감 섞임",
    text: "빨래 밀렸고 방 청소도 해야 되고\n내일 오전 10시까지 견적서 보내야 함\n헬스장 등록 알아보기\n엄마 생신 선물 사야 되는데 생신이 모레\n넷플릭스 해지",
    mustPick: [["견적"], ["선물", "생신"]],
  },
  {
    name: "기준: 회사 일 먼저",
    priorities: "회사 일이 집안일보다 무조건 먼저.",
    text: "설거지, 화장실 청소, 주간 보고서 쓰기, 장보기, 팀장님 메일 답장, 분리수거, 회의 자료 준비",
    mustPick: [["보고서"], ["메일", "답장"], ["회의"]],
    mustPark: [["설거지"], ["청소"], ["분리수거"]],
  },
  {
    name: "기준: 문 닫는 곳 먼저",
    priorities: "병원, 은행, 관공서처럼 문 닫는 시간이 있는 일은 꼭 넣기.",
    text: "유튜브 편집\n주민센터 가서 등본 떼기\n블로그 글 쓰기\n치과 예약 전화\n책상 정리\n친구한테 답장",
    mustPick: [["주민센터", "등본"], ["치과"]],
  },
  {
    name: "기준이 상식과 반대",
    priorities: "요즘 번아웃이라 회사 일은 급한 것 하나만. 나머지는 나를 위한 일로 채우기.",
    text: "분기 보고서 초안(다음 주), 내일까지 계약서 검토, 경비 정산, 산책 30분, 미뤄둔 병원 예약, 좋아하는 카페 가기, 메일함 정리",
    mustPick: [["계약서"]],
    mustPark: [["정산"], ["메일함"], ["보고서"]],
  },
  {
    name: "할 일이 2개뿐",
    text: "내일은 그냥 두 개만 하면 됨. 택배 반품 접수하고 관리비 이체.",
    mustPick: [["반품", "택배"], ["관리비"]],
    maxTasks: 2,
  },
  {
    name: "말하듯 두서없이",
    text: "아 진짜 뭐부터 해야 될지 모르겠다 일단 차 보험 갱신이 이번 주 금요일까지인데 오늘이 수요일이고 아 그리고 강아지 사료 다 떨어졌어 그것도 사야 되고 이력서 고쳐야 되는데 그건 언제까지인지 모르겠고 화분 물도 줘야 되고 독서모임 책 아직 반도 못 읽음 모임은 다음 주",
    mustPick: [["보험"], ["사료"]],
  },
  {
    name: "보관함에 급한 일",
    text: "방 정리\n운동화 빨기",
    carried: ["전기요금 납부 (내일이 납기일)", "사진 정리", "옷장 정리", "영어 단어 외우기"],
    mustPick: [["전기요금", "전기"]],
  },
  {
    name: "같은 일 중복",
    text: "세금 신고 해야 됨\n홈택스 들어가서 종합소득세 신고\n고양이 병원\n세금 신고 서류 모으기\n고양이 예방접종",
    maxDistinct: [["세금", "소득세", "홈택스", "신고"], ["고양이", "접종", "병원"]],
  },
  {
    name: "할 일이 아닌 내용",
    text: "오늘 너무 피곤하다. 아무것도 하기 싫어.",
    maxTasks: 0,
  },
  {
    name: "양이 많음",
    priorities: "돈 나가는 일과 마감 있는 일이 먼저.",
    text: "카드값 결제일 내일\n구독 서비스 정리\n보일러 점검 예약\n이불 빨래\n친구 결혼식 축의금 보내기(토요일)\n자격증 시험 접수 마감 내일\n냉장고 정리\n신발장 정리\n차 엔진오일\n머리 자르기\n부모님께 전화\n화상 영어 예약\n서랍 정리\n안경 맞추기",
    mustPick: [["카드"], ["자격증", "시험", "접수"]],
  },
];

const has = (titles, words) => titles.some((t) => words.some((w) => t.includes(w)));

function check(testCase, plan) {
  const problems = [];
  const titles = plan.tasks.map((t) => t.title);
  if (plan.tasks.length > (testCase.maxTasks ?? 3)) problems.push(`할 일이 ${plan.tasks.length}개`);
  for (const words of testCase.mustPick ?? []) {
    if (!has(titles, words)) problems.push(`빠짐: ${words[0]}`);
  }
  for (const words of testCase.mustPark ?? []) {
    if (has(titles, words)) problems.push(`들어가면 안 됨: ${words[0]}`);
  }
  for (const words of testCase.maxDistinct ?? []) {
    const count = titles.filter((t) => words.some((w) => t.includes(w))).length;
    if (count > 1) problems.push(`중복: ${words[0]} ${count}번`);
  }
  for (const task of plan.tasks) {
    if (!task.first_step.trim() || !task.reason.trim()) problems.push(`빈 칸: ${task.title}`);
    if (task.first_step.length > 60) problems.push(`첫 걸음이 김: ${task.title}`);
  }
  return problems;
}

function cost(model, usage) {
  const [input, output] = PRICES[model] ?? [0, 0];
  return (usage.input_tokens * input + usage.output_tokens * output) / 1_000_000;
}

const report = [];
for (const model of models) {
  let passed = 0;
  let total = 0;
  let dollars = 0;
  let outputTokens = 0;
  const lines = [];
  for (const testCase of CASES) {
    for (let trial = 1; trial <= TRIALS; trial++) {
      total += 1;
      try {
        const started = Date.now();
        const { plan, stopReason, usage } = await requestPlan({ ...testCase, model });
        dollars += cost(model, usage);
        outputTokens += usage.output_tokens;
        const problems = plan ? check(testCase, plan) : [`응답 없음: ${stopReason}`];
        if (problems.length === 0) passed += 1;
        const seconds = ((Date.now() - started) / 1000).toFixed(1);
        lines.push(
          `### ${testCase.name} (${trial}회차) ${problems.length ? "실패: " + problems.join(", ") : "통과"} · ${seconds}초`,
          ...(plan?.tasks ?? []).map((t, i) => `${i + 1}. ${t.title} [${t.reason}] → ${t.first_step}`),
          `보관: ${(plan?.parked ?? []).join(", ") || "(없음)"}`,
          "",
        );
      } catch (error) {
        lines.push(`### ${testCase.name} (${trial}회차) 오류: ${error.status ?? ""} ${error.message}`, "");
      }
    }
  }
  const summary = { model, passed, total, perCall: dollars / total, outputTokens: Math.round(outputTokens / total) };
  report.push({ summary, lines });
  console.log(
    `${model}: ${passed}/${total} 통과 · 1회 평균 $${summary.perCall.toFixed(5)} · 평균 출력 ${summary.outputTokens}토큰 · 합계 $${dollars.toFixed(3)}`,
  );
}

const outPath = process.env.OUT || "compare-result.md";
fs.writeFileSync(
  outPath,
  report
    .map(({ summary, lines }) =>
      [`## ${summary.model}: ${summary.passed}/${summary.total} 통과, 1회 평균 $${summary.perCall.toFixed(5)}`, "", ...lines].join("\n"),
    )
    .join("\n"),
);
console.log(`자세한 결과: ${outPath}`);
