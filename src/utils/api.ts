export class ApiResponseError extends Error {
  status: number;
  isHtml: boolean;
  isTransient: boolean;

  constructor(
    message: string,
    opts: { status: number; isHtml?: boolean; isTransient?: boolean }
  ) {
    super(message);
    this.name = "ApiResponseError";
    this.status = opts.status;
    this.isHtml = Boolean(opts.isHtml);
    this.isTransient = Boolean(opts.isTransient);
  }
}

/**
 * Safely validates HTTP status & Content-Type before parsing JSON.
 * Prevents opaque "Unexpected token '<', '<!doctype '... is not valid JSON" crashes
 * when a proxy, gateway, or missing route returns HTML.
 */
export async function parseApiJsonResponse<T>(response: Response): Promise<T> {
  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  const rawText = await response.text();
  const trimmed = rawText.trimStart();
  const looksLikeHtml =
    trimmed.startsWith("<") ||
    trimmed.toLowerCase().startsWith("<!doctype") ||
    contentType.includes("text/html");

  if (looksLikeHtml || !contentType.includes("application/json")) {
    const isTransient =
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504 ||
      rawText.toLowerCase().includes("warmup");

    let message = `Server returned ${
      looksLikeHtml ? "an HTML page" : `unexpected content (${contentType || "unknown"})`
    } instead of JSON (HTTP ${response.status}).`;

    if (response.status === 413) {
      message =
        "Upload exceeded the server's 32 MB request limit (HTTP 413). Please try a shorter clip or allow local audio extraction.";
    } else if (response.status === 401 || response.status === 403) {
      message =
        "Access denied or session expired (HTTP " +
        response.status +
        "). Please reload the page and try again.";
    } else if (response.status === 404) {
      message =
        "Caption API endpoint was not found (HTTP 404). Please verify the backend server is running.";
    } else if (isTransient) {
      message =
        "The transcription server is waking up or timed out (HTTP " +
        response.status +
        "). Please retry in a few seconds.";
    }

    throw new ApiResponseError(message, {
      status: response.status,
      isHtml: looksLikeHtml,
      isTransient,
    });
  }

  let parsed: unknown;
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    throw new ApiResponseError(
      `Server returned invalid JSON (HTTP ${response.status}).`,
      { status: response.status }
    );
  }

  if (!response.ok) {
    const errMessage =
      typeof parsed === "object" &&
      parsed !== null &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "string"
        ? (parsed as { error: string }).error
        : `Request failed with status HTTP ${response.status}.`;

    throw new ApiResponseError(errMessage, {
      status: response.status,
      isTransient: response.status >= 502 && response.status <= 504,
    });
  }

  return parsed as T;
}
