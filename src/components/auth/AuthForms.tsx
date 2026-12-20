"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSubmit } from "@/components/useSubmit";
import { apiRequest } from "@/lib/client";

type LoginResponse = {
  status: "SESSION_CREATED" | "TOTP_REQUIRED" | "TOTP_ENROLLMENT_REQUIRED" | "PHONE_VERIFICATION_REQUIRED";
  userId: string;
  roles: string[];
  challenge?: string;
};

export function LoginForm({ next }: { next: string }) {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit<LoginResponse>();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [challenge, setChallenge] = useState<{ userId: string; challenge: string } | null>(null);
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  async function afterLogin(result: LoginResponse) {
    if (result.status === "TOTP_REQUIRED" && result.challenge) {
      setChallenge({ userId: result.userId, challenge: result.challenge });
      return;
    }
    if (result.status === "TOTP_ENROLLMENT_REQUIRED") {
      router.push("/admin/security");
      return;
    }
    if (result.status === "PHONE_VERIFICATION_REQUIRED") {
      router.push(`/verify-phone?userId=${result.userId}`);
      return;
    }
    router.push(next || "/");
    router.refresh();
  }

  if (challenge) {
    return (
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setVerifying(true);
          setCodeError(null);
          try {
            await apiRequest("/api/v1/auth/2fa", {
              body: { action: "login", userId: challenge.userId, code, challenge: challenge.challenge },
            });
            router.push(next || "/");
            router.refresh();
          } catch (err) {
            setCodeError(err instanceof Error ? err.message : "That code was not accepted.");
          } finally {
            setVerifying(false);
          }
        }}
      >
        <h2>Two-factor check</h2>
        <p className="muted small">
          Enter the 6-digit code from your authenticator app. Codes rotate every 30
          seconds and one step of clock drift is tolerated.
        </p>
        <div className="field">
          <label htmlFor="code">Authentication code</label>
          <input
            id="code"
            className="input"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
            required
          />
        </div>
        {codeError ? <div className="alert alert-error">{codeError}</div> : null}
        <button className="btn btn-block" type="submit" disabled={verifying || code.length !== 6}>
          {verifying ? "Verifying…" : "Verify and continue"}
        </button>
        <button className="btn btn-ghost btn-sm" type="button" onClick={() => setChallenge(null)}>
          Use a different account
        </button>
      </form>
    );
  }

  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/auth/login", { body: { identifier, password }, refresh: false });
        if (result) await afterLogin(result);
      }}
    >
      <div className="field">
        <label htmlFor="identifier">Email or phone</label>
        <input
          id="identifier"
          className="input"
          autoComplete="username"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          placeholder="you@example.com"
          required
        />
        {fields.identifier ? <span className="field-error">{fields.identifier}</span> : null}
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          className="input"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          required
        />
        {fields.password ? <span className="field-error">{fields.password}</span> : null}
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
        {submitting ? "Signing in…" : "Sign in"}
      </button>
      <div className="row-between" style={{ fontSize: "0.82rem" }}>
        <Link href="/forgot-password" className="muted">
          Forgot password?
        </Link>
        <Link href="/register" className="strong">
          Create an account
        </Link>
      </div>
    </form>
  );
}

export function RegisterForm() {
  const router = useRouter();
  const { run, submitting, error, fields } = useSubmit<{ user: { id: string }; devOtp?: string }>();
  const [values, setValues] = useState({ fullName: "", email: "", phone: "", password: "" });

  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/auth/register", { body: values, refresh: false });
        if (result?.user?.id) {
          router.push(
            `/verify-phone?userId=${result.user.id}${result.devOtp ? `&devOtp=${result.devOtp}` : ""}`,
          );
        }
      }}
    >
      <div className="field">
        <label htmlFor="fullName">Full name</label>
        <input
          id="fullName"
          className="input"
          autoComplete="name"
          value={values.fullName}
          onChange={(event) => setValues({ ...values, fullName: event.target.value })}
          required
        />
        {fields.fullName ? <span className="field-error">{fields.fullName}</span> : null}
      </div>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input
          id="email"
          className="input"
          type="email"
          autoComplete="email"
          value={values.email}
          onChange={(event) => setValues({ ...values, email: event.target.value })}
          required
        />
        {fields.email ? <span className="field-error">{fields.email}</span> : null}
      </div>
      <div className="field">
        <label htmlFor="phone">Phone</label>
        <input
          id="phone"
          className="input"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+2557XXXXXXXX"
          value={values.phone}
          onChange={(event) => setValues({ ...values, phone: event.target.value })}
          required
        />
        {fields.phone ? <span className="field-error">{fields.phone}</span> : null}
        <span className="field-hint">We send a 6-digit code to verify the number.</span>
      </div>
      <div className="field">
        <label htmlFor="new-password">Password</label>
        <input
          id="new-password"
          className="input"
          type="password"
          autoComplete="new-password"
          minLength={10}
          value={values.password}
          onChange={(event) => setValues({ ...values, password: event.target.value })}
          required
        />
        {fields.password ? <span className="field-error">{fields.password}</span> : null}
        <span className="field-hint">At least 10 characters with a letter and a number.</span>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
        {submitting ? "Creating account…" : "Create account"}
      </button>
      <p className="note" style={{ margin: 0, textAlign: "center" }}>
        Already registered?{" "}
        <Link href="/login" className="strong">
          Sign in
        </Link>
      </p>
    </form>
  );
}

