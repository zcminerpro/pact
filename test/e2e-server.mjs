// Test server: same as server.mjs, plus a fake chain shared by the page and the board.
globalThis.__PACT_MEMORY__ = true;
import * as P from "../site/pact-core.js";
const st = { allowance: {}, filled: {}, cancelled: false, lastId: null, txs: {} };
const enc = s => "0x" + "20".padStart(64, "0") + s.length.toString(16).padStart(64, "0") + Buffer.from(s).toString("hex").padEnd(64, "0");
const w = n => "0x" + BigInt(n).toString(16).padStart(64, "0");
const SEL = n => P.selector(n);
globalThis.__PACT_RPC__ = async (m, p) => {
  if (m === "eth_blockNumber") return "0x7700000";
  if (m === "eth_getBalance") return w(10n ** 21n);
  if (m === "eth_getLogs") return [];
  if (m === "eth_chainId") return "0x1237";
  if (m === "eth_getTransactionReceipt") { const t = st.txs[p[0]]; return t ? { status: "0x1", from: t.from, logs: t.id ? [{ address: P.SEAPORT, data: t.id + "00".repeat(32) }] : [] } : null; }
  if (m === "test_send") {
    const { from, to, data } = p[0], hash = "0x" + P.hex(P.rand(32));
    if (data.startsWith(SEL("approve(address,uint256)"))) st.allowance[to.toLowerCase() + from] = true;
    if (data.startsWith(SEL("fulfillOrder(((address,address,(uint8,address,uint256,uint256,uint256)[],(uint8,address,uint256,uint256,uint256,address)[],uint8,uint256,uint256,bytes32,uint256,bytes32,uint256),bytes),bytes32)"))) { st.filled[p[1]] = true; st.txs[hash] = { from, id: p[1] }; return hash; }
    if (data.startsWith("0xfd9f1e10")) st.cancelled = true;
    st.txs[hash] = { from }; return hash;
  }
  if (m !== "eth_call") throw new Error("mock: " + m);
  const { to, data, from } = p[0], d = data.slice(0, 10);
  if (d === "0x95d89b41") return enc(to.toLowerCase().endsWith("aa") ? "DOG" : "FROG");
  if (d === "0x06fdde03") return enc("Frog Coin");
  if (d === "0x313ce567") return w(18);
  if (d === SEL("balanceOf(address)")) return w(10n ** 30n);
  if (d === SEL("allowance(address,address)")) { const owner = "0x" + data.slice(34, 74); return st.allowance[to.toLowerCase() + owner] ? w(P.MAX) : w(0); }
  if (d === SEL("getCounter(address)")) return w(0);
  if (d === SEL("getOrderStatus(bytes32)")) { const id = "0x" + data.slice(10, 74); return "0x" + [st.filled[id] ? 1 : 0, st.cancelled ? 1 : 0, st.filled[id] ? 1 : 0, st.filled[id] ? 1 : 0].map(x => w(x).slice(2)).join(""); }
  if (d.startsWith("0xb3a34c4c")) return w(1);
  throw new Error("mock call " + d);
};
globalThis.__PACT_TEST_HANDLER__ = async (req, res) => {
  if (req.url !== "/__rpc") return false;
  const chunks = []; for await (const c of req) chunks.push(c); const j = JSON.parse(Buffer.concat(chunks));
  let out; try { out = { jsonrpc: "2.0", id: j.id, result: await globalThis.__PACT_RPC__(j.method, j.params) }; } catch (e) { out = { jsonrpc: "2.0", id: j.id, error: { message: e.message } }; }
  res.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); res.end(JSON.stringify(out)); return true;
};
await import("./server.mjs");
