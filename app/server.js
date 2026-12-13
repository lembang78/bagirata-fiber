// BagiRata v1 — split bills on Fiber Network (testnet).
// Node.js stdlib only. Talks JSON-RPC to two local fnn nodes:
//   organizer node (creates invoices)  default http://127.0.0.1:8227
//   demo payer node (pays invoices)    default http://127.0.0.1:8327
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 8791;
const ORGANIZER_RPC = process.env.ORGANIZER_RPC || 'http://127.0.0.1:8227';
const PAYER_RPC = process.env.PAYER_RPC || 'http://127.0.0.1:8327';
const SHANNONS_PER_CKB = 100000000n;
const DATA_FILE = path.join(__dirname, 'data.json');

let splits = {};
try { splits = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch {}
const save = () => fs.writeFileSync(DATA_FILE, JSON.stringify(splits, null, 2));

let rpcId = 0;
async function rpc(url, method, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
    signal: AbortSignal.timeout(20000),
  });
  const body = await res.json();
  if (body.error) throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return body.result;
}
const hex = (n) => '0x' + n.toString(16);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function refresh(split) {
  for (const p of split.participants) {
    if (p.status === 'Paid') continue;
    try {
      const inv = await rpc(ORGANIZER_RPC, 'get_invoice', [{ payment_hash: p.paymentHash }]);
      p.status = inv.status; // Open | Paid | Cancelled | Expired | Received
    } catch (e) { p.statusError = String(e.message || e); }
  }
  split.paidCount = split.participants.filter((p) => p.status === 'Paid').length;
  split.progress = Math.round((split.paidCount / split.participants.length) * 100);
  split.settled = split.paidCount === split.participants.length;
  save();
  return split;
}

const routes = {
  'GET /api/health': async () => {
    const [org, payer] = await Promise.all([
      rpc(ORGANIZER_RPC, 'node_info', []),
      rpc(PAYER_RPC, 'node_info', []),
    ]);
    return { ok: true, network: 'Fiber testnet (Pudge)', organizer: org.pubkey, demoPayer: payer.pubkey, version: org.version };
  },

  'POST /api/splits': async (body) => {
    const title = String(body.title || 'Split bill').slice(0, 80);
    const totalCkb = Number(body.totalCkb);
    const names = (Array.isArray(body.participants) && body.participants.length
      ? body.participants.map((n) => String(n).slice(0, 30))
      : Array.from({ length: Math.min(8, Math.max(2, Number(body.count) || 3)) }, (_, i) => `Friend ${i + 1}`));
    if (!(totalCkb > 0) || totalCkb > 1000) throw new Error('totalCkb must be 0-1000');
    if (names.length < 2 || names.length > 8) throw new Error('participants must be 2-8');

    const totalShannons = BigInt(Math.round(totalCkb * 1e8));
    const base = totalShannons / BigInt(names.length);
    const participants = [];
    for (let i = 0; i < names.length; i++) {
      const share = i === names.length - 1 ? totalShannons - base * BigInt(names.length - 1) : base;
      const inv = await rpc(ORGANIZER_RPC, 'new_invoice', [{
        amount: hex(share),
        currency: 'Fibt',
        description: `BagiRata: ${title} — ${names[i]}'s share`,
        expiry: '0xe10', // 3600s
      }]);
      participants.push({
        name: names[i],
        shareCkb: Number(share) / 1e8,
        invoice: inv.invoice_address,
        paymentHash: inv.invoice.data.payment_hash,
        status: 'Open',
      });
    }
    const split = {
      id: crypto.randomBytes(4).toString('hex'),
      title, totalCkb, participants,
      paidCount: 0, progress: 0, settled: false,
      createdAt: new Date().toISOString(),
    };
    splits[split.id] = split;
    save();
    return split;
  },
};

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const send = (code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(obj));
  };
  try {
    const m = url.pathname.match(/^\/api\/splits\/([a-f0-9]+)(\/demo-pay)?$/);
    if (m) {
      const split = splits[m[1]];
      if (!split) return send(404, { error: 'split not found' });
      if (req.method === 'GET' && !m[2]) return send(200, await refresh(split));
      if (req.method === 'POST' && m[2]) {
        await refresh(split);
        const next = split.participants.find((p) => p.status !== 'Paid');
        if (!next) return send(200, { ...split, note: 'already settled' });
        // DEMO ONLY (testnet): pay the next share from the demo payer node,
        // standing in for that participant's own Fiber wallet.
        const pay = await rpc(PAYER_RPC, 'send_payment', [{ invoice: next.invoice }]);
        next.paymentHashPaid = pay.payment_hash;
        for (let i = 0; i < 30; i++) {
          const st = await rpc(PAYER_RPC, 'get_payment', [{ payment_hash: pay.payment_hash }]);
          next.paymentStatus = st.status;
          if (st.status === 'Success' || st.status === 'Failed') {
            next.preimage = st.payment_preimage || null;
            next.feeShannons = st.fee;
            break;
          }
          await sleep(1000);
        }
        await refresh(split);
        return send(200, { ...split, justPaid: next.name });
      }
    }
    const key = `${req.method} ${url.pathname}`;
    if (routes[key]) {
      let body = {};
      if (req.method === 'POST') {
        const chunks = [];
        for await (const c of req) chunks.push(c);
        body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
      }
      return send(200, await routes[key](body));
    }
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
    }
    return send(404, { error: 'not found' });
  } catch (e) {
    return send(500, { error: String(e.message || e) });
  }
}

http.createServer(handle).listen(PORT, '127.0.0.1', () =>
  console.log(`BagiRata on http://127.0.0.1:${PORT} (organizer ${ORGANIZER_RPC}, demo payer ${PAYER_RPC})`));
