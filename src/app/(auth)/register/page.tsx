import type { Metadata } from "next";
import { RegisterForm } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Create an account" };

export default function RegisterPage() {
  return (
    <div className="auth-card">
      <div className="auth-tabs">
        <a href="/login">Sign in</a>
        <a href="/register" className="is-active">
          Create account
        </a>
      </div>
      <h1 style={{ fontSize: "2rem", marginBottom: "0.4rem" }}>Join Winger Connect</h1>
      <p className="muted small" style={{ marginBottom: "1.4rem" }}>
        One account for buying and selling. A seller application is a separate,
        reviewed step.
      </p>
      <RegisterForm />
    </div>
  );
}
