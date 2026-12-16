// NODE_ENV is typed as read-only in @types/node, so assign through a mutable view.
Object.assign(process.env as Record<string, string | undefined>, {
  NODE_ENV: "test",
  DATABASE_PATH: ":memory:",
  SESSION_SECRET: "test-session-secret-value-with-enough-length",
  OBJECT_STORAGE_LOCAL_ROOT: "./data/test-uploads",
  DEV_PAYMENT_SIMULATION: "false",
  DEMO_DATA_ENABLED: "true",
  PAYMENT_PROVIDER: "HMAC_SANDBOX",
  PAYMENT_API_KEY: "test-api-key",
  PAYMENT_WEBHOOK_SECRET: "test-webhook-secret",
  PAYMENT_CHECKOUT_BASE_URL: "",
});
