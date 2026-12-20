/**
 * Winger Connect brand lockup: the wing-and-loop mark on a navy tile, the
 * two-colour wordmark and an optional line underneath. Artwork lives in
 * public/brand and comes from the approved brand identity board.
 */
export function BrandMark({ size = 38 }: { size?: number }) {
  return (
    <span className="brand-mark" aria-hidden style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- small static asset, no optimisation needed */}
      <img src="/brand/mark-white.png" alt="" width={Math.round(size * 0.78)} height={Math.round(size * 0.78 * 0.545)} />
    </span>
  );
}

export function Wordmark() {
  return (
    <span className="wordmark">
      <span className="wordmark-winger">Winger</span> <span className="wordmark-connect">Connect</span>
    </span>
  );
}

export const BRAND_TAGLINE = "Connecting people. Building trust.";
