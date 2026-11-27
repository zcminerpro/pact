// PACT core: Seaport 1.6 deals on Robinhood Chain. Runs in browsers and Node 20+, no dependencies.
const S = globalThis.crypto.subtle;
const enc = new TextEncoder(), dec = new TextDecoder();
// ---------- bytes ----------
export const utf8 = s => enc.encode(s);
export const fromUtf8 = b => dec.decode(b);
export const rand = n => globalThis.crypto.getRandomValues(new Uint8Array(n));
export function b64(u) { u = new Uint8Array(u); let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); }
export function unb64(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
export const hex = u => [...new Uint8Array(u)].map(x => x.toString(16).padStart(2, "0")).join("");
export function unhex(h) { h = h.replace(/^0x/, ""); if (h.length % 2) h = "0" + h; const u = new Uint8Array(h.length / 2); for (let i = 0; i < u.length; i++) u[i] = parseInt(h.substr(i * 2, 2), 16); return u; }
export function concat(...a) { const n = a.reduce((s, x) => s + x.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; }
export async function sha256(u) { return new Uint8Array(await S.digest("SHA-256", u)); }

// ---------- keccak-256 ----------
const M64 = (1n << 64n) - 1n, ROT = new Array(25).fill(0), RC = [];
{
  let x = 1, y = 0;
  for (let t = 0; t < 24; t++) { ROT[x + 5 * y] = ((t + 1) * (t + 2) / 2) % 64; [x, y] = [y, (2 * x + 3 * y) % 5]; }
  const bit = t => { let R = 1; for (let i = 0; i < t % 255; i++) { R <<= 1; if (R & 0x100) R ^= 0x171; } return R & 1; };
  for (let i = 0; i < 24; i++) { let c = 0n; for (let j = 0; j < 7; j++) if (bit(j + 7 * i)) c |= 1n << BigInt((1 << j) - 1); RC.push(c); }
}
const rotl = (v, n) => n ? ((v << BigInt(n)) | (v >> BigInt(64 - n))) & M64 : v;
function keccakF(s) {
  const C = new Array(5), B = new Array(25);
  for (let r = 0; r < 24; r++) {
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[x + y] ^= D; }
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let y = 0; y < 25; y += 5) for (let x = 0; x < 5; x++) s[x + y] = B[x + y] ^ ((~B[(x + 1) % 5 + y] & M64) & B[(x + 2) % 5 + y]);
    s[0] ^= RC[r];
  }
}
export function keccak256(data) {
  if (typeof data === "string") data = utf8(data);
  const rate = 136, padded = new Uint8Array(Math.floor(data.length / rate) * rate + rate);
  padded.set(data); padded[data.length] ^= 0x01; padded[padded.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let o = 0; o < padded.length; o += rate) {
    for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(padded[o + i * 8 + b]); s[i] ^= v; }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) { let v = s[i]; for (let b = 0; b < 8; b++) { out[i * 8 + b] = Number(v & 0xffn); v >>= 8n; } }
  return out;
}

