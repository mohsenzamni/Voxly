import {
  buildSystemPrompt,
  demoAssistantReply,
  type AssistantOperation,
} from "./assistant";

export const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
export const ALLOWED_AUDIO_TYPES = new Set([
  "audio/aac",
  "audio/flac",
  "audio/mp4",
  "audio/m4a",
  "audio/mpeg",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/x-m4a",
  "audio/x-wav",
]);

export const DEMO_TRANSCRIPT =
  "سلام، این یک متن نمونه در حالت نمایشی Voxly است. فایل صوتی شما در این حالت پردازش نمی‌شود.";

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fallbackEligible = false,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export class InputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = "InputError";
  }
}

export function validateAudioFile(file: File | null): asserts file is File {
  if (!file || file.size === 0) {
    throw new InputError("یک فایل صوتی معتبر انتخاب کنید.");
  }
  if (file.size > MAX_AUDIO_BYTES) {
    throw new InputError("حجم فایل نباید بیشتر از ۲۰ مگابایت باشد.");
  }
  const contentType = file.type.split(";")[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_TYPES.has(contentType)) {
    throw new InputError("قالب فایل پشتیبانی نمی‌شود. فایل صوتی WAV، MP3، M4A، OGG یا WebM انتخاب کنید.");
  }
}

function providerConfig() {
  return {
    apiKey: process.env.OPENAI_API_KEY?.trim(),
    baseUrl: (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
    sttDemoMode: (process.env.VOXLY_STT_DEMO_MODE ?? process.env.VOXLY_DEMO_MODE) === "true",
    chatDemoMode: (process.env.VOXLY_CHAT_DEMO_MODE ?? process.env.VOXLY_DEMO_MODE) === "true",
    sttModel: process.env.OPENAI_STT_MODEL || "whisper-1",
    chatModel: process.env.OPENAI_CHAT_MODEL || "gpt-4o-mini",
  };
}

function liteLlmConfig() {
  const liteLlmUrl = process.env.LITELLM_BASE_URL?.trim();
  const liteLlmKey = process.env.LITELLM_API_KEY?.trim();
  if (!liteLlmUrl && !liteLlmKey) return null;
  if (!liteLlmUrl || !liteLlmKey) {
    throw new ProviderError("برای استفاده از LiteLLM، نشانی و کلید آن را تنظیم کنید.", 503, true);
  }

  let url: URL;
  try {
    url = new URL(liteLlmUrl);
  } catch {
    throw new ProviderError("نشانی LiteLLM معتبر نیست.", 503, true);
  }
  const localHttp = url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.search || url.hash) {
    throw new ProviderError("نشانی LiteLLM باید HTTPS و بدون نام کاربری، رمز عبور یا پارامتر باشد.", 503, true);
  }
  const path = url.pathname.replace(/\/+$/, "");
  url.pathname = path || "/v1";
  return {
    apiKey: liteLlmKey,
    baseUrl: url.toString().replace(/\/+$/, ""),
  };
}

async function providerJson(
  url: string,
  init: RequestInit,
  timeoutMs = 60_000,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new ProviderError("زمان پاسخ‌گویی ارائه‌دهنده تمام شد. دوباره تلاش کنید.", 504, true);
    }
    throw new ProviderError("اتصال به ارائه‌دهنده هوش مصنوعی برقرار نشد.", 502, true);
  }

  if (!response.ok) {
    throw new ProviderError(
      `ارائه‌دهنده درخواست را نپذیرفت (کد ${response.status}).`,
      502,
      response.status >= 500,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ProviderError("پاسخ نامعتبر از ارائه‌دهنده هوش مصنوعی دریافت شد.", 502, true);
  }
  if (!payload || typeof payload !== "object") {
    throw new ProviderError("پاسخ نامعتبر از ارائه‌دهنده هوش مصنوعی دریافت شد.", 502, true);
  }
  return payload as Record<string, unknown>;
}

function requireApiKey(apiKey: string | undefined): string {
  if (!apiKey) {
    throw new ProviderError(
      "کلید ارائه‌دهنده تنظیم نشده است. در حالت نمایشی، VOXLY_DEMO_MODE=true را فعال کنید.",
      503,
      true,
    );
  }
  return apiKey;
}

function localSttEnabled(): boolean {
  return process.env.VOXLY_LOCAL_STT_ENABLED === "true";
}

