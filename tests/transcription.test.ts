import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/transcribe/route";
import { transcribeAudio } from "../lib/providers";

const audioFile = () => new File(["audio"], "speech.wav", { type: "audio/wav" });

function enableRemoteAndLocal() {
  vi.stubEnv("VOXLY_DEMO_MODE", "false");
  vi.stubEnv("VOXLY_STT_DEMO_MODE", "false");
  vi.stubEnv("OPENAI_API_KEY", "remote-test-key");
  vi.stubEnv("VOXLY_LOCAL_STT_ENABLED", "true");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("local transcription fallback", () => {
  it("uses the remote provider first and skips fallback on success", async () => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ text: "متن از ارائه‌دهنده اصلی" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).resolves.toEqual({
      text: "متن از ارائه‌دهنده اصلی",
      demo: false,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.openai.com/v1/audio/transcriptions");
  });

  it("maps a successful local response to Voxly's existing response contract", async () => {
    enableRemoteAndLocal();
    vi.stubEnv("VOXLY_LOCAL_STT_BASE_URL", "http://127.0.0.1:8001/");
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: "upstream unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        text: "متن رونویسی محلی",
        language: "fa",
        duration: 12.5,
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).resolves.toEqual({
      text: "متن رونویسی محلی",
      demo: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe("http://127.0.0.1:8001/transcribe");
    const localForm = fetchMock.mock.calls[1][1]?.body as FormData;
    expect(localForm.get("file")).toBeTruthy();
  });

  it("returns service unavailable when both providers fail", async () => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: "remote unavailable" }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ detail: "model unavailable" }, { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).rejects.toMatchObject({
      status: 503,
      message: expect.stringContaining("در دسترس نیست"),
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("falls back when the remote provider returns a malformed success response", async () => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ text: "" }))
      .mockResolvedValueOnce(Response.json({
        text: "متن محلی",
        language: "fa",
        duration: 1,
      }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).resolves.toEqual({
      text: "متن محلی",
      demo: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("preserves remote errors when local fallback is disabled", async () => {
    vi.stubEnv("VOXLY_DEMO_MODE", "false");
    vi.stubEnv("OPENAI_API_KEY", "remote-test-key");
    vi.stubEnv("VOXLY_LOCAL_STT_ENABLED", "false");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ error: "remote unavailable" }, { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not fallback for ordinary remote client errors", async () => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ error: "invalid audio" }, { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).rejects.toMatchObject({ status: 502 });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not call providers for Voxly audio validation errors", async () => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const form = new FormData();
    form.append("file", new File(["not audio"], "notes.txt", { type: "text/plain" }));

    const response = await POST(new Request("http://localhost/api/transcribe", {
      method: "POST",
      body: form,
    }));
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ["timeout", Object.assign(new Error("timed out"), { name: "TimeoutError" })],
    ["connection failure", new TypeError("fetch failed")],
  ])("returns service unavailable when the local service has a %s", async (_reason, localError) => {
    enableRemoteAndLocal();
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: "remote unavailable" }, { status: 503 }))
      .mockRejectedValueOnce(localError);
    vi.stubGlobal("fetch", fetchMock);

    await expect(transcribeAudio(audioFile())).rejects.toMatchObject({ status: 503 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
