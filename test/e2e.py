from playwright.sync_api import sync_playwright
import json
B="http://127.0.0.1:8799"
KEY="0x" + format(424242424242, "x")
WALLET = """
(() => {
  const B = location.origin, KEYS = { maker: %s, taker: 777777777n };
  let who = localStorage.getItem('who') || 'maker';
  const rpc = (method, params) => fetch(B + '/__rpc', {method:'POST', body: JSON.stringify({jsonrpc:'2.0', id:1, method, params})}).then(r => r.json()).then(j => { if (j.error) throw new Error(j.error.message); return j.result; });
  window.ethereum = {
    async request({ method, params }) {
      const P = await import('/pact-core.js'), me = P.privToAddress(KEYS[who]);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [me];
      if (method === 'eth_chainId') return '0x1237';
      if (method === 'wallet_switchEthereumChain') return null;
      if (method === 'eth_signTypedData_v4') { const td = JSON.parse(params[1]); return P.signDigest(KEYS[who], P.orderDigest(td.message)); }
      if (method === 'eth_sendTransaction') { const id = (location.pathname.match(/0x[0-9a-f]{64}/) || [null])[0]; return rpc('test_send', [params[0], id]); }
      throw new Error('wallet mock: ' + method);
    }, on() {}
  };
})();
""" % "424242424242n"
with sync_playwright() as pw:
    br = pw.chromium.launch(); errs = []
    def page(who, w=1280, h=900):
        ctx = br.new_context(viewport={"width":w,"height":h}); ctx.add_init_script(f"localStorage.setItem('who','{who}');" + WALLET)
        def fwd(r):
            import urllib.request
            req = urllib.request.Request(B+"/__rpc", data=(r.request.post_data or "").encode(), method="POST")
            body = urllib.request.urlopen(req).read()
            r.fulfill(body=body, content_type="application/json", headers={"access-control-allow-origin":"*"})
        ctx.route("https://rpc.mainnet.chain.robinhood.com/**", fwd)
        p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e))); p.on("console", lambda m: m.type=="error" and errs.append(m.text)); return p
    m = page("maker")
    m.goto(B+"/"); m.wait_for_timeout(1200); m.screenshot(path="p-home.png", full_page=True)
    m.goto(B+"/new"); m.wait_for_timeout(500)
    m.fill("#words", "sell 5M 0x4b957f2adce17c1ef4bd78dff13d6f453cd1971a for 0.4 ETH"); m.wait_for_timeout(1500)
    print("giveRes:", m.inner_text("#giveRes"), "|", m.inner_text("#getRes"))
    m.fill("#note", "OTC for the community"); m.wait_for_timeout(300); m.screenshot(path="p-new.png")
    m.click("#go"); m.wait_for_timeout(3000)
    print("goErr:", m.inner_text("#goErr"), "share:", m.is_visible("#share"))
    link = m.inner_text("#shareLink"); print("link:", link)
    m.screenshot(path="p-new-done.png", full_page=True)
    t = page("taker")
    t.goto(link.replace("http://127.0.0.1:8799", B)); t.wait_for_timeout(1500)
    print("status:", t.inner_text("#status")); t.screenshot(path="p-deal.png")
    t.click("#accept"); t.wait_for_timeout(5000)
    print("after accept:", t.inner_text("#status"), "| err:", t.inner_text("#err")); t.screenshot(path="p-deal-sealed.png")
    m.goto(B+"/"); m.wait_for_timeout(1500); m.screenshot(path="p-home2.png", full_page=True)
    print("ticker:", m.inner_text("#ticker")[:120], "| stats:", m.inner_text("#stats").replace("\n"," "))
    ph = page("taker", 390, 844); ph.goto(B+"/"); ph.wait_for_timeout(1200); ph.screenshot(path="p-phone.png", full_page=True)
    print("phone overflow:", ph.evaluate("document.documentElement.scrollWidth-innerWidth"))
    ph.goto(link.replace("http://127.0.0.1:8799", B)); ph.wait_for_timeout(1200); ph.screenshot(path="p-phone-deal.png", full_page=True)
    print("phone deal overflow:", ph.evaluate("document.documentElement.scrollWidth-innerWidth"))
    print("errors:", errs); br.close()
