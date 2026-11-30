import { NextResponse } from "next/server";
import {
  InputError,
  MAX_AUDIO_BYTES,
  ProviderError,
  transcribeAudio,
  validateAudioFile,
} from "@/lib/providers";

export const runtime = "nodejs";
export const maxDuration = 240;
const MAX_MULTIPART_BYTES = MAX_AUDIO_BYTES + 128 * 1024;

async function readFormDataWithinLimit(request: Request): Promise<FormData> {
  if (!request.body) throw new InputError("درخواست فایل صوتی خالی است.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_MULTIPART_BYTES) {
        await reader.cancel();
        throw new InputError("حجم فایل نباید بیشتر از ۲۰ مگابایت باشد.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const boundedRequest = new Request(request.url, {
    method: request.method,
    headers: request.headers,
    body,
  });
  return boundedRequest.formData();
}

export async function POST(request: Request) {
  try {
    const declaredLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > MAX_MULTIPART_BYTES) {
      return NextResponse.json({ error: "حجم فایل نباید بیشتر از ۲۰ مگابایت باشد." }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await readFormDataWithinLimit(request);
    } catch (error) {
      if (error instanceof InputError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return NextResponse.json({ error: "فرمت درخواست معتبر نیست." }, { status: 400 });
    }

    const candidate = form.get("file");
    const file = candidate instanceof File ? candidate : null;
    validateAudioFile(file);
    return NextResponse.json(await transcribeAudio(file));
  } catch (error) {
    if (error instanceof InputError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof ProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "پردازش فایل صوتی ناموفق بود. دوباره تلاش کنید." }, { status: 500 });
  }
}
