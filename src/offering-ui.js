// The Offerings panel. This is the only interaction a visitor has now that the
// Talk box is gone: leave a word, watch whether he finds it, and read his
// verdict. Identity and standing live on the server.
function esc(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function stateLabel(item) {
  if (item.state === "waiting") return "waiting for him to find it";
  if (item.state === "noticed") return "he has noticed it";
  if (item.state === "kept") return "kept";
  return "let go";
}

function stateChip(item) {
  if (item.state === "kept") return '<span class="chip joy">kept</span>';
  if (item.state === "let_go") return '<span class="chip">let go</span>';
  if (item.state === "noticed") return '<span class="chip anxiety">noticed</span>';
  return '<span class="chip">waiting</span>';
}

function when(at) {
  const date = new Date(at);
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function mountOfferingUI({ root, onChange = () => {} }) {
  let payload = null;
  let busy = false;

  function render() {
    if (!payload) {
      root.innerHTML = "<p class='quiet'>The offerings are waking up.</p>";
      return;
    }
    const draft = root.querySelector("#offering-text")?.value || "";
    const standing = payload.standing || {};
    const tier = standing.tier || { name: "a new face", key: "new" };
    const kept = Number(standing.kept || 0);
    const next = tier.nextAt;
    const from = Number(tier.from ?? 0);
    const progress = next
      ? Math.max(0, Math.min(100, ((kept - from) / Math.max(1, next - from)) * 100))
      : 100;
    const remaining = Number(standing.remaining ?? standing.cap ?? 0);
    const items = payload.mine || [];
    const wants = Array.isArray(payload.wants)
      ? payload.wants
      : payload.want
        ? [payload.want]
        : [];
    root.innerHTML = `
      <div class="soft-card offering-stand">
        <div class="wallet">
          <b>${esc(tier.name)}</b>
          <span>${kept} kept</span>
        </div>
        <p class="sub">Standing is earned only by offerings he decides to keep. It cannot be bought.</p>
        <div class="progress"><span style="width:${progress.toFixed(1)}%"></span></div>
        <p class="sub">${remaining} left today${
          next ? ` · ${Math.max(0, next - kept)} more to the next tier` : ""
        }</p>
      </div>
      <div class="soft-card want-offer">
        <div class="kicker">He is asking for</div>
        ${
          wants.length
            ? `<ul class="want-list">${wants
                .map(
                  (want, index) => `<li class="want-item">
                    <p class="want-text">“${esc(want.text)}”</p>
                    ${want.why ? `<p class="want-why">${esc(want.why)}</p>` : ""}
                    <button class="btn" type="button" data-want-fill="${index}">Leave this for him</button>
                  </li>`,
                )
                .join("")}</ul>`
            : `<p class="quiet">Nothing right now. He will ask when something is on his mind.</p>`
        }
        <p class="sub">One new want a real day; he keeps today's until it is fulfilled or the day turns.</p>
      </div>
      <form id="offering-form" class="offering-form">
        <textarea id="offering-text" maxlength="280" rows="3"
          placeholder="Leave him something. One sentence, and mean it."></textarea>
        <div class="row">
          <button class="btn primary" type="submit" ${busy || remaining <= 0 ? "disabled" : ""}>Leave it</button>
          <span class="sub" data-part="counter">0 / 280</span>
        </div>
        <p class="sub" data-part="offering-error"></p>
      </form>
      <h3>Yours</h3>
      ${
        items.length
          ? items
              .map(
                (item) => `<article class="offering-card">
                  <div class="offering-head">
                    <b>${esc(stateLabel(item))}</b>
                    ${stateChip(item)}
                  </div>
                  <p class="offering-text">“${esc(item.text)}”</p>
                  ${
                    item.verdict
                      ? `<p class="sub">he said: “${esc(item.verdict)}”</p>`
                      : ""
                  }
                  <p class="sub">${esc(when(item.at))}</p>
                </article>`,
              )
              .join("")
          : `<div class="empty"><b>Nothing left yet</b>He has to come across it in the world. It can take a few minutes.</div>`
      }
    `;

    const form = root.querySelector("#offering-form");
    const input = root.querySelector("#offering-text");
    const counter = root.querySelector('[data-part="counter"]');
    const error = root.querySelector('[data-part="offering-error"]');
    if (input && draft) {
      input.value = draft;
      if (counter) counter.textContent = `${draft.length} / 280`;
    }
    for (const button of root.querySelectorAll("[data-want-fill]")) {
      button.addEventListener("click", () => {
        if (!input) return;
        const want = wants[Number(button.dataset.wantFill)];
        if (!want) return;
        const draft = want.text
          .replace(/^I want /i, "")
          .replace(/[.!?]+$/, "")
          .replace(/^to know /i, "a note about ");
        input.value = draft;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      });
    }
    input?.addEventListener("input", () => {
      if (counter) counter.textContent = `${input.value.length} / 280`;
    });
    form?.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (busy) return;
      const text = input.value.trim();
      if (!text) return;
      busy = true;
      if (error) error.textContent = "";
      try {
        const res = await fetch("/api/offering", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (error) error.textContent = data.error || "that did not work";
          return;
        }
        input.value = "";
        if (counter) counter.textContent = "0 / 280";
        apply(data);
      } catch (error_) {
        if (error) error.textContent = error_.message;
      } finally {
        busy = false;
      }
    });
  }

  function apply(next) {
    if (!next) return;
    payload = next;
    render();
    onChange(next);
  }

  async function refresh() {
    try {
      const res = await fetch("/api/offerings", { cache: "no-store" });
      if (!res.ok) throw new Error(`offerings responded ${res.status}`);
      apply(await res.json());
    } catch (error) {
      root.innerHTML = `<p class='quiet'>${esc(error.message)}</p>`;
    }
  }

  render();
  return { apply, refresh, get payload() { return payload; } };
}
