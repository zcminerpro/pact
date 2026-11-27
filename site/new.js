import { CONFIG } from "./config.js";
import * as P from "./pact-core.js";
import { $, el, api, toast, short, why, wireChrome, wireWallet, connect, ensureChain, findToken, balanceOf, allowance, sendTx, waitTx, eth, ethCall } from "./chain.js";
import { pactCard } from "./card.js";
wireChrome();
let me = null;
wireWallet(a => { me = a; loadMine(); });

const state = { give: null, get: { token: null, sym: "ETH", dec: 18 } };
const FEE_BPS = CONFIG.FEE_TO ? CONFIG.FEE_BPS : 0;
$("#feeLine").textContent = FEE_BPS ? `PACT keeps ${FEE_BPS / 100}% of what you receive when the deal is taken. Making a deal is free.` : "Making a deal is free. You pay gas once, to let Seaport move this coin.";

// plain words -> fields
$("#words").addEventListener("input", () => {
  const v = $("#words").value.trim(); $("#wordsErr").textContent = "";
  if (!v) return; const p = P.parseDeal(v);
  if (!p) { $("#wordsErr").textContent = 'Try: "sell 5M FROG for 0.4 ETH" or "swap 1M FROG for 2M DOG".'; return; }
  $("#giveAmt").value = p.giveAmount; $("#giveTok").value = p.give; $("#getAmt").value = p.getAmount; $("#getTok").value = p.get;
  resolve("give"); resolve("get");
});
let timers = {};
for (const side of ["give", "get"]) {
  $(`#${side}Tok`).addEventListener("input", () => { clearTimeout(timers[side]); timers[side] = setTimeout(() => resolve(side), 450); });
  $(`#${side}Amt`).addEventListener("input", preview);
}
async function resolve(side) {
  const q = $(`#${side}Tok`).value.trim(), res = $(`#${side}Res`);
  state[side] = null; res.className = "tokres"; preview();
  if (!q) { res.textContent = ""; return; }
  if (side === "give" && /^eth$/i.test(q)) { res.textContent = "Offering ETH is not supported yet. Put the coin you sell here and ETH on the other side."; return; }
  res.textContent = q.startsWith("0x") ? "Reading the coin..." : "Looking through recent Pons launches...";
  try {
    const t = await findToken(q); if ($(`#${side}Tok`).value.trim() !== q) return;
    state[side] = t; res.className = "tokres ok";
    res.textContent = t.token ? `$${t.sym}, ${t.name}, ${short(t.token)}${t.more ? `. ${t.more} other coins use this name, paste the address to be sure.` : ""}` : "ETH, paid in the same transaction";
  } catch (e) { res.textContent = e.message; }
  preview();
}
function terms() {
  const g = state.give, t = state.get;
  if (!g || !t) throw new Error("Pick both coins first.");
  if (t.token && t.token === g.token) throw new Error("Pick two different coins.");
  const giveAmount = P.toUnits($("#giveAmt").value || "0", g.dec), getAmount = P.toUnits($("#getAmt").value || "0", t.dec);
  if (!giveAmount || !getAmount) throw new Error("Enter both amounts.");
  return { g, t, giveAmount, getAmount, hours: Number($("#exp").value), note: $("#note").value.trim() };
}
function preview() {
  let d;
  try { const x = terms(); d = { give: { ...x.g, amount: x.giveAmount }, get: { ...x.t, amount: x.getAmount }, maker: me || "0x0000000000000000000000000000000000000000", status: "draft", note: x.note }; }
  catch { d = { give: { sym: state.give?.sym || "COIN", dec: 0, amount: 0 }, get: { token: state.get?.token, sym: state.get?.sym || "ETH", dec: 0, amount: 0 }, maker: me || "", status: "draft" }; }
  $("#preview").replaceChildren(pactCard(d));
}
$("#note").addEventListener("input", preview); preview();

const step = (s, cls) => document.querySelector(`.st[data-s="${s}"]`).className = "st " + cls;
$("#go").onclick = async () => {
  const err = $("#goErr"), btn = $("#go"); err.textContent = ""; btn.disabled = true;
  try {
    const x = terms();
    step("connect", "on"); me = await connect(); await ensureChain(); step("connect", "done");
    const bal = await balanceOf(x.g.token, me);
    if (bal < x.giveAmount) throw new Error(`Your wallet holds ${P.fromUnits(bal, x.g.dec)} $${x.g.sym}, less than the deal.`);
    step("approve", "on");
    if (await allowance(x.g.token, me) < x.giveAmount) {
      btn.textContent = "Approve in your wallet...";
      await waitTx(await sendTx(me, x.g.token, P.callApprove(P.SEAPORT, x.giveAmount)));
    }
    step("approve", "done"); step("sign", "on"); btn.textContent = "Sign in your wallet...";
    const counter = P.words(await ethCall(P.SEAPORT, P.callGetCounter(me)))[0];
    const order = P.buildOrder({ maker: me, giveToken: x.g.token, giveAmount: x.giveAmount, getToken: x.t.token, getAmount: x.getAmount, feeBps: FEE_BPS, feeTo: CONFIG.FEE_TO || P.ZERO, endTime: Math.floor(Date.now() / 1000) + x.hours * 3600, counter });
    const sig = await eth().request({ method: "eth_signTypedData_v4", params: [me, JSON.stringify(P.typedData(order))] });
    if (P.recoverDigest(P.orderDigest(order), sig) !== me) throw new Error("The wallet signed something different. Try another wallet.");
    const { id } = await api("deals", { order, sig, note: x.note });
    step("sign", "done");
    const link = `${location.origin}/d/${id}`;
    $("#share").hidden = false; $("#shareLink").textContent = link; $("#openDeal").href = "/d/" + id;
    const text = `New PACT: ${$("#giveAmt").value} $${x.g.sym} for ${$("#getAmt").value} ${x.t.token ? "$" + x.t.sym : "ETH"}. Take it here:`;
    $("#postX").href = "https://x.com/intent/post?text=" + encodeURIComponent(text) + "&url=" + encodeURIComponent(link);
    $("#copyLink").onclick = () => navigator.clipboard.writeText(link).then(() => toast("Link copied"));
    $("#share").scrollIntoView({ behavior: "smooth", block: "center" });
    loadMine();
  } catch (e) { err.textContent = why(e); document.querySelectorAll(".st.on").forEach(s => s.className = "st"); }
  btn.disabled = false; btn.textContent = "Make the deal";
};

async function loadMine() {
  if (!me) { $("#mineBox").hidden = true; return; }
  try {
    const { deals } = await api("deals?maker=" + me); $("#mineBox").hidden = !deals.length;
    $("#mine").replaceChildren(...deals.map(d => pactCard({ ...d, maker: d.order.offerer }, { mini: true, href: "/d/" + d.id })));
  } catch { }
}
