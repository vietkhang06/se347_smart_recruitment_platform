import { TOKEN_KEY } from "./dataMode";
import {
  AUTH_EVENTS,
  DEFAULT_FORBIDDEN_MESSAGE,
  DEFAULT_SESSION_EXPIRED_MESSAGE
} from "./authPolicy";

export class HttpError extends Error {
  constructor(message, status, data = null) {
    super(message);
    this.code = data?.code || null;
    this.retryable = data?.retryable ?? [0, 429, 502, 503, 504].includes(status);
    this.name = "HttpError";
    this.status = status;
    this.data = data;
    this.isUnauthorized = status === 401;
    this.isForbidden = status === 403;
    this.isNetworkError = status === 0;
  }
}

export function buildFullUrl(endpoint) {
  if (/^https?:\/\//i.test(endpoint)) return endpoint;

  const base = (import.meta.env.VITE_API_BASE_URL || "http://localhost:8080/api")
    .replace(/\/+$/, "");

  let path = "/" + endpoint.replace(/^\/+/, "");

  // The configured base already contains /api. Avoid producing /api/api/... when
  // a caller supplies an endpoint that also starts with /api/.
  if (base.endsWith("/api") && path.startsWith("/api/")) {
    path = path.slice(4);
  }

  return base + path;
}

/** Append non-null query parameters without losing an existing query string. */
export function withQuery(url, params) {
  const parsed = new URL(url);

  Object.entries(params || {}).forEach(([key, value]) => {
    if (value !== null && value !== undefined) {
      parsed.searchParams.set(key, String(value));
    }
  });

  return parsed.toString();
}

async function request(
  endpoint,
  {
    auth = true,
    timeout = 15000,
    responseType = "json",
    params,
    ...options
  } = {}
) {
  const headers = new Headers(options.headers);

  headers.set(
    "Accept",
    responseType === "blob"
      ? "*/*"
      : "application/json, application/problem+json"
  );

  const token = auth ? localStorage.getItem(TOKEN_KEY) : null;

  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let body = options.body;

  if (
    body != null &&
    typeof body === "object" &&
    !(body instanceof FormData)
  ) {
    headers.set("Content-Type", "application/json");
    body = JSON.stringify(body);
  }

  const controller = new AbortController();
  const abort = () => controller.abort();

  if (options.signal?.aborted) {
    abort();
  }

  options.signal?.addEventListener("abort", abort, { once: true });

  const timer = setTimeout(abort, timeout);

  try {
    const transport = fetch;

    const response = await transport(
      withQuery(buildFullUrl(endpoint), params),
      {
        ...options,
        headers,
        body,
        signal: controller.signal
      }
    );

    // Binary downloads must be read as Blob before attempting text/JSON parsing.
    if (response.ok && responseType === "blob") {
      return await response.blob();
    }

    const raw = response.status === 204 ? "" : await response.text();

    let data = raw || null;

    if (raw && /json/i.test(response.headers.get("content-type") || "")) {
      try {
        data = JSON.parse(raw);
      } catch {
        throw new HttpError(
          "Máy chủ trả dữ liệu không hợp lệ.",
          response.status
        );
      }
    }

    if (!response.ok) {
      const fields =
        data?.errors && typeof data.errors === "object"
          ? Object.values(data.errors)
              .filter(value => typeof value === "string")
              .join("; ")
          : "";

      const fallbackMessage =
        response.status === 401
          ? DEFAULT_SESSION_EXPIRED_MESSAGE
          : response.status === 403
            ? DEFAULT_FORBIDDEN_MESSAGE
            : `Yêu cầu thất bại (${response.status}).`;

      const errorMessage =
        fields ||
        data?.detail ||
        data?.message ||
        data?.title ||
        fallbackMessage;

      // Do not expire a newer session because this response belongs to an old token.
      if (
        response.status === 401 &&
        token &&
        localStorage.getItem(TOKEN_KEY) === token
      ) {
        window.dispatchEvent(
          new CustomEvent(AUTH_EVENTS.SESSION_EXPIRED, {
            detail: {
              status: 401,
              code: data?.code || "UNAUTHORIZED",
              message: errorMessage,
              endpoint
            }
          })
        );
      } else if (response.status === 403 && auth && token) {
        // 403 keeps the current session alive; notify observers without logging out.
        window.dispatchEvent(
          new CustomEvent(AUTH_EVENTS.ACCESS_DENIED, {
            detail: {
              status: 403,
              code: data?.code || "FORBIDDEN",
              message: errorMessage,
              endpoint
            }
          })
        );
      }

      throw new HttpError(errorMessage, response.status, data);
    }

    return data;
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }

    // Preserve caller-triggered cancellation; only translate timeout/network errors.
    if (options.signal?.aborted) {
      throw error;
    }

    throw new HttpError(
      controller.signal.aborted
        ? "Máy chủ phản hồi quá lâu. Hãy thử lại."
        : "Không kết nối được máy chủ. Kiểm tra backend và thử lại.",
      0
    );
  } finally {
    clearTimeout(timer);

    options.signal?.removeEventListener("abort", abort);
  }
}

export const httpClient = {
  get: (url, options) =>
    request(url, { ...options, method: "GET" }),

  post: (url, body, options) =>
    request(url, { ...options, method: "POST", body }),

  put: (url, body, options) =>
    request(url, { ...options, method: "PUT", body }),

  patch: (url, body, options) =>
    request(url, { ...options, method: "PATCH", body }),

  delete: (url, options) =>
    request(url, { ...options, method: "DELETE" })
};