// ---------- secp256k1 (only what wallet-signature recovery needs) ----------
const P = 2n ** 256n - 2n ** 32n - 977n;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => ((a % m) + m) % m;
function inv(a, m) { let [r0, r1, s0, s1] = [mod(a, m), m, 1n, 0n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return mod(s0, m); }
function powmod(b, e, m) { let r = 1n; b = mod(b, m); while (e) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
// Jacobian coordinates
function jdbl([X, Y, Z]) { if (!Y) return [0n, 1n, 0n]; const A = X * X % P, B = Y * Y % P, C = B * B % P, D = mod(2n * (mod((X + B) ** 2n - A - C, P)), P), E = 3n * A % P, F = E * E % P; const X3 = mod(F - 2n * D, P); return [X3, mod(E * (D - X3) - 8n * C, P), 2n * Y * Z % P]; }
function jadd(p, q) {
  if (!p[2]) return q; if (!q[2]) return p;
  const [X1, Y1, Z1] = p, [X2, Y2, Z2] = q, Z1Z1 = Z1 * Z1 % P, Z2Z2 = Z2 * Z2 % P;
  const U1 = X1 * Z2Z2 % P, U2 = X2 * Z1Z1 % P, S1 = Y1 * Z2 % P * Z2Z2 % P, S2 = Y2 * Z1 % P * Z1Z1 % P;
  if (U1 === U2) return S1 === S2 ? jdbl(p) : [0n, 1n, 0n];
  const H = mod(U2 - U1, P), R = mod(S2 - S1, P), HH = H * H % P, HHH = H * HH % P, V = U1 * HH % P;
  const X3 = mod(R * R - HHH - 2n * V, P);
  return [X3, mod(R * (V - X3) - S1 * HHH, P), Z1 * Z2 % P * H % P];
}
function jmul(pt, k) { let r = [0n, 1n, 0n], a = [pt[0], pt[1], 1n]; while (k) { if (k & 1n) r = jadd(r, a); a = jdbl(a); k >>= 1n; } return r; }
function toAffine([X, Y, Z]) { if (!Z) return null; const zi = inv(Z, P), z2 = zi * zi % P; return [X * z2 % P, Y * z2 % P * zi % P]; }
const big = u => BigInt("0x" + (hex(u) || "0"));
const be32 = n => unhex(n.toString(16).padStart(64, "0"));
export function pubToAddress([x, y]) { return "0x" + hex(keccak256(concat(be32(x), be32(y))).subarray(12)); }
export function privToAddress(d) { return pubToAddress(toAffine(jmul(G, typeof d === "bigint" ? d : big(d)))); }
export function personalHash(msg) { const m = typeof msg === "string" ? utf8(msg) : msg; return keccak256(concat(utf8("\x19Ethereum Signed Message:\n" + m.length), m)); }
// Returns the lower-case 0x address that produced an Ethereum personal_sign signature, or null.
export function recoverAddress(msg, sigHex) {
  try {
    const sig = unhex(sigHex); if (sig.length !== 65) return null;
    const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32, 64)); let v = sig[64]; if (v >= 27) v -= 27;
    if (v > 1 || !r || r >= N || !s || s >= N) return null;
    const e = big(personalHash(msg)) % N, x = r;
    let y = powmod((x * x % P * x + 7n) % P, (P + 1n) / 4n, P);
    if ((y * y - (x * x * x + 7n)) % P !== 0n) return null;
    if (Number(y & 1n) !== v) y = P - y;
    const ri = inv(r, N), Q = toAffine(jadd(jmul([x, y], s * ri % N), jmul(G, mod(-e * ri, N))));
    return Q ? pubToAddress(Q) : null;
  } catch { return null; }
}

// ---------- raw-digest ECDSA (wallet signatures over EIP-712 digests) ----------
export function recoverDigest(digest, sigHex) {
  try {
    const sig = unhex(sigHex); if (sig.length !== 65) return null;
    const r = big(sig.subarray(0, 32)), s = big(sig.subarray(32, 64)); let v = sig[64]; if (v >= 27) v -= 27;
    if (v > 1 || !r || r >= N || !s || s >= N) return null;
    const e = big(digest) % N; let y = powmod((r * r % P * r + 7n) % P, (P + 1n) / 4n, P);
    if (Number(y & 1n) !== v) y = P - y;
    const ri = inv(r, N), Q = toAffine(jadd(jmul([r, y], s * ri % N), jmul(G, mod(-e * ri, N))));
    return Q ? pubToAddress(Q) : null;
  } catch { return null; }
}
// Test helper only: sign a digest with a private key (random nonce, low-s).
export function signDigest(d, digest) {
  d = BigInt(d); const e = big(digest) % N;
  for (;;) {
    const k = big(rand(32)) % N; if (!k) continue;
    const R = toAffine(jmul(G, k)); const r = R[0] % N; if (!r) continue;
    let s = inv(k, N) * (e + r * d) % N; if (!s) continue;
    let v = Number(R[1] & 1n); if (s > N / 2n) { s = N - s; v ^= 1; }
    return "0x" + hex(be32(r)) + hex(be32(s)) + (27 + v).toString(16);
  }
}

// ---------- ABI encoding ----------
function parseType(t) {
  t = t.trim();
  if (t.endsWith("[]")) return { kind: "array", of: parseType(t.slice(0, -2)) };
  if (t.startsWith("(")) {
    const inner = t.slice(1, -1), parts = []; let depth = 0, cur = "";
    for (const ch of inner) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && !depth) { parts.push(cur); cur = ""; } else cur += ch; }
    if (cur) parts.push(cur);
    return { kind: "tuple", items: parts.map(parseType) };
  }
  return { kind: t };
}
const isDyn = t => t.kind === "bytes" || t.kind === "string" || t.kind === "array" || (t.kind === "tuple" && t.items.some(isDyn));
const word = n => BigInt.asUintN(256, BigInt(n)).toString(16).padStart(64, "0");
function encodeOne(t, v) {
  switch (t.kind) {
    case "address": return v.toLowerCase().replace(/^0x/, "").padStart(64, "0");
    case "bool": return word(v ? 1 : 0);
    case "bytes32": return v.replace(/^0x/, "").padEnd(64, "0");
    case "bytes": { const h = v.replace(/^0x/, ""); return word(h.length / 2) + h.padEnd(Math.ceil(h.length / 64) * 64, "0"); }
    case "array": return word(v.length) + encodeSeq(v.map(() => t.of), v);
    case "tuple": return encodeSeq(t.items, v);
    default: if (/^u?int\d*$/.test(t.kind)) return word(v); throw new Error("abi type " + t.kind);
  }
}
function encodeSeq(types, vals) {
  let head = "", tail = ""; const headLen = types.length * 32;
  types.forEach((t, i) => {
    const enc = encodeOne(t, vals[i]);
    if (isDyn(t)) { head += word(headLen + tail.length / 2); tail += enc; } else head += enc;
  });
  return head + tail;
}
export const selector = sig => "0x" + hex(keccak256(sig).subarray(0, 4));
export function abiCall(sig, ...args) {
  const types = parseType(sig.slice(sig.indexOf("("))).items;
  return selector(sig) + encodeSeq(types, args);
}
export const words = h => (h || "0x").slice(2).match(/.{64}/g)?.map(w => BigInt("0x" + w)) || [];

