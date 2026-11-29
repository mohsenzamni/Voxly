import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildSystemPrompt,
  demoAssistantReply,
  validateAssistantInput,
} from "../lib/assistant";
import {
  DEMO_TRANSCRIPT,
  InputError,
  requestAssistantReply,
  transcribeAudio,
  validateAudioFile,
} from "../lib/providers";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("assistant input", () => {
  it("accepts Persian text and a supported operation without altering its meaning", () => {
    expect(validateAssistantInput({ text: "  فردا با تیم تماس بگیر  ", operation: "actions" })).toEqual({
      text: "فردا با تیم تماس بگیر",
      operation: "actions",
    });
  });

  it("rejects empty text and unknown operations", () => {
    expect(() => validateAssistantInput({ text: " ", operation: "ask" })).toThrow("متنی");
    expect(() => validateAssistantInput({ text: "سلام", operation: "agent" })).toThrow("پشتیبانی");
  });

  it("enforces the assistant text size limit", () => {
    expect(() => validateAssistantInput({ text: "ا".repeat(20_001), operation: "ask" })).toThrow("۲۰٬۰۰۰");
  });

  it("makes the demo and assistant operation explicit", () => {
    expect(demoAssistantReply("summarize")).toContain("حالت نمایشی");
    expect(buildSystemPrompt("actions")).toContain("اقدام");
  });
});

describe("audio validation", () => {
  it("accepts browser-recorded audio/webm with codec metadata", () => {
    const file = new File(["sample"], "voice.webm", { type: "audio/webm;codecs=opus" });
    expect(() => validateAudioFile(file)).not.toThrow();
  });

  it("rejects empty, oversized, and non-audio files", () => {
    expect(() => validateAudioFile(null)).toThrow(InputError);
    expect(() => validateAudioFile(new File([], "empty.mp3", { type: "audio/mpeg" }))).toThrow(InputError);

    const oversized = new File(["x"], "large.mp3", { type: "audio/mpeg" });
    Object.defineProperty(oversized, "size", { value: 20 * 1024 * 1024 + 1 });
    expect(() => validateAudioFile(oversized)).toThrow("۲۰ مگابایت");
    expect(() => validateAudioFile(new File(["x"], "voice.txt", { type: "text/plain" }))).toThrow("قالب");
  });

  it("identifies demo transcription as illustrative rather than generated", () => {
    expect(DEMO_TRANSCRIPT).toContain("حالت نمایشی");
  });
});

