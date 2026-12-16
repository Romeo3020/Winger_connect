import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyPhoneForm } from "@/components/auth/AuthForms";
import { getActor } from "@/lib/http";

export const metadata: Metadata = { title: "Verify your phone" };

export default async function VerifyPhonePage({
  searchParams,
}: {
  searchParams: Promise<{ userId?: string; devOtp?: string }>;
}) {
  const params = await searchParams;
  const actor = await getActor();
  const userId = params.userId ?? actor?.id;
  if (!userId) redirect("/register");

  return (
    <div className="auth-card">
      <h1 style={{ fontSize: "2rem", marginBottom: "0.4rem" }}>Verify your phone</h1>
      <p className="muted small" style={{ marginBottom: "1.4rem" }}>
        Sellers must verify a phone number before publishing. Codes are stored hashed
        and expire after ten minutes.
      </p>
      <VerifyPhoneForm userId={userId} devOtp={params.devOtp} />
    </div>
  );
}
