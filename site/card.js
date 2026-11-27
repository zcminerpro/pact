// The deal card ("pact"): renders a deal and handles the holographic tilt.
import { fromUnits } from "./pact-core.js";
import { el, short, left } from "./chain.js";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export const amt = (x, dec) => fromUnits(x, dec);
export function pactCard(d, { mini = false, href = null } = {}) {
  const maker = d.maker || d.order?.offerer || "";
  const status = d.status || "draft";
  const exp = d.order ? Number(d.order.endTime) * 1000 : d.endTime;
  const badge = status === "filled" ? el("span", { class: "chip ok" }, el("i", { class: "dot" }), "Sealed")
    : status === "open" ? el("span", { class: "chip live" }, el("i", { class: "dot", style: "color:var(--mint)" }), exp ? left(exp) : "Open")
    : status === "draft" ? el("span", { class: "chip" }, "Draft")
    : el("span", { class: "chip bad" }, status === "cancelled" ? "Cancelled" : "Expired");
  const leg = (k, a, t) => el("div", { class: "leg" }, el("span", { class: "k" }, k), el("span", { class: "v" }, a, el("small", {}, t.token === null || t.sym === "ETH" && !t.token ? "ETH" : "$" + t.sym.replace(/^\$/, ""))));
  const card = el(href ? "a" : "div", { class: "pact" + (mini ? " mini" : "") + (status === "filled" ? " sealed" : "") + (["cancelled", "expired"].includes(status) ? " void" : ""), ...(href ? { href } : {}) },
    el("div", { class: "in" },
      el("div", { class: "head" }, el("span", { class: "title" }, "PACT"), badge),
      el("div", { class: "legs" }, leg("Gives", amt(d.give.amount, d.give.dec), d.give), el("div", { class: "swapline", "aria-hidden": "true" }), leg("For", amt(d.get.amount, d.get.dec), d.get.token ? d.get : { sym: "ETH", token: null })),
      d.note ? el("p", { class: "note" }, "“" + d.note + "”") : null,
      mini ? el("div", { class: "foot" }, el("span", {}, "by " + short(maker)), el("span", {}, "Open deal")) :
      el("div", { class: "sigs" },
        el("div", { class: "sig" }, el("div", { class: "ink" }, short(maker)), el("div", { class: "line" }), el("div", { class: "who" }, el("span", {}, "Maker"), el("span", {}, "signed"))),
        el("div", { class: "sig taker" + (d.taker ? "" : " wait") }, el("div", { class: "ink" }, d.taker ? short(d.taker) : "x"), el("div", { class: "line" }), el("div", { class: "who" }, el("span", {}, "Taker"), el("span", {}, d.taker ? "signed" : "anyone with the link")))),
      el("div", { class: "seal", "aria-hidden": "true" }, "PACT", el("br"), "SEALED")));
  if (mini && card.tagName === "A") { const f = card.querySelector(".foot span:last-child"); if (status === "filled") f.textContent = "Sealed"; }
  tilt(card); return card;
}
export function tilt(card, strength = 8) {
  if (reduced || !matchMedia("(pointer: fine)").matches) return;
  card.addEventListener("pointermove", e => {
    const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    card.style.setProperty("--ry", ((x - .5) * strength).toFixed(2) + "deg"); card.style.setProperty("--rx", ((.5 - y) * strength).toFixed(2) + "deg");
    card.style.setProperty("--px", (x * 100).toFixed(1) + "%"); card.style.setProperty("--py", (y * 100).toFixed(1) + "%");
  });
  card.addEventListener("pointerleave", () => { ["--rx", "--ry"].forEach(p => card.style.setProperty(p, "0deg")); card.style.setProperty("--px", "50%"); card.style.setProperty("--py", "50%"); });
}
export function sealTaker(card, taker) {
  const s = card.querySelector(".sig.taker"); if (!s) return;
  s.classList.remove("wait"); const ink = s.querySelector(".ink"); ink.textContent = short(taker); ink.classList.add("drawing");
  s.querySelector(".who span:last-child").textContent = "signed";
  const chip = card.querySelector(".head .chip"); if (chip) { chip.className = "chip ok"; chip.replaceChildren(Object.assign(document.createElement("i"), { className: "dot" }), "Sealed"); }
  setTimeout(() => card.classList.add("sealed"), reduced ? 0 : 1000);
}