function localSttConfig() {
  const rawUrl = process.env.VOXLY_LOCAL_STT_BASE_URL?.trim() || "http://127.0.0.1:8001";
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ProviderError("نشانی سرویس رونویسی محلی معتبر نیست.", 503);
  }
  const localHttp = url.protocol === "http:" &&
    ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !localHttp) || url.username || url.password || url.search || url.hash) {
    throw new ProviderError("نشانی سرویس محلی باید HTTPS یا localhost و بدون اطلاعات ورود باشد.", 503);
  }

  const timeoutMs = Number(process.env.VOXLY_LOCAL_STT_TIMEOUT_MS ?? 120_000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 180_000) {
    throw new ProviderError("مهلت پاسخ‌گویی سرویس محلی باید بین ۱۰۰۰ و ۱۸۰۰۰۰ میلی‌ثانیه باشد.", 503);
  }

  return {
    url: `${url.toString().replace(/\/+$/, "")}/transcribe`,
    timeoutMs,
    apiKey: process.env.VOXLY_LOCAL_STT_API_KEY?.trim(),
  };
}

async function transcribeRemote(file: File): Promise<{ text: string; demo: boolean }> {
  const config = providerConfig();
  const liteLlm = liteLlmConfig();
  const form = new FormData();
  form.append("file", file, file.name || "recording.webm");
  form.append("model", liteLlm ? process.env.LITELLM_STT_MODEL?.trim() || "whisper-1" : config.sttModel);
  form.append("response_format", "json");
  form.append("language", "fa");
  form.append(
    "prompt",
    "گفتار فارسی محاوره‌ای و رسمی، نام‌ها و واژه‌های انگلیسی رایج، نگارش درست فارسی و نشانه‌گذاری.",
  );
  const payload = await providerJson(`${liteLlm?.baseUrl ?? config.baseUrl}/audio/transcriptions`, {
    method: "POST",
    headers: liteLlm
      ? { "x-litellm-api-key": liteLlm.apiKey }
      : { Authorization: `Bearer ${requireApiKey(config.apiKey)}` },
    body: form,
  });
  if (typeof payload.text !== "string" || !payload.text.trim()) {
    throw new ProviderError("متن قابل استفاده‌ای از فایل صوتی دریافت نشد.", 502, true);
  }
  return { text: payload.text.trim(), demo: false };
}

async function transcribeLocal(file: File): Promise<{ text: string; demo: boolean }> {
  const config = localSttConfig();
  const form = new FormData();
  form.append("file", file, file.name || "recording.webm");
  const payload = await providerJson(config.url, {
    method: "POST",
    headers: config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : undefined,
    body: form,
  }, config.timeoutMs);
  if (
    typeof payload.text !== "string" ||
    !payload.text.trim() ||
    typeof payload.language !== "string" ||
    !payload.language.trim() ||
    typeof payload.duration !== "number" ||
    !Number.isFinite(payload.duration) ||
    payload.duration < 0
  ) {
    throw new ProviderError("پاسخ نامعتبر از سرویس رونویسی محلی دریافت شد.", 502, true);
  }
  return { text: payload.text.trim(), demo: false };
}

export async function transcribeAudio(file: File): Promise<{ text: string; demo: boolean }> {
  const config = providerConfig();
  if (config.sttDemoMode) return { text: DEMO_TRANSCRIPT, demo: true };

  try {
    return await transcribeRemote(file);
  } catch (error) {
    if (!localSttEnabled() || !(error instanceof ProviderError) || !error.fallbackEligible) {
      throw error;
    }
    try {
      return await transcribeLocal(file);
    } catch {
      throw new ProviderError("رونویسی در حال حاضر در دسترس نیست؛ ارائه‌دهندگان اصلی و محلی پاسخ‌گو نیستند.", 503);
    }
  }
}

export async function requestAssistantReply(
  text: string,
  operation: AssistantOperation,
): Promise<{ text: string; demo: boolean }> {
  const config = providerConfig();
  if (config.chatDemoMode) return { text: demoAssistantReply(operation), demo: true };
  const liteLlm = liteLlmConfig();

  const payload = await providerJson(`${liteLlm?.baseUrl ?? config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${requireApiKey(liteLlm?.apiKey ?? config.apiKey)}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: liteLlm
        ? process.env.LITELLM_MODEL_NAME?.trim() || process.env.MODEL_NAME?.trim() || "minimax-m2.7-highspeed"
        : config.chatModel,
      temperature: 0.4,
      max_tokens: 1200,
      messages: [
        { role: "system", content: buildSystemPrompt(operation) },
        { role: "user", content: text },
      ],
    }),
  });
  const choices = payload.choices;
  const firstChoice = Array.isArray(choices) ? choices[0] : undefined;
  const content = (firstChoice as { message?: { content?: unknown } } | undefined)?.message?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new ProviderError("پاسخ متنی قابل استفاده‌ای از دستیار دریافت نشد.", 502);
  }
  return { text: content.trim(), demo: false };
}
