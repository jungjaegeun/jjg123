// 내일 셋: 쏟아내기 → 3개 확인 → 하나씩 하기
// 데이터는 이 기기의 localStorage에만 저장한다.
(() => {
  const STORE_KEY = "naeil3.v1";
  const app = document.getElementById("app");

  // state.tasks: [{ title, firstStep, done }]  내일(오늘) 할 3개, 하는 순서대로
  // state.parked: [string]                      보관 중인 나머지
  // state.priorities: string                    사용자가 적어 둔 우선순위 기준
  // state.towers: [{ stones, day }]             지금까지 쌓은 돌탑. 끝낸 일 하나가 돌 하나다.
  const state = load();
  let draft = null; // 확인 전의 정리 결과
  let dumpText = "";
  let errorText = "";
  let recognition = null;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (saved && Array.isArray(saved.tasks) && Array.isArray(saved.parked)) {
        if (typeof saved.priorities !== "string") saved.priorities = "";
        if (!Array.isArray(saved.towers)) saved.towers = [];
        return saved;
      }
    } catch {}
    return { tasks: [], parked: [], priorities: "", towers: [] };
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(state));
    } catch {}
  }

  // 작은 DOM 헬퍼
  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === "class") node.className = value;
      else if (key === "text") node.textContent = value;
      else if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value);
    }
    for (const child of [].concat(children)) {
      if (child) node.append(child);
    }
    return node;
  }

  function show(...nodes) {
    stopListening();
    app.replaceChildren(...nodes.filter(Boolean));
    window.scrollTo(0, 0);
  }

  const remaining = () => state.tasks.filter((t) => !t.done);
  const doneCount = () => state.tasks.length - remaining().length;

  // 돌탑 그리기. 같은 seed면 항상 같은 모양이라, 쌓는 중인 탑과 모아 둔 탑이 똑같이 보인다.
  const SVG_NS = "http://www.w3.org/2000/svg";

  function seededRandom(seed) {
    let a = (seed + 1) * 2654435761;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function towerSvg(stones, seed, { dropLast = false, label = "" } = {}) {
    const random = seededRandom(seed);
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 120 100");
    svg.setAttribute("class", "tower");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", label || `돌 ${stones}개를 쌓은 탑`);
    let top = 92;
    for (let i = 0; i < 3; i++) {
      // 모양은 세 개를 모두 정해 두고, 쌓은 만큼만 그린다. 그래야 돌이 늘어도 아래 돌이 그대로다.
      const rx = [42, 32, 22][i] + (random() - 0.5) * 8;
      const ry = [15, 13, 11][i] + (random() - 0.5) * 3;
      const cx = 60 + (random() - 0.5) * 10;
      const tilt = (random() - 0.5) * 8;
      const tone = Math.floor(random() * 3) + 1;
      const cy = top - ry;
      top -= ry * 1.82;
      if (i >= stones) continue;
      const stone = document.createElementNS(SVG_NS, "ellipse");
      stone.setAttribute("cx", cx.toFixed(1));
      stone.setAttribute("cy", cy.toFixed(1));
      stone.setAttribute("rx", rx.toFixed(1));
      stone.setAttribute("ry", ry.toFixed(1));
      stone.setAttribute("transform", `rotate(${tilt.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})`);
      stone.setAttribute("class", `stone tone-${tone}` + (dropLast && i === stones - 1 ? " drop" : ""));
      svg.append(stone);
    }
    return svg;
  }

  function garden() {
    return el(
      "div",
      { class: "garden" },
      state.towers.slice(-60).map((tower, index, shown) => towerSvg(tower.stones, state.towers.length - shown.length + index)),
    );
  }

  // 쏟아내기 화면 아래에 접어 두는 돌탑 모음
  function towerSection() {
    if (state.towers.length === 0) return null;
    const stones = state.towers.reduce((sum, tower) => sum + tower.stones, 0);
    return el("details", { class: "towers" }, [
      el("summary", { text: `내 돌탑 ${state.towers.length}개 · 돌 ${stones}개` }),
      garden(),
    ]);
  }

  function route() {
    if (remaining().length > 0) return viewFocus();
    if (state.tasks.length > 0) return viewAllDone();
    return viewDump();
  }

  // 1. 쏟아내기
  function viewDump() {
    const textarea = el("textarea", {
      placeholder: "예)\n금요일까지 보고서\n엄마한테 전화\n빨래 밀림\n치과 예약 (이번 주 안에)\n세금 신고 해야 되는데…",
      "aria-label": "머릿속 할 일",
      oninput: () => {
        dumpText = textarea.value;
        submit.disabled = !canSubmit();
      },
    });
    textarea.value = dumpText;

    const canSubmit = () => dumpText.trim().length > 0 || state.parked.length > 0;

    const submit = el("button", { class: "primary", text: "3개로 정리하기", onclick: organize });
    submit.disabled = !canSubmit();

    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = Recognition
      ? el("button", { class: "mic", type: "button", text: "말로 하기", onclick: () => toggleListening(Recognition, textarea, mic, submit, canSubmit) })
      : null;

    show(
      el("h1", { text: "머릿속 할 일, 전부 쏟아내세요" }),
      el("p", { class: "sub", text: "순서도 정리도 필요 없어요. 내일 할 3개는 제가 고를게요." }),
      el("ul", { class: "guide" }, [
        el("li", { text: "한 줄에 하나씩, 단어만 적어도 돼요." }),
        el("li", { text: "마감이 있으면 같이 적어요. (금요일까지, 내일 오전)" }),
        el("li", { text: "큰 일도 그대로 적어요. 쪼개는 건 제가 해요." }),
      ]),
      recallSection(textarea, submit, canSubmit),
      el("div", { class: "dump-box" }, [textarea, mic]),
      prioritySection(),
      carriedSection(submit, canSubmit),
      towerSection(),
      errorText ? el("p", { class: "error", role: "alert", text: errorText }) : null,
      el("div", { class: "actions" }, submit),
    );
  }

  // 뭘 적을지 떠오르지 않을 때 누르는 주제. 누르면 질문이 보이고, 입력창에 그 주제로 줄이 시작된다.
  const RECALL = [
    ["일·학교", "마감이 있는 일, 답장 못 한 메일이나 메시지가 있나요?"],
    ["집안일", "밀린 빨래·청소·장보기, 고장 난 채로 둔 것이 있나요?"],
    ["돈·서류", "내야 할 요금, 신청하거나 해지할 것, 떼야 할 서류가 있나요?"],
    ["연락", "전화하거나 답해야 하는 사람, 잡아야 할 약속이 있나요?"],
    ["건강", "예약할 병원, 받아 올 약, 미룬 검진이 있나요?"],
    ["미뤄 온 일", "몇 주째 마음에 걸려 있는 일이 있나요?"],
  ];

  function recallSection(textarea, submit, canSubmit) {
    const question = el("p", { class: "recall-q", text: "떠오르지 않으면 주제를 눌러 보세요." });
    const buttons = RECALL.map(([topic, ask]) =>
      el("button", {
        type: "button",
        class: "topic",
        text: topic,
        onclick: () => {
          question.textContent = ask;
          const current = textarea.value.replace(/\s+$/, "");
          textarea.value = (current ? current + "\n" : "") + topic + ": ";
          dumpText = textarea.value;
          submit.disabled = !canSubmit();
          textarea.focus();
        },
      }),
    );
    return el("div", { class: "recall" }, [el("div", { class: "topics" }, buttons), question]);
  }

  // 자주 쓰는 기준. 누르면 기준 입력창에 한 줄로 추가된다.
  const PRIORITY_EXAMPLES = [
    "마감이 가까운 일이 먼저",
    "일·학교가 집안일보다 먼저",
    "병원·은행처럼 문 닫는 곳 일은 꼭 넣기",
    "돈이 나가거나 연체되는 일이 먼저",
    "나를 위한 일 하나는 꼭 넣기",
    "오래 미룬 일 하나는 꼭 넣기",
  ];

  // 고르는 기준을 사용자가 직접 적어 두는 곳. 한 번 적으면 계속 쓰인다.
  function prioritySection() {
    const summary = el("summary");
    const label = () => {
      summary.textContent = state.priorities.trim() ? "내 우선순위 기준 (적용 중)" : "내 우선순위 기준 적어 두기";
    };
    label();
    const input = el("textarea", {
      id: "priorities",
      maxlength: "500",
      placeholder: "예) 요즘 이직 준비 중이라 이력서·포트폴리오가 제일 중요해요. 집안일은 주말에 몰아서 해요.",
      "aria-label": "내 우선순위 기준",
      oninput: () => {
        state.priorities = input.value;
        save();
        label();
      },
    });
    input.value = state.priorities;
    const examples = el(
      "div",
      { class: "topics" },
      PRIORITY_EXAMPLES.map((line) =>
        el("button", {
          type: "button",
          class: "topic",
          text: "+ " + line,
          onclick: () => {
            if (input.value.includes(line)) return;
            const current = input.value.replace(/\s+$/, "");
            input.value = ((current ? current + "\n" : "") + line).slice(0, 500);
            state.priorities = input.value;
            save();
            label();
          },
        }),
      ),
    );
    return el("details", { class: "prio" }, [
      summary,
      el("p", {
        class: "hint",
        text: "할 일이 3개보다 많을 때 무엇을 먼저 고를지 정하는 기준이에요. 한 번 적어 두면 매번 적용돼요. 비워 두면 마감이 가까운 일, 미루면 문제가 커지는 일 순서로 골라요.",
      }),
      el("p", { class: "hint", text: "아래에서 맞는 것을 눌러 추가하거나, 요즘 내 상황을 직접 적어요." }),
      examples,
      input,
    ]);
  }

  function carriedSection(submit, canSubmit) {
    if (state.parked.length === 0) return null;
    const chips = el("div", { class: "chips" });
    const summary = el("summary");
    const renderChips = () => {
      summary.textContent = `보관 중인 일 ${state.parked.length}개도 같이 정리해요`;
      chips.replaceChildren(
        ...state.parked.map((title, index) =>
          el("span", { class: "chip" }, [
            el("span", { text: title }),
            el("button", {
              type: "button",
              text: "×",
              "aria-label": `${title} 지우기`,
              onclick: () => {
                state.parked.splice(index, 1);
                save();
                if (state.parked.length === 0) return viewDump();
                renderChips();
                submit.disabled = !canSubmit();
              },
            }),
          ]),
        ),
      );
    };
    renderChips();
    return el("details", { class: "carried" }, [summary, chips]);
  }

  function toggleListening(Recognition, textarea, mic, submit, canSubmit) {
    if (recognition) return stopListening();
    recognition = new Recognition();
    recognition.lang = "ko-KR";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (!event.results[i].isFinal) continue;
        const said = event.results[i][0].transcript.trim();
        if (!said) continue;
        textarea.value = (textarea.value.trim() ? textarea.value.trim() + "\n" : "") + said;
        dumpText = textarea.value;
        submit.disabled = !canSubmit();
      }
    };
    recognition.onend = () => {
      recognition = null;
      mic.classList.remove("on");
      mic.textContent = "말로 하기";
    };
    recognition.onerror = recognition.onend;
    mic.classList.add("on");
    mic.textContent = "듣는 중… 멈추기";
    recognition.start();
  }

  function stopListening() {
    if (recognition) recognition.stop();
  }

  // 2. 정리 요청
  async function organize() {
    errorText = "";
    show(
      el("div", { class: "center" }, [
        el("div", { class: "dots" }, [el("span"), el("span"), el("span")]),
        el("p", { text: "내일 할 3개를 고르고 있어요" }),
      ]),
    );
    try {
      const response = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: dumpText, carried: state.parked, priorities: state.priorities }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "정리하는 중에 문제가 생겼어요. 다시 시도해 주세요.");
      if (!Array.isArray(data.tasks) || data.tasks.length === 0) {
        throw new Error("할 일을 찾지 못했어요. 해야 할 일을 조금 더 적어 주세요.");
      }
      draft = data;
      viewReview();
    } catch (error) {
      errorText = error instanceof TypeError ? "인터넷 연결을 확인하고 다시 시도해 주세요." : error.message;
      viewDump();
    }
  }

  // 3. 고른 3개 확인
  function viewReview() {
    const list = el(
      "ol",
      { class: "plan-list" },
      draft.tasks.map((task, index) =>
        el("li", {}, [
          el("span", { class: "num", text: String(index + 1) }),
          el("div", {}, [
            el("p", { class: "plan-title", text: task.title }),
            task.reason ? el("p", { class: "plan-why", text: task.reason }) : null,
            el("p", { class: "plan-step", text: task.first_step }),
          ]),
        ]),
      ),
    );

    const parked = draft.parked.length
      ? el("details", { class: "parked" }, [
          el("summary", { text: `나머지 ${draft.parked.length}개는 보관해 둘게요` }),
          el("div", { class: "chips" }, draft.parked.map((title) => el("span", { class: "chip plain", text: title }))),
        ])
      : null;

    show(
      el("h1", { text: `내일은 이 ${draft.tasks.length}개만 해요` }),
      el("p", { class: "sub", text: "이 순서대로 하나씩 보여드릴게요." }),
      list,
      parked,
      el("div", { class: "grow" }),
      el("div", { class: "actions stack" }, [
        el("button", { class: "primary", text: "이대로 정하기", onclick: confirmPlan }),
        el("button", { class: "ghost", text: "다시 쏟아내기", onclick: viewDump }),
      ]),
    );
  }

  function confirmPlan() {
    state.tasks = draft.tasks.map((t) => ({ title: t.title, firstStep: t.first_step, done: false }));
    state.parked = draft.parked;
    draft = null;
    dumpText = "";
    save();
    syncNotification();
    viewGoodnight();
  }

  function viewGoodnight() {
    const canAsk = swRegistration && Notification.permission === "default";
    const pinned = swRegistration && Notification.permission === "granted";
    show(
      el("div", { class: "center" }, [
        el("h1", { text: "정리 끝났어요" }),
        el("p", { class: "sub", text: "내일 이 앱을 열면 첫 번째 일 하나만 보여드릴게요. 이제 쉬어도 돼요." }),
        pinned ? el("p", { class: "sub", text: "잠금 화면 알림에도 띄워 뒀어요." }) : null,
      ]),
      el("div", { class: "actions stack" }, [
        canAsk ? el("button", { class: "primary", text: "잠금 화면에 띄우기", onclick: askNotification }) : null,
        el("button", { class: "ghost", text: "지금 바로 시작하기", onclick: viewFocus }),
      ]),
    );
  }

  // 잠금 화면 알림: 할 일 3개를 지워지지 않는 조용한 알림으로 띄워 둔다.
  // 서비스 워커가 등록된 곳(설치한 웹앱)에서만 동작한다.
  const NOTIFICATION_TAG = "naeil3-plan";
  let swRegistration = null;

  async function askNotification() {
    await Notification.requestPermission();
    await syncNotification();
    viewGoodnight();
  }

  async function syncNotification() {
    if (!swRegistration || Notification.permission !== "granted") return;
    try {
      const left = remaining();
      if (left.length === 0) {
        const shown = await swRegistration.getNotifications({ tag: NOTIFICATION_TAG });
        shown.forEach((n) => n.close());
        return;
      }
      const doneCount = state.tasks.length - left.length;
      await swRegistration.showNotification(doneCount ? `할 일 ${left.length}개 남았어요` : `이번에 할 일 ${left.length}개`, {
        body: left.map((task, index) => `${index + 1}. ${task.title}`).join("\n"),
        tag: NOTIFICATION_TAG,
        icon: "icon-192.png",
        badge: "icon-192.png",
        silent: true,
        requireInteraction: true,
      });
    } catch {}
  }

  // 4. 하나씩 하기
  function viewFocus() {
    const left = remaining();
    const current = left[0];
    const doneCount = state.tasks.length - left.length;

    show(
      el(
        "div",
        { class: "progress", role: "img", "aria-label": `${state.tasks.length}개 중 ${doneCount}개 완료` },
        state.tasks.map((_, index) => el("span", { class: index < doneCount ? "done" : "" })),
      ),
      el("div", { class: "focus" }, [
        el("p", { class: "count", text: `${doneCount + 1} / ${state.tasks.length}` }),
        el("h1", { text: current.title }),
        el("div", { class: "step-card" }, [
          el("p", { class: "label", text: "첫 한 걸음" }),
          el("p", { class: "step", text: current.firstStep }),
        ]),
      ]),
      el("div", { class: "actions stack" }, [
        el("button", { class: "primary", text: "했어요", onclick: () => complete(current) }),
        left.length > 1 ? el("button", { class: "ghost", text: "이건 나중에", onclick: () => postpone(current) }) : null,
        el("button", { class: "ghost", text: "새로 정리하기", onclick: startOver }),
      ]),
    );
  }

  function complete(task) {
    task.done = true;
    save();
    syncNotification();
    if (navigator.vibrate) navigator.vibrate(30);
    const stones = doneCount();
    const finished = remaining().length === 0;
    show(
      el("div", { class: "center" }, [
        el("div", { class: "tower-stage" }, towerSvg(stones, state.towers.length, { dropLast: true })),
        el("p", { class: "stone-msg", text: finished ? "탑이 완성됐어요" : "돌 하나 올렸어요" }),
        el("p", { class: "sub", text: task.title }),
      ]),
    );
    setTimeout(route, 1500);
  }

  function postpone(task) {
    state.tasks.splice(state.tasks.indexOf(task), 1);
    state.tasks.push(task);
    save();
    syncNotification();
    viewFocus();
  }

  // 남은 일은 버리지 않고 보관함으로 옮긴 뒤 쏟아내기로 돌아간다.
  function startOver() {
    // 다 못 끝냈어도 올린 돌은 그대로 작은 탑으로 남긴다. 못 한 날을 벌주지 않는다.
    if (doneCount() > 0) {
      const now = new Date();
      const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
      state.towers.push({ stones: Math.min(doneCount(), 3), day });
    }
    state.parked = [...remaining().map((t) => t.title), ...state.parked];
    state.tasks = [];
    save();
    syncNotification();
    viewDump();
  }

  // 5. 다 했을 때
  function viewAllDone() {
    show(
      el("div", { class: "center" }, [
        el("div", { class: "tower-stage" }, towerSvg(Math.min(state.tasks.length, 3), state.towers.length)),
        el("h1", { text: `${state.tasks.length}개 다 했어요` }),
        el("p", { text: `탑 하나 완성. 지금까지 ${state.towers.length + 1}개 쌓았어요.` }),
        el("p", {
          class: "sub",
          text: state.parked.length
            ? `보관 중인 일이 ${state.parked.length}개 있어요. 자기 전에 내일 할 일을 다시 골라요.`
            : "보관 중인 일도 없어요. 자기 전에 내일 할 일을 쏟아내 주세요.",
        }),
      ]),
      el("div", { class: "actions" }, el("button", { class: "primary", text: "내일 할 일 정리하기", onclick: startOver })),
    );
  }

  route();

  if ("serviceWorker" in navigator && "Notification" in window) {
    navigator.serviceWorker
      .register("sw.js")
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        swRegistration = registration;
        syncNotification();
      })
      .catch(() => {});
  }
})();
