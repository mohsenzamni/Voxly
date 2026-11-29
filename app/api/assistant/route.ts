import { NextResponse } from "next/server";
import {
  requestAssistantReply,
  ProviderError,
} from "@/lib/providers";
import { validateAssistantInput } from "@/lib/assistant";

export const runtime = "nodejs";
export const maxDuration = 75;

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "فرمت درخواست معتبر نیست." }, { status: 400 });
  }

  let input;
  try {
    input = validateAssistantInput(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "درخواست معتبر نیست.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  try {
    return NextResponse.json(await requestAssistantReply(input.text, input.operation));
  } catch (error) {
    if (error instanceof ProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return NextResponse.json({ error: "دستیار در حال حاضر پاسخ‌گو نیست. دوباره تلاش کنید." }, { status: 500 });
  }
}