export function VerifyPhoneForm({ userId, devOtp }: { userId: string; devOtp?: string }) {
  const router = useRouter();
  const { run, submitting, error } = useSubmit<{ devOtp?: string }>();
  const [code, setCode] = useState(devOtp ?? "");
  const [note, setNote] = useState<string | null>(null);
  const [devCode, setDevCode] = useState(devOtp);

  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        const result = await run("/api/v1/auth/otp", {
          body: { action: "verify", code, userId },
          refresh: false,
        });
        if (result) {
          router.push("/");
          router.refresh();
        }
      }}
    >
      {devCode ? (
        <div className="alert alert-info">
          <span>
            <strong>Development code: {devCode}</strong>
            <br />
            Shown because no SMS provider is configured. Production never returns the
            code to the browser.
          </span>
        </div>
      ) : null}
      <div className="field">
        <label htmlFor="otp">6-digit code</label>
        <input
          id="otp"
          className="input"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
          required
        />
        <span className="field-hint">Codes expire after 10 minutes and allow 5 attempts.</span>
      </div>
      {error ? <div className="alert alert-error">{error}</div> : null}
      {note ? <div className="alert alert-success">{note}</div> : null}
      <button className="btn btn-primary btn-block" type="submit" disabled={submitting || code.length !== 6}>
        {submitting ? "Verifying…" : "Verify phone"}
      </button>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        disabled={submitting}
        onClick={async () => {
          const result = await run("/api/v1/auth/otp", {
            body: { action: "resend", userId },
            refresh: false,
          });
          if (result) {
            setNote("A new code has been queued. Check your SMS or the development code.");
            if (result.devOtp) {
              setDevCode(result.devOtp);
              setCode(result.devOtp);
            }
          }
        }}
      >
        Send a new code
      </button>
    </form>
  );
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const { run, submitting, error } = useSubmit<{ devOtp?: string; status?: string }>();
  const [identifier, setIdentifier] = useState("");
  const [step, setStep] = useState<"request" | "confirm">("request");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        if (step === "request") {
          const result = await run("/api/v1/auth/password/reset", {
            body: { action: "request", identifier },
            refresh: false,
          });
          if (result) {
            setStep("confirm");
            setMessage(
              result.devOtp
                ? `Development reset code: ${result.devOtp}. In production this is delivered out-of-band only.`
                : "If that account exists, a reset code has been sent.",
            );
          }
          return;
        }
        const result = await run("/api/v1/auth/password/reset", {
          body: { action: "confirm", identifier, code, newPassword: password },
          refresh: false,
        });
        if (result) router.push("/login?reset=1");
      }}
    >
      {message ? <div className="alert alert-info">{message}</div> : null}
      <div className="field">
        <label htmlFor="reset-identifier">Email or phone</label>
        <input
          id="reset-identifier"
          className="input"
          value={identifier}
          onChange={(event) => setIdentifier(event.target.value)}
          disabled={step === "confirm"}
          required
        />
      </div>
      {step === "confirm" ? (
        <>
          <div className="field">
            <label htmlFor="reset-code">Reset code</label>
            <input
              id="reset-code"
              className="input"
              inputMode="numeric"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="reset-password">New password</label>
            <input
              id="reset-password"
              className="input"
              type="password"
              minLength={10}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </div>
        </>
      ) : null}
      {error ? <div className="alert alert-error">{error}</div> : null}
      <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
        {submitting ? "Working…" : step === "request" ? "Send reset code" : "Set new password"}
      </button>
      <Link href="/login" className="note" style={{ textAlign: "center" }}>
        Back to sign in
      </Link>
    </form>
  );
}
