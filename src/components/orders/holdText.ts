import type { HoldView } from "@/lib/modules/escrow";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/components/ui";

export type HoldTone = "gold" | "success" | "danger" | "muted";

export interface HoldSummary {
  tone: HoldTone;
  title: string;
  detail: string;
}

const PAYOUT_TEXT: Record<string, string> = {
  AWAITING_ACCOUNT: "waiting for an approved payout number",
  QUEUED: "on its way",
  SENT: "sent to mobile money, waiting for confirmation",
  SUCCEEDED: "paid",
  FAILED: "did not go through; our team is retrying it",
};

const REFUND_TEXT: Record<string, string> = {
  QUEUED: "on its way back",
  SENT: "sent back, waiting for confirmation",
  SUCCEEDED: "returned",
  FAILED: "delayed; our team is returning it by hand",
};

/** Plain words for where the money for one Winger's items stands. */
export function holdSummary(hold: HoldView, viewer: "buyer" | "seller" | "staff"): HoldSummary {
  const money = (minor: number) => formatMoney(minor, hold.currency);
  const sellerNet = hold.grossMinor - hold.feeMinor;
  switch (hold.status) {
    case "HELD":
      if (!hold.handedOverAt) {
        return viewer === "buyer"
          ? {
              tone: "gold",
              title: `Your ${money(hold.grossMinor)} is held safely`,
              detail:
                "The Winger is paid only after you have the items and they are right. Give your handover code only when the items are in your hands.",
            }
          : {
              tone: "gold",
              title: `${money(viewer === "seller" ? sellerNet : hold.grossMinor)} is held for this order`,
              detail:
                "Ask the buyer for their 4-digit handover code when you hand over the items. The money is released after the buyer's checking time.",
            };
      }
      return viewer === "buyer"
        ? {
            tone: "gold",
            title: `Checking time until ${formatDateTime(hold.releaseAfter)}`,
            detail:
              "If something is wrong, report it before then. If not, tap \"It's right\" or the Winger is paid automatically when the time ends.",
          }
        : {
            tone: "gold",
            title: `Buyer is checking the items until ${formatDateTime(hold.releaseAfter)}`,
            detail: "The money is released automatically after that unless the buyer reports a problem.",
          };
    case "DISPUTED":
      return {
        tone: "danger",
        title: viewer === "buyer" ? "You reported a problem" : "The buyer reported a problem",
        detail: `The money is paused while our team decides${hold.dispute ? `, by ${formatDateTime(hold.dispute.decideBy)}` : ""}.`,
      };
    case "RELEASED":
      return viewer === "buyer"
        ? { tone: "success", title: "The Winger has been paid", detail: "Thank you for confirming your order." }
        : {
            tone: hold.payoutStatus === "FAILED" || hold.payoutStatus === "AWAITING_ACCOUNT" ? "gold" : "success",
            title: `${money(hold.payoutMinor)} released`,
            detail: `Payout ${PAYOUT_TEXT[hold.payoutStatus ?? ""] ?? "being prepared"}.`,
          };
    case "REFUNDED":
      return {
        tone: "muted",
        title: viewer === "buyer" ? `${money(hold.refundMinor)} refunded to you` : `${money(hold.refundMinor)} refunded to the buyer`,
        detail: `Refund ${REFUND_TEXT[hold.refundStatus ?? ""] ?? "being prepared"}.`,
      };
    case "SPLIT":
      return {
        tone: "muted",
        title: `Part refund: ${money(hold.refundMinor)} to the buyer, ${money(hold.payoutMinor)} to the Winger`,
        detail: hold.dispute?.decisionNote ? `Decision: ${hold.dispute.decisionNote}` : "Decided by our team.",
      };
  }
}

export const DISPUTE_REASONS: { value: string; label: string }[] = [
  { value: "NOT_RECEIVED", label: "I did not receive it" },
  { value: "FAKE_OR_WRONG", label: "It is fake or not the item I ordered" },
  { value: "NOT_AS_DESCRIBED", label: "It is not as described" },
  { value: "DAMAGED", label: "It arrived damaged" },
  { value: "OTHER", label: "Something else" },
];
