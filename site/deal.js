import { CONFIG } from "./config.js";
import * as P from "./pact-core.js";
import { $, el, api, toast, short, left, why, wireChrome, wireWallet, connect, ensureChain, balanceOf, allowance, sendTx, waitTx, rpc } from "./chain.js";
import { pactCard, sealTaker, amt } from "./card.js";
wireChrome();
const id = (location.pathname.match(/0x[0-9a-fA-F]{64}/) || new URLSearchParams(location.search).get("id")?.match(/0x[0-9a-fA-F]{64}/) || [""])[0].toLowerCase();
let deal = null, me = null, card = null;
wireWallet(a => { me = a; render(); });

const STATUS = { open: "Open. Waiting for a taker.", filled: "Sealed. This deal is done.", cancelled: "Cancelled by the maker.", expired: "Expired." };
function render() {
  if (!deal) return;
  const isMaker = me && me === deal.order.offerer, open = deal.status === "open";
  $("#status").textContent = STATUS[deal.status] || deal.status;
  const pay = deal.get, fee = deal.fee ? BigInt(deal.fee.amount) : 0n;
  const rows = [
    ["You pay", `${amt(pay.amount, pay.dec)} ${pay.token ? "$" + pay.sym : "ETH"}`],
    ["You get", `${amt(deal.give.amount, deal.give.dec)} $${deal.give.sym}`],
    ["Coin", el("a", { href: CONFIG.PONS + deal.give.token, target: "_blank", rel: "noopener", class: "mono" }, deal.give.token)],
    ...(pay.token ? [["Paid in", el("span", { class: "mono" }, pay.token)]] : []),
    ["Maker", el("a", { href: `${CONFIG.EXPLORER}/address/${deal.order.offerer}`, target: "_blank", rel: "noopener", class: "mono" }, short(deal.order.offerer))],
    ...(fee ? [["PACT fee", `${amt(fee, pay.dec)} ${pay.token ? "$" + pay.sym : "ETH"}, from the maker's side`]] : []),
    ["Time", open ? left(Number(deal.order.endTime) * 1000) : new Date((deal.closedAt || deal.created)).toLocaleString()],
    ...(deal.tx ? [["Transaction", el("a", { href: `${CONFIG.EXPLORER}/tx/${deal.tx}`, target: "_blank", rel: "noopener" }, "View on explorer")]] : []),
  ];
  $("#terms").replaceChildren(...rows.map(([k, v]) => el("div", {}, el("dt", {}, k), el("dd", {}, v))));
  $("#accept").hidden = !open || isMaker; $("#cancel").hidden = !open || !isMaker;
  $("#hint").textContent = open && !isMaker ? "Check the coin address above before you accept. Anyone can launch a coin with any name." : isMaker && open ? "This is your deal. Share the link, or cancel it on chain." : "";
}
async function load(tx) {
  try {
    const { deal: d } = tx !== undefined || (deal && deal.status === "open") ? await api(`deals/${id}/check`, tx ? { tx } : {}) : await api("deals/" + id);
    const changed = !deal || deal.status !== d.status; deal = d;
    if (changed && !(tx && d.status === "filled")) { card = pactCard({ ...d, maker: d.order.offerer }); $("#cardBox").replaceChildren(card); }
    document.title = `PACT: ${amt(d.give.amount, d.give.dec)} $${d.give.sym} for ${amt(d.get.amount, d.get.dec)} ${d.get.token ? "$" + d.get.sym : "ETH"}`;
    render(); return d;
  } catch (e) { $("#status").textContent = "Deal not found"; $("#err").textContent = e.message; }
}

$("#accept").onclick = async () => {
  const err = $("#err"), btn = $("#accept"); err.textContent = ""; btn.disabled = true;
  try {
    me = await connect(); await ensureChain(); render();
    if (me === deal.order.offerer) throw new Error("This is your own deal.");
    const pay = deal.get, value = P.ethValue(deal.order), need = BigInt(pay.amount);
    const bal = await balanceOf(pay.token, me);
    if (bal < need + (pay.token ? 0n : 0n)) throw new Error(`You need ${amt(need, pay.dec)} ${pay.token ? "$" + pay.sym : "ETH"} for this deal, plus a little gas.`);
    if (pay.token && await allowance(pay.token, me) < need) {
      btn.textContent = `Approve $${pay.sym} in your wallet...`;
      await waitTx(await sendTx(me, pay.token, P.callApprove(P.SEAPORT, need)));
    }
    const data = P.callFulfill(deal.order, deal.sig);
    btn.textContent = "Checking the deal...";
    try { await rpc("eth_call", [{ from: me, to: P.SEAPORT, data, value: "0x" + value.toString(16) }, "latest"]); }
    catch (e) { throw new Error("This deal would fail right now: " + why(e)); }
    btn.textContent = "Confirm in your wallet...";
    const hash = await sendTx(me, P.SEAPORT, data, value);
    btn.textContent = "Sealing...";
    await waitTx(hash);
    sealTaker(card, me);
    await load(hash);
    toast("Pact sealed. The coins are in your wallet.");
  } catch (e) { err.textContent = why(e); }
  btn.disabled = false; btn.textContent = "Accept the deal";
};
$("#cancel").onclick = async () => {
  const err = $("#err"), btn = $("#cancel"); err.textContent = ""; btn.disabled = true;
  try {
    me = await connect(); await ensureChain();
    btn.textContent = "Confirm in your wallet...";
    await waitTx(await sendTx(me, P.SEAPORT, P.callCancel(deal.order)));
    await load(); toast("Deal cancelled on chain.");
  } catch (e) { err.textContent = why(e); }
  btn.disabled = false; btn.textContent = "Cancel my deal";
};
$("#copy").onclick = () => navigator.clipboard.writeText(location.href).then(() => toast("Link copied"));

if (!id) { $("#status").textContent = "Deal not found"; } else { load(); setInterval(() => document.visibilityState === "visible" && deal?.status === "open" && load(), 10000); }
