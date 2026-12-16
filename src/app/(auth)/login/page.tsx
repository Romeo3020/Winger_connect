import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/AuthForms";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; denied?: string; reset?: string }>;
}) {
  const params = await searchParams;
  return (
    <div className="auth-card">
      <div className="auth-tabs">
        <a href="/login" className="is-active">
          Sign in
        </a>
        <a href="/register">Create account</a>
      </div>
      <h1 style={{ fontSize: "2rem", marginBottom: "0.4rem" }}>Welcome back</h1>
      <p className="muted small" style={{ marginBottom: "1.4rem" }}>
        Sign in to order, manage savings, or run your Winger shop.
      </p>
      {params.denied ? (
        <div className="alert alert-warn" style={{ marginBottom: "1rem" }}>
          That area needs an administrator or support account.
        </div>
      ) : null}
      {params.reset ? (
        <div className="alert alert-success" style={{ marginBottom: "1rem" }}>
          Password updated. Sign in with your new password.
        </div>
      ) : null}
      <LoginForm next={params.next ?? "/"} />
      <div className="panel" style={{ marginTop: "1.5rem" }}>
        <p className="note" style={{ margin: 0 }}>
          <strong>Development accounts</strong>
          <br />
          Admin: admin@wingerconnect.demo / DevAdmin!2026 (2FA enrolment required)
          <br />
          Customer: customer@wingerconnect.demo / DevCustomer!2026
          <br />
          Winger: amina@wingerconnect.demo / DevSeller!2026
        </p>
      </div>
    </div>
  );
}
