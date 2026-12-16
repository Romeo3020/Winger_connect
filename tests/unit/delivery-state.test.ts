import { describe, expect, it } from "vitest";
import { DELIVERY_TRANSITIONS } from "@/lib/modules/delivery";

const ALL = Object.keys(DELIVERY_TRANSITIONS);

describe("delivery state machine", () => {
  it("only references known statuses in transitions", () => {
    for (const [from, targets] of Object.entries(DELIVERY_TRANSITIONS)) {
      for (const target of targets) {
        expect(ALL, `${from} -> ${target}`).toContain(target);
      }
    }
  });

  it("never allows a transition back from a terminal state", () => {
    for (const terminal of ["CANCELLED", "RETURN_TO_SELLER", "LOST", "DAMAGED"]) {
      expect(DELIVERY_TRANSITIONS[terminal as keyof typeof DELIVERY_TRANSITIONS]).toHaveLength(0);
    }
  });

  it("keeps the happy path intact", () => {
    expect(DELIVERY_TRANSITIONS.AWAITING_ASSIGNMENT).toContain("BOOKED");
    expect(DELIVERY_TRANSITIONS.BOOKED).toContain("PICKED_UP");
    expect(DELIVERY_TRANSITIONS.PICKED_UP).toContain("IN_TRANSIT");
    expect(DELIVERY_TRANSITIONS.IN_TRANSIT).toContain("OUT_FOR_DELIVERY");
    expect(DELIVERY_TRANSITIONS.OUT_FOR_DELIVERY).toContain("DELIVERED");
    expect(DELIVERY_TRANSITIONS.DELIVERED).toContain("RETURN_TO_SELLER");
  });

  it("does not allow skipping straight from booking to delivered", () => {
    expect(DELIVERY_TRANSITIONS.AWAITING_ASSIGNMENT).not.toContain("DELIVERED");
    expect(DELIVERY_TRANSITIONS.BOOKED).not.toContain("DELIVERED");
  });

  it("allows delivery to be cancelled before pickup but not after handover", () => {
    expect(DELIVERY_TRANSITIONS.AWAITING_ASSIGNMENT).toContain("CANCELLED");
    expect(DELIVERY_TRANSITIONS.BOOKED).toContain("CANCELLED");
    expect(DELIVERY_TRANSITIONS.PICKED_UP).not.toContain("CANCELLED");
  });

  it("has no self-loops", () => {
    for (const [from, targets] of Object.entries(DELIVERY_TRANSITIONS)) {
      expect(targets).not.toContain(from);
    }
  });
});