// ---------- Seaport 1.6 ----------
export const SEAPORT = "0x0000000000000068F116a894984e2DB1123eB395";
export const CHAIN_ID = 4663;
export const ZERO = "0x0000000000000000000000000000000000000000";
export const ZERO32 = "0x" + "0".repeat(64);
const OFFER_T = "OfferItem(uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount)";
const CONS_T = "ConsiderationItem(uint8 itemType,address token,uint256 identifierOrCriteria,uint256 startAmount,uint256 endAmount,address recipient)";
const ORDER_T = "OrderComponents(address offerer,address zone,OfferItem[] offer,ConsiderationItem[] consideration,uint8 orderType,uint256 startTime,uint256 endTime,bytes32 zoneHash,uint256 salt,bytes32 conduitKey,uint256 counter)";
const kh = s => keccak256(s);
const TH = { offer: kh(OFFER_T), cons: kh(CONS_T), order: kh(ORDER_T + CONS_T + OFFER_T), domain: kh("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)") };
const w32 = n => unhex(word(n)), a32 = a => unhex(a.toLowerCase().replace(/^0x/, "").padStart(64, "0")), b32 = h => unhex(h.replace(/^0x/, "").padEnd(64, "0"));
export const DOMAIN_SEPARATOR = kh(concat(TH.domain, kh("Seaport"), kh("1.6"), w32(CHAIN_ID), a32(SEAPORT)));
const offerHash = i => kh(concat(TH.offer, w32(i.itemType), a32(i.token), w32(i.identifierOrCriteria), w32(i.startAmount), w32(i.endAmount)));
const consHash = i => kh(concat(TH.cons, w32(i.itemType), a32(i.token), w32(i.identifierOrCriteria), w32(i.startAmount), w32(i.endAmount), a32(i.recipient)));
export function orderHash(o) {
  return "0x" + hex(kh(concat(TH.order, a32(o.offerer), a32(o.zone), kh(concat(...o.offer.map(offerHash))), kh(concat(...o.consideration.map(consHash))),
    w32(o.orderType), w32(o.startTime), w32(o.endTime), b32(o.zoneHash), w32(o.salt), b32(o.conduitKey), w32(o.counter))));
}
export const orderDigest = o => kh(concat(unhex("1901"), DOMAIN_SEPARATOR, unhex(orderHash(o))));

