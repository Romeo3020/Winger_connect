# Winger Connect payment hold plan

Plan dated 17 December 2026. This is a copy of the plan Innocent approved before the phase 1 build.

> **Status in this repository.** Phase 1, the hold and release flow without real money, is the
> `claude/payment-hold-phase-1` branch (pull request 3). It also includes the fixes from the
> independent audit. Phases 2 to 4 have not started, and `PAYMENT_PROVIDER` stays `UNCONFIGURED`.
> When this plan describes "the code today", it means `main` before phase 1.

## Summary

Winger Connect collects the buyer's money into its own business account. It pays the Winger only
when the buyer confirms the right product arrived, or when a set number of days pass with no
complaint. If the buyer reports a fake or wrong product during that window, the money stays frozen
until an admin decides. Any refund goes back to the buyer's mobile money number.

This promise is what makes Winger Connect different from buying from a Winger on TikTok or
Instagram: the buyer never pays a stranger directly. In Tanzania, mobile money can't reserve money
on a buyer's wallet the way a card can. So Winger Connect holds the money itself and pays it out
later through the payment gateway's payout service.

Before phase 1, the code took payment and tracked delivery. It paid nobody and had no records for
holds, payouts or disputes. The plan adds them in four phases, and the first phase moves no real
money.

## Choices for Innocent

Eight choices shape the build. The plan uses the suggested default for each one. If Innocent
changes a choice, that means a setting or a small edit, not a redesign.

| # | Choice | Suggested default | Why this default |
|---|--------|-------------------|------------------|
| 1 | Who confirms the product arrived? | The buyer gives a 4-digit handover code to the Winger or courier, who enters it in the app. The buyer can also tap "I received it". | Before this, the Winger could mark an order delivered alone. A code proves the buyer was there. |
| 2 | How long can the buyer check the product before the money goes to the Winger? | 3 days after handover. For gemstones with a certificate, 7 days, so the buyer can have the stone checked. | Long enough to spot a fake. Short enough that honest Wingers aren't kept waiting for their money. |
| 3 | How long does a Winger have to accept a paid order? | 24 hours. After that, the buyer is refunded automatically. | Money doesn't sit on an order nobody is working on. |
| 4 | How are disputes settled? | The buyer reports a problem with photos during the checking window, and the money freezes. An admin decides within 5 working days: full refund, part refund, or pay the Winger. | During the pilot, a person decides every disagreement. |
| 5 | Who pays when the product is fake or wrong? | The Winger. The buyer gets a full refund, delivery included, and the Winger collects the item back. A fake from a verified Winger also starts a review of their approval. | The cost falls on whoever caused it, and the trust badge stays meaningful. |
| 6 | Which payment gateway? | Ask Selcom and ClickPesa first. Choose the one that confirms collection from M-Pesa, Mixx by Yas (Tigo Pesa), Airtel Money and HaloPesa, payouts to those wallets, refunds, and signed webhooks. | Both are Tanzanian aggregators that list payouts. Fees and exact features need their written confirmation. |
| 7 | Where does the Winger get paid? | Only to a mobile money number registered in the Winger's verified name. Changing the number needs admin approval and a 48-hour wait. | Changing the payout number is the most common way money gets stolen. |
| 8 | What fee does Winger Connect keep? | 0% during the pilot, which is the current setting. When the fee is turned on, it's taken at release. | The hold has to work before Winger Connect charges for it. The fee setting already exists. |

One question isn't Innocent's alone to decide: whether Winger Connect may hold buyers' money for a
few days under Tanzanian payment law. The section on gateway and legal checks covers it.

## How the money moves

One order can include items from several Wingers, so each Winger's part of an order is held and
released separately.

1. **The buyer pays.** The gateway confirms by signed webhook. Winger Connect records the money as
   Held for each Winger in the order. The buyer sees "Your money is held by Winger Connect until you
   confirm the product."
2. **The Winger accepts within 24 hours.** If they don't, the hold for that Winger becomes a refund
   to the buyer.
   - If a Winger rejects the order, their part is refunded too.
3. **Handover.** The buyer gives the 4-digit code to the Winger or courier. Entering the code marks
   the delivery as handed over and starts the checking window: 3 days, or 7 for certified
   gemstones.
4. **The buyer checks the product.**
   - If the buyer taps "It's right", the hold moves to Releasing at once.
   - If the buyer reports a problem, the hold moves to Disputed and freezes.
   - If the buyer does nothing, a scheduled job moves the hold to Releasing when the window ends.
5. **Payout.** Winger Connect sends the held amount, minus any fee, to the Winger's verified mobile
   money number through the gateway. The gateway's webhook marks the payout as Paid. A failed
   payout waits in an admin queue to be retried. It is never lost and never paid twice.
6. **The admin decides a dispute.** An admin reviews photos from both sides and chooses a full
   refund, a part refund (the rest goes to the Winger) or a full release. Each decision goes into
   the audit log with a reason.
7. **Refund.** The gateway returns the money to the number the buyer paid from, and a webhook marks
   the refund done.

Each Winger's part goes through these money states:

- Held
- then Releasing and Paid out, or Disputed, or Refunding and Refunded

A hold can never be both paid out and refunded, and the totals always add up to what the buyer
paid.

## What the code did before phase 1, and what changes

`main`, together with the installable app in pull request 2, already had most of the order and
delivery steps. What was missing was any record of the money owed to Wingers.

