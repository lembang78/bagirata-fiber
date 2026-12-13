# BagiRata — split bills in seconds on Fiber

*BagiRata* (from Indonesian *patungan*, splitting a bill together) turns any
shared bill into small Fiber Network payments. The organizer creates a split,
shares one link, and watches each participant's exact share land in real time
until the bill is **PAID IN FULL**.

Built solo for the Fiber Network "Show Me the Use Case" product hackathon.

## Who it's for
Roommates, remote teams, gaming clans and diaspora families who split small
amounts often — exactly where bank transfers and cards are too slow, too
expensive, or impossible across borders. Fiber's instant, low-fee payment
channels make a 1-CKB share as easy as a 100-CKB one.

## How it works
1. Organizer enters a title, total (CKB) and participant names.
2. The backend asks the organizer's Fiber node for one **real Fiber invoice
   per participant** (`new_invoice`, currency `Fibt`, testnet).
3. Each participant pays their invoice from any Fiber wallet; the page polls
   the organizer node (`get_invoice`) and fills the progress bar as shares
   flip to **Paid**.
4. Splits are shareable: `/?split=<id>` loads a live split for everyone.

## Run it
Prerequisites: two Fiber nodes (fnn v0.10.1) on testnet with a ready channel
between them — see `../killer-test/VERDICT.md` for the exact node setup used
here, including the VM proxy workaround. Then:

```bash
cd app
node server.js            # http://127.0.0.1:8791
# env overrides: PORT, ORGANIZER_RPC (default http://127.0.0.1:8227),
#                PAYER_RPC     (default http://127.0.0.1:8327)
```

No dependencies — Node.js standard library only. Splits persist in
`data.json`.

API: `GET /api/health` · `POST /api/splits` · `GET /api/splits/:id` ·
`POST /api/splits/:id/demo-pay`.

## Honest scope (what's real, what's demo)
- **Real:** every invoice, payment, channel and status in this app is a real
  Fiber **testnet** (Pudge) payment between two fnn v0.10.1 nodes we run.
  Verified end-to-end 13 Dec 2026: a 3-person, 3 CKB split paid share by
  share (33% → 67% → 100%, all invoices `Paid`) — see `evidence/e2e.log`
  and `evidence/ui-paid-100.png`.
- **Demo:** the "Pay next share" button pays from a demo wallet node we run,
  standing in for each participant's own wallet (labelled in the UI).
  Participants with a real Fiber wallet can instead copy their invoice and
  pay it themselves; the progress bar updates the same way.
- **Testnet only:** no real funds anywhere. Amounts are shown in CKB;
  fiat/stablecoin pricing is future work.

## What's Next
- **Hosted public demo** with the organizer node behind it, so judges and
  users can create splits from the browser.
- **Participant wallets without a node:** integrate the Fiber Hosted LSP /
  wallet SDK so each participant pays from their phone, no node required.
- **Stablecoin shares:** price splits in a stablecoin over Fiber (RGB++
  assets) so "Rp50.000 each" stays Rp50.000.
- **Reminders & receipts:** nudge the last unpaid friend, export a settled
  receipt for the group chat.
- **Recurring splits:** rent, subscriptions and arisan (rotating savings)
  on a schedule.