// Build an open order: maker gives one ERC-20, receives ETH (native) or another ERC-20, optional fee from what the maker receives.
export function buildOrder({ maker, giveToken, giveAmount, getToken, getAmount, feeBps = 0, feeTo = ZERO, endTime, counter }) {
  getAmount = BigInt(getAmount); giveAmount = BigInt(giveAmount);
  const fee = feeBps && feeTo !== ZERO ? getAmount * BigInt(feeBps) / 10000n : 0n;
  const getType = getToken ? 1 : 0, getAddr = getToken || ZERO;
  const consideration = [{ itemType: getType, token: getAddr, identifierOrCriteria: "0", startAmount: String(getAmount - fee), endAmount: String(getAmount - fee), recipient: maker.toLowerCase() }];
  if (fee) consideration.push({ itemType: getType, token: getAddr, identifierOrCriteria: "0", startAmount: String(fee), endAmount: String(fee), recipient: feeTo.toLowerCase() });
  return {
    offerer: maker.toLowerCase(), zone: ZERO,
    offer: [{ itemType: 1, token: giveToken.toLowerCase(), identifierOrCriteria: "0", startAmount: String(giveAmount), endAmount: String(giveAmount) }],
    consideration, orderType: 0, startTime: String(Math.floor(Date.now() / 1000) - 60), endTime: String(endTime),
    zoneHash: ZERO32, salt: BigInt("0x" + hex(rand(16))).toString(), conduitKey: ZERO32, counter: String(counter),
  };
}
export function typedData(o) {
  return {
    types: {
      EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
      OrderComponents: ORDER_T.slice(16, -1).split(",").map(x => { const [type, name] = x.split(" "); return { name, type }; }),
      OfferItem: OFFER_T.slice(10, -1).split(",").map(x => { const [type, name] = x.split(" "); return { name, type }; }),
      ConsiderationItem: CONS_T.slice(18, -1).split(",").map(x => { const [type, name] = x.split(" "); return { name, type }; }),
    },
    primaryType: "OrderComponents",
    domain: { name: "Seaport", version: "1.6", chainId: CHAIN_ID, verifyingContract: SEAPORT },
    message: o,
  };
}
const OFFER_TUPLE = "(uint8,address,uint256,uint256,uint256)", CONS_TUPLE = "(uint8,address,uint256,uint256,uint256,address)";
const COMPONENTS = `(address,address,${OFFER_TUPLE}[],${CONS_TUPLE}[],uint8,uint256,uint256,bytes32,uint256,bytes32,uint256)`;
const PARAMS = COMPONENTS; // OrderParameters has the same shape, with totalOriginalConsiderationItems in place of counter
const offerVals = o => o.offer.map(i => [i.itemType, i.token, i.identifierOrCriteria, i.startAmount, i.endAmount]);
const consVals = o => o.consideration.map(i => [i.itemType, i.token, i.identifierOrCriteria, i.startAmount, i.endAmount, i.recipient]);
const compVals = (o, last) => [o.offerer, o.zone, offerVals(o), consVals(o), o.orderType, o.startTime, o.endTime, o.zoneHash, o.salt, o.conduitKey, last];
export const callGetOrderHash = o => abiCall(`getOrderHash(${COMPONENTS})`, compVals(o, o.counter));
export const callGetCounter = a => abiCall("getCounter(address)", a);
export const callStatus = h => abiCall("getOrderStatus(bytes32)", h);
export const callFulfill = (o, sig) => abiCall(`fulfillOrder((${PARAMS},bytes),bytes32)`, [compVals(o, o.consideration.length), sig], ZERO32);
export const callCancel = o => abiCall(`cancel(${COMPONENTS}[])`, [compVals(o, o.counter)]);
export const ethValue = o => o.consideration.filter(i => i.itemType === 0).reduce((s, i) => s + BigInt(i.startAmount), 0n);
export const callApprove = (spender, amt) => abiCall("approve(address,uint256)", spender, amt);
export const callAllowance = (owner, spender) => abiCall("allowance(address,uint256)".replace("uint256", "address"), owner, spender);
export const callBalance = a => abiCall("balanceOf(address)", a);
export const MAX = (1n << 256n) - 1n;

// ---------- amounts and plain-words parsing ----------
export function toUnits(str, dec = 18) {
  let s = String(str).trim().toLowerCase().replace(/,/g, ""); let mul = 1n;
  const m = s.match(/^([\d.]+)\s*([kmb])?$/); if (!m) throw new Error("Amount must be a number like 5000000, 5M or 0.4");
  if (m[2]) mul = { k: 1000n, m: 1000000n, b: 1000000000n }[m[2]];
  const [i, f = ""] = m[1].split("."); if (f.length > dec) throw new Error("Too many decimals");
  return (BigInt(i || "0") * 10n ** BigInt(dec) + BigInt((f + "0".repeat(dec)).slice(0, dec) || "0")) * mul;
}
export function fromUnits(v, dec = 18, max = 4) {
  v = BigInt(v); const neg = v < 0n; if (neg) v = -v; const base = 10n ** BigInt(dec), i = v / base, f = v % base;
  const units = [[1000000000n, "B"], [1000000n, "M"], [1000n, "K"]];
  for (const [u, l] of units) if (i >= u) { const x = Number(v * 100n / (u * base)) / 100; return (neg ? "-" : "") + x.toLocaleString("en", { maximumFractionDigits: 2 }) + l; }
  let fs = f.toString().padStart(dec, "0").slice(0, max).replace(/0+$/, "");
  return (neg ? "-" : "") + i.toLocaleString("en") + (fs ? "." + fs : "");
}
// "sell 5M FROG for 0.4 ETH", "swap 5m $frog for 2m dog", "5M FROG for 0.4 eth"
export function parseDeal(text) {
  const t = text.trim().replace(/\$/g, "").replace(/\s+/g, " ");
  const m = t.match(/^(sell|swap|trade|give|wts)?\s*([\d.,]+\s*[kmb]?)\s+(\S+)\s+(?:for|->|=>|to|at)\s+([\d.,]+\s*[kmb]?)\s+(\S+)$/i);
  if (!m) return null;
  return { giveAmount: m[2].replace(/\s/g, ""), give: m[3], getAmount: m[4].replace(/\s/g, ""), get: m[5] };
}