| Area | Before | Change |
|------|--------|--------|
| Taking payment | A payment record with signed webhooks that handles duplicates. The buyer pays one amount per order | Keep it. When a payment succeeds, create one hold for each Winger's part of the order |
| Winger's share | Each Winger's part stores the subtotal, delivery fee and fee (the fee setting is 0%) | Use these for the hold amount: subtotal + delivery fee − fee |
| Proof of delivery | The Winger can mark an order delivered alone | Add the 4-digit handover code. Delivered needs the code or the buyer's own tap |
| Buyer confirms | "Confirm receipt" exists, but nothing depends on it and it has no time limit | Confirming releases that Winger's hold. Add the checking window and automatic release |
| Refunds | A late or cancelled payment is only marked as refund pending | Add a real refund call to the gateway and track it until it's done |
| Payouts | None | A new payouts record, sent through the gateway, retried safely and matched against the gateway's statement |
| Disputes | None | A new disputes record with photos, stored privately like seller documents, and an admin queue |
| Payout number | None | A payout account in the Winger's verified name. Changes need admin approval and a 48-hour wait |
| Scheduled jobs | One job releases unpaid stock reservations | Add jobs for automatic release, and for refunds when a Winger doesn't accept in time |
| Screens | Order page, Winger workspace, admin workspace | Buyer: money status, "It's right" and "Report a problem". Winger: held, releasing and paid totals. Admin: held money, disputes, failed payouts and daily reconciliation |

The payment gateway connector in the code gets three new abilities: send a payout, send a refund,
and read payout and refund webhooks. The development simulator gets the same three, so the whole
flow can be tested without real money.

## Payment gateway and legal checks

Two questions need written answers before any real money is held:

- which gateway can both collect money and pay it out;
- whether Winger Connect may hold buyers' money under Tanzanian law.

**Gateway.** Selcom, ClickPesa, Pesapal and AzamPay all collect from the main mobile money
networks. Selcom lists a disbursement service for sending money out, and ClickPesa describes
payouts. Public pages don't confirm the fees, payout limits, refund support or HaloPesa coverage, so
each gateway needs to answer these in writing:

- Can we collect from M-Pesa, Mixx by Yas (Tigo Pesa), Airtel Money and HaloPesa, and from cards?
- Can we pay out to those wallets and to banks by API, with a webhook when each payout finishes?
- Can we refund a collection, in full or in part, by API?
- Do you offer a held or escrow balance, or do we hold the money in our own settlement account?
- What are the fees for collections, payouts and refunds, and what are the daily limits?
- Is there a sandbox for testing?

**Law.** Under the National Payment Systems Act 2015, operating a payment system needs a Bank of
Tanzania licence. Licensed providers have to keep customer money in a trust account, separate from
the business's own money. A marketplace that holds buyers' money for a few days may need its own
licence. Working through a licensed gateway or a bank may cover it instead. A Tanzanian lawyer
needs to give an opinion on this before launch. The app already lists it as open legal review
D-10. An accountant should also advise how to treat the fee and the held money for TRA tax.

**Money safety.** Keep held money in an account separate from Winger Connect's own money.
Reconcile it against the gateway's statement every day. Any payout above a set amount needs two
admins to approve it.

Sources:

- [Selcom vs ClickPesa vs Pesapal vs direct API in Tanzania](https://mctaba.com/learn/tanzania/selcom-vs-clickpesa-vs-pesapal-vs-direct-api-tanzania)
- [Selcom developer page](https://selcom-developers.github.io/node-selcom)
- [The National Payment System (Legal 500)](https://www.legal500.com/intelligence/tanzania/finance-and-banking/the-national-payment-system)

## Build phases, tests and launch

The build has four phases, and only the last one moves real money. Each phase ends at a gate that
has to pass before the next phase starts.

| Phase | What gets built | Gate before the next phase |
|-------|-----------------|----------------------------|
| 1. Hold and release with no real money | Holds, payouts, refunds and disputes in the database; the handover code; the checking window; the automatic release job; buyer, Winger and admin screens. All of it runs on the development simulator | All tests pass, and the full journey runs from payment to payout in the demo |
| 2. Gateway sandbox | A connector for the chosen gateway (collect, pay out, refund, webhooks), and a daily reconciliation report | Every money path works in the gateway's sandbox, including failed and repeated webhooks |
| 3. Legal and money setup | The lawyer's opinion; a separate account for held money; written terms for buyers and Wingers; the refund policy (D-08) | A written legal go-ahead and a signed gateway agreement |
| 4. Pilot | 5 to 10 approved Wingers. An admin approves every payout by hand for the first few weeks, and then automatic release is turned on | Two weeks with no money mismatches in reconciliation |

### Tests to add in phase 1

- [ ] Paying an order creates one hold per Winger, and the holds add up to the amount paid
- [ ] The buyer's "It's right" releases only that Winger's hold
- [ ] When the window ends, the hold is released automatically, and running the job twice pays only once
- [ ] Reporting a problem freezes the hold, and automatic release skips it
- [ ] An admin's part refund splits the money correctly and is recorded in the audit log
- [ ] A Winger who doesn't accept within 24 hours causes a full refund
- [ ] Delivered can't be set without the handover code or the buyer's tap
- [ ] A repeated payout or refund webhook changes nothing
- [ ] A failed payout goes to the admin queue and is retried without paying twice
- [ ] A new payout number can't be used until it's approved and 48 hours have passed

### Before turning it on for real buyers

- [ ] Innocent confirms or changes the eight choices above
- [ ] A gateway is chosen, with payouts and refunds confirmed in writing
- [ ] A lawyer gives an opinion on holding buyers' money (D-10)
- [ ] The buyer and Winger terms explain the hold, the checking window and disputes
- [ ] The product page shows "Payment held until you confirm" only once the hold is live
