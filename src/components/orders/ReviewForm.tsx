"use client";

import { useState } from "react";
import { useSubmit } from "@/components/useSubmit";
import { StarIcon } from "@/components/icons";

export function ReviewForm({ orderItemId, productTitle }: { orderItemId: string; productTitle: string }) {
  const { run, submitting, error, data } = useSubmit();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [done, setDone] = useState(false);

  if (done || data) {
    return <span className="badge badge-success">Review submitted</span>;
  }

  return (
    <form
      className="stack"
      style={{ gap: "0.5rem", marginTop: "0.6rem" }}
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/reviews", {
          body: { orderItemId, rating, comment: comment || undefined },
        });
        if (result) setDone(true);
      }}
    >
      <div className="row" style={{ gap: "0.3rem" }} role="radiogroup" aria-label={`Rating for ${productTitle}`}>
        {[1, 2, 3, 4, 5].map((value) => (
          <button
            key={value}
            type="button"
            className="icon-btn"
            style={{
              width: "1.9rem",
              height: "1.9rem",
              color: value <= rating ? "var(--gold)" : "var(--muted-soft)",
              borderColor: value <= rating ? "rgba(201,162,39,0.5)" : undefined,
            }}
            aria-label={`${value} star${value === 1 ? "" : "s"}`}
            aria-pressed={value <= rating}
            onClick={() => setRating(value)}
          >
            <StarIcon filled={value <= rating} width={14} height={14} />
          </button>
        ))}
      </div>
      <textarea
        className="textarea"
        style={{ minHeight: "70px" }}
        placeholder="How was the piece and the delivery?"
        maxLength={1000}
        value={comment}
        onChange={(event) => setComment(event.target.value)}
        aria-label="Review comment"
      />
      {error ? <p className="field-error">{error}</p> : null}
      <button className="btn btn-sm btn-outline" type="submit" disabled={submitting}>
        {submitting ? "Submitting…" : "Submit review"}
      </button>
    </form>
  );
}
