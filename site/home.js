import { $, el, api, ago, short, wireChrome, wireWallet } from "./chain.js";
import { pactCard, amt, tilt } from "./card.js";
import { fromUnits } from "./pact-core.js";
wireChrome(); wireWallet();

// Hero: an example pact, clearly marked as an example.
const example = { give: { amount: (5000000n * 10n ** 18n).toString(), dec: 18, sym: "OTTER" }, get: { token: null, amount: (4n * 10n ** 17n).toString(), dec: 18, sym: "ETH" }, maker: "0x51f2c0ffee00000000000000000000000000ac0", status: "open", endTime: Date.now() + 23 * 36e5, note: "Example deal. Yours could be next." };
$("#heroCard").append(pactCard(example));

let first = true;
async function load() {
  try {
    const [{ deals }, feed] = await Promise.all([api("deals?status=open"), api("feed")]);
    const box = $("#boardList");
    box.replaceChildren(...(deals.length ? deals.map(d => pactCard({ ...d, maker: d.order.offerer }, { mini: true, href: "/d/" + d.id })) : [el("div", { class: "empty" }, "No open deals right now. ", el("a", { href: "/new" }, "Make the first one."))]));
    const t = feed.totals || {};
    $("#stats").replaceChildren(el("div", {}, el("b", {}, String(deals.length)), el("span", {}, "open now")), el("div", {}, el("b", {}, String(t.filled || 0)), el("span", {}, "sealed")), el("div", {}, el("b", {}, fromUnits(t.volumeWei || "0", 18, 2)), el("span", {}, "ETH traded")));
    const evs = (feed.events || []).filter(e => e.kind === "filled" || e.kind === "made").slice(0, 14);
    if (evs.length >= 3) {
      const items = evs.map(e => el("span", {}, el("b", {}, e.kind === "filled" ? "Sealed " : "New deal "), `${amt(e.give.amount, e.give.dec)} $${e.give.sym} for ${amt(e.get.amount, e.get.dec)} ${e.get.token ? "$" + e.get.sym : "ETH"} `, el("span", { class: "m" }, ago(e.t))));
      $("#ticker").replaceChildren(...items, ...items.map(n => n.cloneNode(true)));
    }
  } catch (e) { if (first) $("#boardList").replaceChildren(el("div", { class: "empty" }, "The deal board is not reachable right now.")); }
  first = false;
}
load(); setInterval(() => document.visibilityState === "visible" && load(), 15000);
