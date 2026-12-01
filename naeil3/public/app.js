// 내일 셋: 쏟아내기 → 3개 확인 → 하나씩 하기
// 데이터는 이 기기의 localStorage에만 저장한다.
(() => {
  const STORE_KEY = "naeil3.v1";
  const app = document.getElementById("app");

  // state.tasks: [{ title, firstStep, done }]  내일(오늘) 할 3개, 하는 순서대로
  // state.parked: [string]                      보관 중인 나머지
  const state = load();
  let draft = null; // 확인 전의 정리 결과
  let dumpText = "";
  let errorText = "";
  let recognition = null;

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (saved && Array.isArray(saved.tasks) && Array.isArray(saved.parked)) return saved;
    } catch {}
    return { tasks: [], parked: [] };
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
    app.replaceChildren(...nodes);
    window.scrollTo(0, 0);
  }

  const remaining = () => state.tasks.filter((t) => !t.done);

  function route() {
    if (remaining().length > 0) return viewFocus();
    if (state.tasks.length > 0) return viewAllDone();
    return viewDump();
  }

  // 1. 쏟아내기
  function viewDump() {
    const textarea = el("textarea", {
      placeholder: "예) 세금 신고 해야 되는데… 엄마한테 전화, 빨래 밀림, 금요일까지 보고서, 치과 예약",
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
      el("div", { class: "dump-box" }, [textarea, mic]),
      carriedSection(submit, canSubmit),
      errorText ? el("p", { class: "error", role: "alert", text: errorText }) : null,
      el("div", { class: "actions" }, submit),
    );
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
        body: JSON.stringify({ text: dumpText, carried: state.parked }),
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
    show(
      el("div", { class: "center" }, [
        el("h1", { text: "정리 끝났어요" }),
        el("p", { class: "sub", text: "내일 이 앱을 열면 첫 번째 일 하나만 보여드릴게요. 이제 쉬어도 돼요." }),
      ]),
      el("div", { class: "actions" }, el("button", { class: "ghost", text: "지금 바로 시작하기", onclick: viewFocus })),
    );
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
    if (navigator.vibrate) navigator.vibrate(30);
    const checkIcon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    checkIcon.setAttribute("viewBox", "0 0 32 32");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", "M7 17l6 6 12-14");
    checkIcon.append(path);
    show(
      el("div", { class: "center" }, [
        el("div", { class: "check" }, checkIcon),
        el("p", { text: task.title }),
      ]),
    );
    setTimeout(route, 1100);
  }

  function postpone(task) {
    state.tasks.splice(state.tasks.indexOf(task), 1);
    state.tasks.push(task);
    save();
    viewFocus();
  }

  // 남은 일은 버리지 않고 보관함으로 옮긴 뒤 쏟아내기로 돌아간다.
  function startOver() {
    state.parked = [...remaining().map((t) => t.title), ...state.parked];
    state.tasks = [];
    save();
    viewDump();
  }

  // 5. 다 했을 때
  function viewAllDone() {
    show(
      el("div", { class: "center" }, [
        el("h1", { text: `${state.tasks.length}개 다 했어요` }),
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
})();
