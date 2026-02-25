type LogLevel = "info" | "warn" | "error";

/** マスキング対象のキー名（大文字小文字不問） */
const SENSITIVE_KEYS = new Set([
  "authorization",
  "x-api-key",
  "api_key",
  "apikey",
  "auth_token",
  "authtoken",
  "turso_auth_token",
  "slack_webhook_url",
  "password",
  "secret",
  "token",
]);

function maskSensitive(obj: Record<string, unknown>): Record<string, unknown> {
  const masked: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      masked[key] = "***";
    } else if (
      value !== null &&
      typeof value === "object" &&
      !Array.isArray(value)
    ) {
      masked[key] = maskSensitive(value as Record<string, unknown>);
    } else {
      masked[key] = value;
    }
  }
  return masked;
}

function log(
  level: LogLevel,
  message: string,
  data?: Record<string, unknown>,
  context?: Record<string, unknown>,
): void {
  const entry: Record<string, unknown> = {
    level,
    message,
    timestamp: new Date().toISOString(),
  };
  if (data) {
    entry.data = maskSensitive(data);
  }
  if (context) {
    entry.context = context;
  }
  console.log(JSON.stringify(entry));
}

export function createLogger(context?: Record<string, unknown>) {
  return {
    info(message: string, data?: Record<string, unknown>): void {
      log("info", message, data, context);
    },
    warn(message: string, data?: Record<string, unknown>): void {
      log("warn", message, data, context);
    },
    error(message: string, data?: Record<string, unknown>): void {
      log("error", message, data, context);
    },
  };
}
