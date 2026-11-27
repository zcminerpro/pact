// PACT deal board. One Netlify Function serves /api/*. Storage: Netlify Blobs.
// The board only lists signed Seaport orders. It never holds funds or keys: deals settle
// directly between wallets on Robinhood Chain through Seaport 1.6.
import * as P from "../../site/pact-core.js";

const RPC = (typeof process !== "undefined" && process.env.PACT_RPC) || "https://rpc.mainnet.chain.robinhood.com";
const FEED_LEN = 60, MAX_LIST = 120;

let memory = null;
async function store(name) {
  if (globalThis.__PACT_MEMORY__) {
    memory ??= new Map(); if (!memory.has(name)) memory.set(name, new Map()); const m = memory.get(name);
    return {
      get: async k => m.has(k) ? structuredClone(m.get(k)) : null,
      setJSON: async (k, v) => { m.set(k, structuredClone(v)); },
      list: async ({ prefix = "" } = {}) => ({ blobs: [...m.keys()].filter(k => k.startsWith(prefix)).sort().map(key => ({ key })) }),
    };
  }
  const { getStore } = await import("@netlify/blobs");
  const s = getStore({ name, consistency: "strong" });
  return { get: k => s.get(k, { type: "json" }), setJSON: (k, v) => s.setJSON(k, v), list: o => s.list(o) };
}
const deals = () => store("pact-deals"), meta = () => store("pact-meta");
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "cache-control": "no-store" } });
const fail = (status, error) => json({ error }, status);

