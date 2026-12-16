import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Reset password" };

export default function ForgotPasswordPage() {
  return (
    <div className="auth-card">
      <h1 style={{ fontSize: "2rem", marginBottom: "0.4rem" }}>Reset your password</h1>
      <p className="muted small" style={{ marginBottom: "1.4rem" }}>
        We send a one-time code to the email or phone on the account. Existing sessions
        are revoked when the password changes.
      </p>
      <ForgotPasswordForm />
    </div>
  );
}