describe("provider integrations", () => {
  const chatResponse = () => Response.json({
    choices: [{ message: { content: "یک خلاصه کوتاه." } }],
  });

  it("sends Persian audio to the configured transcription model", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ text: "سلام، حالت چطور است؟" }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["audio"], "voice.webm", { type: "audio/webm" });

    await expect(transcribeAudio(file)).resolves.toEqual({
      text: "سلام، حالت چطور است؟",
      demo: false,
    });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/audio/transcriptions");
    expect(options?.headers).toEqual({ Authorization: "Bearer test-key" });
    const form = options?.body as FormData;
    expect(form.get("language")).toBe("fa");
    expect(form.get("model")).toBe("whisper-1");
    expect(form.get("response_format")).toBe("json");
  });

  it.each([
    ["https://llm.nexiant.ai", "https://llm.nexiant.ai/v1/audio/transcriptions"],
    ["https://llm.nexiant.ai/v1/", "https://llm.nexiant.ai/v1/audio/transcriptions"],
  ])("sends audio to LiteLLM at %s with its own key and model", async (baseUrl, expectedUrl) => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("LITELLM_BASE_URL", baseUrl);
    vi.stubEnv("LITELLM_API_KEY", "proxy-test-key");
    vi.stubEnv("LITELLM_STT_MODEL", "company-whisper");
    vi.stubEnv("OPENAI_API_KEY", "different-key");
    vi.stubEnv("OPENAI_STT_MODEL", "different-model");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: " متن " }));
    vi.stubGlobal("fetch", fetchMock);
    const file = new File(["audio"], "voice.mp3", { type: "audio/mpeg" });

    await expect(transcribeAudio(file)).resolves.toEqual({ text: "متن", demo: false });
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(expectedUrl);
    expect(options?.headers).toEqual({ "x-litellm-api-key": "proxy-test-key" });
    const form = options?.body as FormData;
    expect(form.get("file")).toEqual(file);
    expect(form.get("model")).toBe("company-whisper");
    expect(form.get("response_format")).toBe("json");
    expect(form.get("language")).toBe("fa");
  });

  it("uses whisper-1 by default for LiteLLM transcription", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("LITELLM_BASE_URL", "https://proxy.example");
    vi.stubEnv("LITELLM_API_KEY", "proxy-test-key");
    vi.stubEnv("LITELLM_STT_MODEL", "");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ text: "متن" }));
    vi.stubGlobal("fetch", fetchMock);
    await transcribeAudio(new File(["audio"], "voice.mp3", { type: "audio/mpeg" }));
    expect((fetchMock.mock.calls[0][1]?.body as FormData).get("model")).toBe("whisper-1");
  });

  it("does not claim to call a provider when credentials are missing", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("OPENAI_API_KEY", "");
    await expect(transcribeAudio(new File(["audio"], "voice.mp3", { type: "audio/mpeg" })))
      .rejects.toMatchObject({ status: 503 });
  });

  it("sends the selected operation and text to chat completions", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(chatResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(requestAssistantReply("یک متن فارسی", "summarize")).resolves.toEqual({
      text: "یک خلاصه کوتاه.",
      demo: false,
    });
    const [, options] = fetchMock.mock.calls[0];
    const payload = JSON.parse(String(options?.body)) as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(payload.messages[0].content).toContain("خلاصه");
    expect(payload.messages[1]).toEqual({ role: "user", content: "یک متن فارسی" });
  });

  it.each([
    ["https://proxy.example", "https://proxy.example/v1/chat/completions"],
    ["https://proxy.example/v1/", "https://proxy.example/v1/chat/completions"],
  ])("routes real chat via LiteLLM at %s while transcription stays in demo mode", async (baseUrl, expectedUrl) => {
    vi.stubEnv("VOXLY_DEMO_MODE", "true");
    vi.stubEnv("VOXLY_CHAT_DEMO_MODE", "false");
    vi.stubEnv("LITELLM_BASE_URL", baseUrl);
    vi.stubEnv("LITELLM_API_KEY", "proxy-test-key");
    vi.stubEnv("LITELLM_MODEL_NAME", "proxy-model");
    vi.stubEnv("OPENAI_API_KEY", "different-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(chatResponse());
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(new File(["audio"], "voice.mp3", { type: "audio/mpeg" })))
      .resolves.toEqual({ text: DEMO_TRANSCRIPT, demo: true });
    await expect(requestAssistantReply("متن", "summarize"))
      .resolves.toEqual({ text: "یک خلاصه کوتاه.", demo: false });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(expectedUrl);
    expect(options?.headers).toMatchObject({ Authorization: "Bearer proxy-test-key" });
    expect(JSON.parse(String(options?.body)).model).toBe("proxy-model");
  });

  it("uses MODEL_NAME when the LiteLLM-specific model is unset", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("LITELLM_BASE_URL", "https://proxy.example");
    vi.stubEnv("LITELLM_API_KEY", "proxy-test-key");
    vi.stubEnv("LITELLM_MODEL_NAME", "");
    vi.stubEnv("MODEL_NAME", "company-model");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(chatResponse());
    vi.stubGlobal("fetch", fetchMock);
    await requestAssistantReply("متن", "ask");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).model).toBe("company-model");
  });

  it("rejects incomplete or insecure proxy configuration without calling a provider", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("LITELLM_BASE_URL", "https://proxy.example");
    vi.stubEnv("LITELLM_API_KEY", "");
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestAssistantReply("متن", "ask")).rejects.toMatchObject({ status: 503 });
    await expect(transcribeAudio(new File(["audio"], "voice.mp3", { type: "audio/mpeg" })))
      .rejects.toMatchObject({ status: 503 });
    vi.stubEnv("LITELLM_BASE_URL", "http://proxy.example");
    vi.stubEnv("LITELLM_API_KEY", "proxy-test-key");
    await expect(requestAssistantReply("متن", "ask")).rejects.toMatchObject({ status: 503 });
    await expect(transcribeAudio(new File(["audio"], "voice.mp3", { type: "audio/mpeg" })))
      .rejects.toMatchObject({ status: 503 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not return provider error details that might contain credentials or private content", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ error: { message: "private-token and transcript" } }, { status: 401 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestAssistantReply("متن", "ask")).rejects.toThrow("401");
    await expect(requestAssistantReply("متن", "ask")).rejects.not.toThrow("private-token");
  });
});
