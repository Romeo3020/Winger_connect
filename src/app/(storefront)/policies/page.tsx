import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui";

export const metadata: Metadata = { title: "Pilot policies" };

const POLICIES = [
  {
    title: "Pricing",
    status: "Approved default",
    body: "The price you see is the seller's final price for the item. Delivery is charged once per seller group and shown before you place the order. Wholesale and supplier costs are never shown publicly unless the owner approves a different policy (decision D-06).",
  },
  {
    title: "Payment",
    status: "Open decision D-03",
    body: "No payment provider has been selected. Orders are created in a pending-payment state and no money moves. When a provider is configured, payment state only changes after a signature-verified webhook, never from a browser redirect.",
  },
  {
    title: "Stock and reservations",
    status: "Implemented",
    body: "Stock is reserved for 15 minutes while payment is pending. If payment is not completed the reservation is released and the order expires. Stock can never go negative: checkout uses a conditional update inside a transaction.",
  },
  {
    title: "Cancellation",
    status: "Open decision D-08",
    body: "Self-service cancellation is allowed while an order is pending payment, within 60 minutes of creation. Paid orders must be cancelled by support while refund process is manual. Final cancellation and refund windows still need owner approval.",
  },
  {
    title: "Delivery",
    status: "Manual pilot workflow",
    body: "Delivery is coordinated manually by sellers in the pilot. Each status update is labelled as manually recorded. Courier bookings, live tracking and rate shopping are Version 02 work and require a signed partner.",
  },
  {
    title: "Returns and refunds",
    status: "Open decision D-08",
    body: "There is no approved returns policy yet. Refund requests are recorded as pending and handled manually by support. Do not treat any automated refund as available.",
  },
  {
    title: "Seller verification",
    status: "Implemented workflow",
    body: "A shop becomes verified only after a moderator records an approval with reviewer, timestamp and reason. Uploading an ID or certificate is never verification. Demo sellers seeded for development never show a verified badge.",
  },
  {
    title: "Certificates and authenticity",
    status: "Implemented workflow",
    body: "Certificate files stay private. A moderator reviews the document and records a decision; public pages distinguish 'uploaded' from 'reviewed'. An approval describes the scope of the document check, not an independent gemological assessment.",
  },
  {
    title: "Commission and payouts",
    status: "Open decision D-12",
    body: "Platform commission is configurable in settings and defaults to 0% for this pilot build. Seller payout, settlement, and chargeback responsibility are not implemented.",
  },
  {
    title: "Data protection",
    status: "Open legal review D-10",
    body: "Identity documents are stored privately and only served through short-lived signed links to authorised staff. Retention periods, breach process and the lawful basis for processing need local legal review before production.",
  },
];

export default function PoliciesPage() {
  return (
    <div className="container section">
      <div className="page-head">
        <div>
          <span className="eyebrow">Version 01 pilot</span>
          <h1 style={{ fontSize: "clamp(2rem, 4vw, 3rem)", marginTop: "0.4rem" }}>
            Policies, limits and open decisions
          </h1>
          <p className="muted" style={{ maxWidth: "62ch", marginTop: "0.6rem" }}>
            This page is generated from the same decisions the platform code is built
            around. Anything marked open has not been agreed by the business owner and is
            deliberately not automated.
          </p>
        </div>
        <Link className="btn btn-outline btn-sm" href="/marketplace">
          Back to marketplace
        </Link>
      </div>

      <div className="grid grid-2">
        {POLICIES.map((policy) => (
          <div key={policy.title} className="card stack">
            <div className="row-between">
              <h3 style={{ fontSize: "1.15rem" }}>{policy.title}</h3>
              <Badge tone={policy.status.startsWith("Open") ? "gold" : "success"}>{policy.status}</Badge>
            </div>
            <p className="small" style={{ margin: 0 }}>
              {policy.body}
            </p>
          </div>
        ))}
      </div>

      <div className="panel" style={{ marginTop: "1.5rem" }}>
        <strong>Not in Version 01</strong>
        <p className="note" style={{ margin: "0.4rem 0 0" }}>
          Hubs and hub inventory, shared rides, courier API automation, bundle builder,
          loyalty tiers, referral rewards, marketing automation, micro-loans and social
          auto-posting are explicitly out of scope for this release. See OPEN_DECISIONS.md
          for the full decision log.
        </p>
      </div>
    </div>
  );
}