async function rpc(method, params) {
  if (globalThis.__PACT_RPC__) return globalThis.__PACT_RPC__(method, params);
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json(); if (j.error) throw new Error(j.error.message); return j.result;
}
const call = (to, data) => rpc("eth_call", [{ to, data }, "latest"]);
function decodeStr(h) {
  try {
    if (h && h.length === 66) return decodeURIComponent(h.slice(2).replace(/(00)+$/, "").replace(/(..)/g, "%$1"));
    const len = parseInt(h.slice(66, 130), 16); return decodeURIComponent(h.slice(130, 130 + len * 2).replace(/(..)/g, "%$1"));
  } catch { return ""; }
}
const clean = (s, n) => String(s || "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, n);
async function tokenInfo(addr) {
  const m = await meta(), k = "tok/" + addr, c = await m.get(k); if (c) return c;
  const [sym, dec, name] = await Promise.all([call(addr, "0x95d89b41"), call(addr, "0x313ce567"), call(addr, "0x06fdde03")]);
  const t = { sym: clean(decodeStr(sym), 16) || "TOKEN", dec: Number(BigInt(dec)), name: clean(decodeStr(name), 40) };
  if (!(t.dec >= 0 && t.dec <= 36)) throw new Error("not a token");
  await m.setJSON(k, t); return t;
}

const ADDR = /^0x[0-9a-f]{40}$/, H32 = /^0x[0-9a-f]{64}$/, UINT = /^\d{1,78}$/;
function checkShape(o) {
  if (!o || !ADDR.test(o.offerer) || o.zone !== P.ZERO || o.orderType !== 0 || o.zoneHash !== P.ZERO32 || o.conduitKey !== P.ZERO32) return "Order shape is not supported.";
  if (![o.startTime, o.endTime, o.salt, o.counter].every(v => UINT.test(String(v)))) return "Order numbers are malformed.";
  if (!Array.isArray(o.offer) || o.offer.length !== 1) return "A deal offers exactly one token.";
  const f = o.offer[0];
  if (f.itemType !== 1 || !ADDR.test(f.token) || f.identifierOrCriteria !== "0" || f.startAmount !== f.endAmount || !UINT.test(f.startAmount) || f.startAmount === "0") return "Offer item is not supported.";
  const c = o.consideration;
  if (!Array.isArray(c) || c.length < 1 || c.length > 2) return "A deal asks for one payment, plus an optional fee.";
  for (const i of c) if (![0, 1].includes(i.itemType) || i.identifierOrCriteria !== "0" || i.startAmount !== i.endAmount || !UINT.test(i.startAmount) || !ADDR.test(i.recipient) || !ADDR.test(i.token)) return "Payment item is not supported.";
  if (c[0].recipient !== o.offerer) return "Payment must go to the deal maker.";
  if (c[1] && (c[1].itemType !== c[0].itemType || c[1].token !== c[0].token)) return "Fee must be paid in the same asset.";
  if ((c[0].itemType === 0) !== (c[0].token === P.ZERO)) return "Payment asset is malformed.";
  if (c[0].token === f.token) return "A deal cannot swap a token for itself.";
  if (Number(o.endTime) * 1000 < Date.now() + 60e3) return "This deal has already expired.";
  if (Number(o.endTime) * 1000 > Date.now() + 31 * 864e5) return "Deals can last up to 30 days.";
  return null;
}

async function feedAdd(ev) {
  const m = await meta(), f = (await m.get("feed")) || { events: [], totals: { made: 0, filled: 0, volumeWei: "0" } };
  f.events.unshift(ev); f.events.length = Math.min(f.events.length, FEED_LEN);
  if (ev.kind === "made") f.totals.made++;
  if (ev.kind === "filled") { f.totals.filled++; if (ev.ethWei) f.totals.volumeWei = (BigInt(f.totals.volumeWei) + BigInt(ev.ethWei)).toString(); }
  await m.setJSON("feed", f);
}
const summary = d => ({ id: d.id, give: d.give, get: d.get, maker: d.order.offerer, deal: d.kind });

async function create(body) {
  const o = body && body.order, sig = String(body?.sig || "").toLowerCase();
  const bad = checkShape(o); if (bad) return fail(400, bad);
  if (!/^0x[0-9a-f]{130}$/.test(sig)) return fail(400, "Signature is malformed.");
  if (P.recoverDigest(P.orderDigest(o), sig) !== o.offerer) return fail(400, "Signature does not match the deal maker.");
  const id = P.orderHash(o), s = await deals();
  if (await s.get("d/" + id)) return json({ ok: true, id });
  let give, get;
  try {
    give = { token: o.offer[0].token, amount: o.offer[0].startAmount, ...(await tokenInfo(o.offer[0].token)) };
    const c0 = o.consideration[0], total = o.consideration.reduce((a, i) => a + BigInt(i.startAmount), 0n).toString();
    get = c0.itemType === 0 ? { token: null, amount: total, sym: "ETH", dec: 18, name: "Ether" } : { token: c0.token, amount: total, ...(await tokenInfo(c0.token)) };
  } catch { return fail(400, "Could not read one of the tokens on Robinhood Chain."); }
  const fee = o.consideration[1] ? { to: o.consideration[1].recipient, amount: o.consideration[1].startAmount } : null;
  const d = { id, order: o, sig, give, get, fee, note: clean(body.note, 140), created: Date.now(), status: "open", kind: get.token ? "swap" : "sell" };
  await s.setJSON("d/" + id, d);
  await feedAdd({ t: Date.now(), kind: "made", ...summary(d) });
  return json({ ok: true, id });
}

async function check(id, body) {
  const s = await deals(), d = await s.get("d/" + id); if (!d) return fail(404, "No deal with that id.");
  if (d.status !== "open") return json({ deal: d });
  const w = P.words(await call(P.SEAPORT, P.callStatus(id)));
  const cancelled = w[1] === 1n, filled = w[2] > 0n;
  if (!filled && !cancelled && Number(d.order.endTime) * 1000 < Date.now()) { d.status = "expired"; await s.setJSON("d/" + id, d); return json({ deal: d }); }
  if (!filled && !cancelled) {
    // a deal also dies if the maker bumped their Seaport counter
    const c = P.words(await call(P.SEAPORT, P.callGetCounter(d.order.offerer)))[0];
    if (c !== BigInt(d.order.counter)) { d.status = "cancelled"; await s.setJSON("d/" + id, d); }
    return json({ deal: d });
  }
  d.status = filled ? "filled" : "cancelled"; d.closedAt = Date.now();
  const tx = String(body?.tx || "").toLowerCase();
  if (filled && H32.test(tx)) {
    try {
      const rc = await rpc("eth_getTransactionReceipt", [tx]);
      const ok = rc && rc.logs.some(l => l.address.toLowerCase() === P.SEAPORT.toLowerCase() && l.data.toLowerCase().startsWith("0x" + id.slice(2)));
      if (ok) { d.tx = tx; d.taker = rc.from.toLowerCase(); }
    } catch { }
  }
  await s.setJSON("d/" + id, d);
  if (filled) await feedAdd({ t: Date.now(), kind: "filled", ...summary(d), taker: d.taker || null, ethWei: d.get.token ? null : d.get.amount });
  else await feedAdd({ t: Date.now(), kind: "cancelled", ...summary(d) });
  return json({ deal: d });
}

async function list(url) {
  const s = await deals(), { blobs } = await s.list({ prefix: "d/" });
  const all = (await Promise.all(blobs.slice(-400).map(b => s.get(b.key)))).filter(Boolean);
  const maker = (url.searchParams.get("maker") || "").toLowerCase(), status = url.searchParams.get("status") || "";
  let out = all.filter(d => (!maker || d.order.offerer === maker) && (!status || d.status === status));
  if (status === "open") out = out.filter(d => Number(d.order.endTime) * 1000 > Date.now());
  out.sort((a, b) => b.created - a.created);
  return json({ deals: out.slice(0, MAX_LIST) });
}

export default async (req) => {
  if (req.method === "OPTIONS") return json({});
  const url = new URL(req.url), path = url.pathname.replace(/^\/api\/?/, "").replace(/\/$/, "");
  try {
    if (req.method === "GET") {
      if (path === "deals") return list(url);
      if (path.startsWith("deals/")) { const d = await (await deals()).get("d/" + path.slice(6).toLowerCase()); return d ? json({ deal: d }) : fail(404, "No deal with that id."); }
      if (path === "feed") return json((await (await meta()).get("feed")) || { events: [], totals: { made: 0, filled: 0, volumeWei: "0" } });
      if (path === "health") return json({ ok: true });
      return fail(404, "Unknown endpoint.");
    }
    if (req.method !== "POST") return fail(405, "Use GET or POST.");
    const text = await req.text(); if (text.length > 20000) return fail(413, "Request is too large.");
    let body; try { body = JSON.parse(text); } catch { return fail(400, "Body must be JSON."); }
    if (path === "deals") return create(body);
    const m = path.match(/^deals\/(0x[0-9a-f]{64})\/check$/i);
    if (m) return check(m[1].toLowerCase(), body);
    return fail(404, "Unknown endpoint.");
  } catch (e) { console.error(e); return fail(500, "Board error. Try again in a moment."); }
};
export const config = { path: "/api/*" };
