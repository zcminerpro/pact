# PACT

Peer-to-peer deals on Robinhood Chain. Write a deal in plain words, sign it, share the link. The other side presses Accept and both sides move in one transaction through Seaport 1.6, or nothing moves at all.

- `/` live board of open deals, recent fills, how it works
- `/new` make a deal ("sell 5M FROG for 0.4 ETH"), approve, sign, share
- `/d/<order hash>` the deal page: accept or cancel

## How it works

Deals are Seaport 1.6 orders (`0x0000000000000068F116a894984e2DB1123eB395`, already deployed on Robinhood Chain). The maker signs an EIP-712 order offering one ERC-20 for ETH or another ERC-20. The board (Netlify Function + Blobs) stores signed orders and checks their status on chain. It never holds funds or keys. An optional fee is a second consideration item paid from the maker's side (`FEE_BPS`, `FEE_TO` in `site/config.js`).

Verified on Robinhood Chain by simulation: order hash matches Seaport's `getOrderHash`, a signed order settles (taker pays ETH, receives tokens, fee split), and tampered orders, short payments and missing approvals revert.

## Develop

```
npm test        # board API tests with a mocked chain
npm run dev     # http://127.0.0.1:8788 (in-memory board, real chain)
```
