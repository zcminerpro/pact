// Builds a signed Seaport order and the eth_call payloads to simulate it on the real chain.
import * as P from "../site/pact-core.js";
const TOKEN = "0x4b957f2adce17c1ef4bd78dff13d6f453cd1971a";
const makerKey = 0xA11CEn * 7919n + 12345n, maker = P.privToAddress(makerKey);
const taker = "0x00000000000000000000000000000000000ba5e1", feeTo = "0x000000000000000000000000000000000000fee5";
const o = P.buildOrder({ maker, giveToken: TOKEN, giveAmount: P.toUnits("5M"), getToken: null, getAmount: P.toUnits("0.4"), feeBps: 50, feeTo, endTime: Math.floor(Date.now() / 1000) + 86400, counter: 0 });
const digest = P.orderDigest(o), sig = P.signDigest(makerKey, digest);
if (P.recoverDigest(digest, sig) !== maker) throw new Error("local sign/recover mismatch");
const slot = (addr, s) => "0x" + P.hex(P.keccak256(P.concat(P.unhex(addr.slice(2).padStart(64, "0")), P.unhex(s.toString(16).padStart(64, "0")))));
const slot2 = (a, b, s) => "0x" + P.hex(P.keccak256(P.concat(P.unhex(b.slice(2).padStart(64, "0")), P.unhex(slot(a, s).slice(2)))));
const out = {
  maker, taker, feeTo, token: TOKEN, orderHash: P.orderHash(o), domain: "0x" + P.hex(P.DOMAIN_SEPARATOR),
  getOrderHash: P.callGetOrderHash(o), fulfill: P.callFulfill(o, sig), value: "0x" + P.ethValue(o).toString(16),
  badFulfill: P.callFulfill({ ...o, offer: [{ ...o.offer[0], startAmount: String(P.toUnits("6M")), endAmount: String(P.toUnits("6M")) }] }, sig),
  balMaker: P.callBalance(maker), balTaker: P.callBalance(taker),
  slots: Object.fromEntries([0, 1, 2, 3, 4, 5, 51, 52].map(s => [s, { bal: slot(maker, s), allow: slot2(maker, P.SEAPORT, s) }])),
  status: P.callStatus(P.orderHash(o)), cancel: P.callCancel(o),
};
console.log(JSON.stringify(out));
