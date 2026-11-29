"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";

type Note = { id: string; text: string; createdAt: string };
type Tab = "studio" | "library";
type Tone = "info" | "success" | "error";
type Operation = "ask" | "summarize" | "actions" | "rewrite";

const STORAGE_KEY = "voxly.notes.v1";
const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_AUDIO_DURATION_SECONDS = 10 * 60;
const operationLabels: Record<Operation, string> = {
  ask: "پرسش",
  summarize: "خلاصه",
  actions: "اقدام‌ها",
  rewrite: "بازنویسی",
};

function Icon({ name, size = 20 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    mic: <><rect x="9" y="2" width="6" height="12" rx="3" /><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8" /></>,
    stop: <rect x="5" y="5" width="14" height="14" rx="3" />,
    file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8m-8 4h8" /></>,
    copy: <><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
    share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="m8.6 10.5 6.8-4m-6.8 7 6.8 4" /></>,
    save: <><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></>,
    trash: <><path d="M3 6h18m-2 0-.9 14H5.9L5 6m4 0V4h6v2m-5 4v6m4-6v6" /></>,
    arrow: <><path d="M7 17 17 7M7 7h10v10" /></>,
    sparkle: <><path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Zm7 12 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z" /></>,
    back: <><path d="m15 18-6-6 6-6" /><path d="M9 12h12" /></>,
  };
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {paths[name] ?? paths.sparkle}
    </svg>
  );
}

function messageFrom(body: unknown, fallback: string): string {
  return body && typeof body === "object" && "error" in body && typeof body.error === "string"
    ? body.error
    : fallback;
}

export default function Home() {
  const [tab, setTab] = useState<Tab>("studio");
  const [transcript, setTranscript] = useState("");
  const [notes, setNotes] = useState<Note[]>([]);
  const [notesLoaded, setNotesLoaded] = useState(false);
  const [status, setStatus] = useState<{ text: string; tone: Tone } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState("");
  const [assistantReply, setAssistantReply] = useState<{ text: string; demo: boolean } | null>(null);
  const [activeOperation, setActiveOperation] = useState<Operation>("summarize");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRecordingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          // Read browser-only storage after hydration to keep server and first client render identical.
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setNotes(parsed.filter((note): note is Note =>
            note && typeof note.id === "string" && typeof note.text === "string" &&
            typeof note.createdAt === "string" && Number.isFinite(Date.parse(note.createdAt)),
          ));
        }
      }
    } catch {
      setStatus({ text: "یادداشت‌های ذخیره‌شده خوانده نشدند. فضای ذخیره‌سازی مرورگر را بررسی کنید.", tone: "error" });
    } finally {
      setNotesLoaded(true);
    }
  }, []);

  const updateNotes = (next: Note[]) => {
    setNotes(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setRecordingSeconds((seconds) => {
        const next = seconds + 1;
        if (next >= MAX_AUDIO_DURATION_SECONDS) {
          const recorder = recorderRef.current;
          if (recorder?.state === "recording") {
            setStatus({ text: "به سقف ۱۰ دقیقه‌ای ضبط رسیدیم؛ صدا برای رونویسی فرستاده می‌شود.", tone: "info" });
            recorder.stop();
          }
          return MAX_AUDIO_DURATION_SECONDS;
        }
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isRecording]);

  const transcribe = useCallback(async (file: File) => {
    setBusy(true);
    setAssistantReply(null);
    setStatus({ text: "در حال تبدیل صدا به متن فارسی…", tone: "info" });
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/transcribe", { method: "POST", body: form });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(messageFrom(result, "رونویسی انجام نشد."));
      if (!result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string") {
        throw new Error("پاسخ رونویسی معتبر نیست.");
      }
      setTranscript(result.text);
      setStatus({
        text: "demo" in result && result.demo
          ? "متن نمونه در حالت نمایشی — فایل صوتی شما تحلیل نشد."
          : "رونویسی آماده است؛ متن را بازبینی و ویرایش کنید.",
        tone: "success",
      });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : "رونویسی انجام نشد.", tone: "error" });
    } finally {
      setBusy(false);
    }
  }, []);

  const releaseMicrophone = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setStatus({ text: "ضبط صدا در این مرورگر پشتیبانی نمی‌شود. به‌جای آن فایل صوتی بارگذاری کنید.", tone: "error" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferredType = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
        .find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, preferredType ? { mimeType: preferredType } : undefined);
      chunksRef.current = [];
      discardRecordingRef.current = false;
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
        releaseMicrophone();
        setIsRecording(false);
        setStatus({ text: "هنگام ضبط صدا خطایی رخ داد. دوباره تلاش کنید.", tone: "error" });
      };
      recorder.onstop = () => {
        releaseMicrophone();
        setIsRecording(false);
        if (discardRecordingRef.current) return;
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type });
        if (!blob.size) {
          setStatus({ text: "صدایی ضبط نشد. دوباره تلاش کنید.", tone: "error" });
          return;
        }
        void transcribe(new File([blob], `voxly-recording.${type.includes("mp4") ? "m4a" : "webm"}`, { type }));
      };
      recorderRef.current = recorder;
      recorder.start();
      setRecordingSeconds(0);
      setIsRecording(true);
      setStatus({ text: "در حال ضبط — برای پایان و رونویسی، دکمه توقف را بزنید.", tone: "info" });
    } catch (error) {
      releaseMicrophone();
      const denied = error instanceof DOMException && error.name === "NotAllowedError";
      setStatus({
        text: denied ? "اجازه دسترسی به میکروفون داده نشد. از بارگذاری فایل صوتی استفاده کنید." : "میکروفون در دسترس نیست. اتصال یا تنظیمات مرورگر را بررسی کنید.",
        tone: "error",
      });
    }
  };

  const stopRecording = (discard = false) => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    discardRecordingRef.current = discard;
    if (discard) {
      setIsRecording(false);
      releaseMicrophone();
      setStatus({ text: "ضبط لغو شد.", tone: "info" });
    }
    recorder.stop();
  };

  useEffect(() => () => {
    discardRecordingRef.current = true;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const checkAudioDuration = (file: File) => new Promise<number>((resolve, reject) => {
    const audio = new Audio();
    const objectUrl = URL.createObjectURL(file);
    const cleanup = () => {
      window.clearTimeout(timer);
      URL.revokeObjectURL(objectUrl);
      audio.onloadedmetadata = null;
      audio.onerror = null;
    };
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const duration = audio.duration;
      cleanup();
      if (!Number.isFinite(duration)) reject(new Error("مدت فایل صوتی قابل بررسی نیست."));
      else resolve(duration);
    };
    audio.onerror = () => {
      cleanup();
      reject(new Error("مرورگر نمی‌تواند مدت این فایل را بررسی کند؛ فایل MP3، WAV، M4A، OGG یا WebM انتخاب کنید."));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error("بررسی مدت فایل بیش از حد طول کشید. دوباره تلاش کنید."));
    }, 10_000);
    audio.src = objectUrl;
  });

  const handleFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      setStatus({ text: "حجم فایل نباید بیشتر از ۲۰ مگابایت باشد.", tone: "error" });
      return;
    }
    if (!file.type.startsWith("audio/")) {
      setStatus({ text: "فایل انتخاب‌شده صوتی نیست؛ یک فایل صوتی پشتیبانی‌شده انتخاب کنید.", tone: "error" });
      return;
    }
    setBusy(true);
    setStatus({ text: "در حال بررسی فایل صوتی…", tone: "info" });
    try {
      const duration = await checkAudioDuration(file);
      if (duration > MAX_AUDIO_DURATION_SECONDS) {
        setStatus({ text: "مدت فایل نباید بیشتر از ۱۰ دقیقه باشد. فایل را به چند بخش کوتاه‌تر تقسیم کنید.", tone: "error" });
        return;
      }
      await transcribe(file);
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : "بررسی فایل صوتی انجام نشد.", tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const requestAssistant = async (operation: Operation) => {
    if (!transcript.trim()) {
      setStatus({ text: "ابتدا متن را بنویسید یا یک فایل صوتی را رونویسی کنید.", tone: "error" });
      return;
    }
    if (operation === "ask" && !assistantPrompt.trim()) {
      setStatus({ text: "برای پاسخ‌گرفتن، پرسشت را در کادر دستیار بنویس.", tone: "error" });
      return;
    }
    setActiveOperation(operation);
    setAssistantBusy(true);
    setAssistantReply(null);
    setStatus({ text: "دستیار در حال آماده‌کردن پاسخ است…", tone: "info" });
    const text = assistantPrompt.trim()
      ? `${transcript.trim()}\n\nدرخواست کاربر: ${assistantPrompt.trim()}`
      : transcript.trim();
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, operation }),
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error(messageFrom(result, "پاسخ دستیار دریافت نشد."));
      if (!result || typeof result !== "object" || !("text" in result) || typeof result.text !== "string") {
        throw new Error("پاسخ دستیار معتبر نیست.");
      }
      const demo = "demo" in result && result.demo === true;
      setAssistantReply({ text: result.text, demo });
      setStatus({
        text: demo ? "پاسخ نمونه در حالت نمایشی — متنی به مدل هوش مصنوعی فرستاده نشد." : "پاسخ دستیار آماده است.",
        tone: "success",
      });
    } catch (error) {
      setStatus({ text: error instanceof Error ? error.message : "پاسخ دستیار دریافت نشد.", tone: "error" });
    } finally {
      setAssistantBusy(false);
    }
  };

  const saveNote = () => {
    if (!transcript.trim()) {
      setStatus({ text: "متنی برای ذخیره‌کردن وجود ندارد.", tone: "error" });
      return;
    }
    const note: Note = { id: crypto.randomUUID(), text: transcript.trim(), createdAt: new Date().toISOString() };
    const saved = updateNotes([note, ...notes]);
    setStatus(saved
      ? { text: "یادداشت روی همین دستگاه ذخیره شد.", tone: "success" }
      : { text: "ذخیره‌سازی مرورگر انجام نشد؛ فضای خالی دستگاه را بررسی کنید.", tone: "error" });
  };

  const copyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(transcript);
      setStatus({ text: "متن کپی شد.", tone: "success" });
    } catch {
      setStatus({ text: "کپی خودکار ممکن نیست؛ متن را انتخاب و کپی کنید.", tone: "error" });
    }
  };

  const shareTranscript = async () => {
    try {
      if (navigator.share) await navigator.share({ title: "یادداشت Voxly", text: transcript });
      else {
        await navigator.clipboard.writeText(transcript);
        setStatus({ text: "اشتراک‌گذاری در دسترس نیست؛ متن کپی شد.", tone: "success" });
        return;
      }
      setStatus({ text: "متن برای اشتراک‌گذاری آماده شد.", tone: "success" });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setStatus({ text: "اشتراک‌گذاری انجام نشد.", tone: "error" });
    }
  };

  const openNote = (note: Note) => {
    setTranscript(note.text);
    setAssistantReply(null);
    setTab("studio");
    setStatus({ text: "یادداشت برای ویرایش باز شد.", tone: "info" });
  };

  const deleteNote = (id: string) => {
    const deleted = updateNotes(notes.filter((note) => note.id !== id));
    setStatus(deleted
      ? { text: "یادداشت از این دستگاه حذف شد.", tone: "success" }
      : { text: "یادداشت در این جلسه حذف شد، اما مرورگر نتوانست ذخیره‌سازی را به‌روز کند.", tone: "error" });
  };

  const formattedDuration = `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`;

  return (
    <div className="app-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Voxly، صفحه اصلی">
          <span className="brand-mark"><span /><span /><span /><span /><span /></span>
          <span><strong>Voxly</strong><small>صدای شما، روشن‌تر</small></span>
        </Link>
        <div className="topbar-note"><span className="online-dot" /> دستیار فارسی شما</div>
      </header>

      <main id="main-content" className="main-content">
        <section className="welcome">
          <div className="welcome-copy">
            <p className="eyebrow">فضایی برای فکرهای شنیدنی</p>
            <h1>فکرهایت را <span>بلند بگو.</span></h1>
            <p className="welcome-description">صدایت را به متن تبدیل کن، مرتبش کن و از دستیار فارسی کمک بگیر.</p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="art-glow" />
            <span className="art-line line-one" /><span className="art-line line-two" />
            <span className="art-line line-three" /><span className="art-line line-four" />
            <span className="art-line line-five" /><span className="art-line line-six" />
            <div className="art-orbit"><Icon name="sparkle" size={27} /></div>
          </div>
        </section>

        <nav className="tabs" aria-label="بخش‌های برنامه">
          <button type="button" className={`tab ${tab === "studio" ? "active" : ""}`} onClick={() => setTab("studio")}>
            <Icon name="mic" size={18} /> استودیو
          </button>
          <button type="button" className={`tab ${tab === "library" ? "active" : ""}`} onClick={() => setTab("library")}>
            <Icon name="file" size={18} /> یادداشت‌ها <span className="tab-count">{notes.length}</span>
          </button>
        </nav>

        {status && (
          <div className={`status-banner ${status.tone}`} role={status.tone === "error" ? "alert" : "status"} aria-live="polite">
            <span className="status-dot" /> {status.text}
            <button type="button" className="dismiss-status" onClick={() => setStatus(null)} aria-label="بستن پیام">×</button>
          </div>
        )}

        {tab === "studio" ? (
          <div className="studio-grid">
            <section className="card capture-card">
              <div className="section-heading">
                <div><p className="eyebrow">از صدا شروع کن</p><h2>صدایت را ثبت کن</h2></div>
                <span className="step-number">۰۱</span>
              </div>
              <div className={`record-stage ${isRecording ? "recording" : ""}`}>
                <div className="record-halo"><div className="record-center">
                  {isRecording ? <span className="record-equalizer"><i /><i /><i /><i /><i /></span> : <Icon name="mic" size={30} />}
                </div></div>
                <p className="record-title">{isRecording ? "صدایت را می‌شنوم…" : "آماده‌ای؟"}</p>
                <p className="record-caption">{isRecording ? "برای پایان، دکمه توقف را بزن" : "ضبط کوتاه فارسی، نتیجه‌ی بهتری می‌دهد"}</p>
                {isRecording && <span className="record-timer" aria-live="off">{formattedDuration}</span>}
              </div>
              <div className="capture-actions">
                {isRecording ? (
                  <>
                    <button className="button button-danger" onClick={() => stopRecording(false)} type="button">
                      <Icon name="stop" /> پایان ضبط
                    </button>
                    <button className="button button-quiet" onClick={() => stopRecording(true)} type="button">لغو</button>
                  </>
                ) : (
                  <button className="button button-primary record-button" onClick={() => void startRecording()} disabled={busy} type="button">
                    <Icon name="mic" /> شروع ضبط
                  </button>
                )}
              </div>
              <div className="upload-divider"><span /> یا فایل صوتی <span /></div>
              <input ref={fileInputRef} className="visually-hidden" type="file" accept="audio/*,.m4a,.mp3,.wav,.ogg,.webm"
                onChange={(event) => { handleFile(event.target.files?.[0]); event.currentTarget.value = ""; }} />
              <button className="upload-button" type="button" disabled={busy || isRecording} onClick={() => fileInputRef.current?.click()}>
                <Icon name="file" size={18} />
                <span>انتخاب فایل صوتی</span>
                <small>حداکثر ۲۰ مگابایت</small>
                <Icon name="arrow" size={17} />
              </button>
              <p className="privacy-note"><span>◇</span> میکروفون فقط با لمس شما فعال می‌شود؛ Voxly صدا را ذخیره نمی‌کند. ارائه‌دهنده ممکن است طبق سیاست خودش آن را پردازش کند.</p>
            </section>

            <div className="work-column">
              <section className="card transcript-card">
                <div className="section-heading transcript-heading">
                  <div><p className="eyebrow">متن تو، فضای تو</p><h2>رونویسی فارسی</h2></div>
                  <span className="step-number">۰۲</span>
                </div>
                <label className="visually-hidden" htmlFor="transcript">متن رونویسی‌شده، برای ویرایش</label>
                <textarea id="transcript" className="transcript-input" dir="auto" lang="fa" value={transcript}
                  onChange={(event) => setTranscript(event.target.value)} placeholder="متن فارسی اینجا می‌نشیند…&#10;&#10;می‌توانی همین‌جا ویرایشش کنی یا از ابتدا بنویسی."
                  maxLength={20_000} />
                <div className="transcript-footer">
                  <span>{transcript.length.toLocaleString("fa-IR")} نویسه</span>
                  <div className="text-actions">
                    <button type="button" className="icon-button" disabled={!transcript.trim()} onClick={() => void copyTranscript()} aria-label="کپی متن">
                      <Icon name="copy" size={17} />
                    </button>
                    <button type="button" className="icon-button" disabled={!transcript.trim()} onClick={() => void shareTranscript()} aria-label="اشتراک‌گذاری متن">
                      <Icon name="share" size={17} />
                    </button>
                    <button type="button" className="icon-button save-action" disabled={!transcript.trim() || !notesLoaded} onClick={saveNote} aria-label="ذخیره یادداشت">
                      <Icon name="save" size={17} />
                    </button>
                  </div>
                </div>
              </section>

              <section className="card assistant-card">
                <div className="section-heading assistant-heading">
                  <div className="assistant-title"><span className="assistant-icon"><Icon name="sparkle" size={17} /></span>
                    <div><p className="eyebrow">یک قدم فراتر</p><h2>کمک از دستیار</h2></div>
                  </div>
                  <span className="step-number">۰۳</span>
                </div>
                <label className="visually-hidden" htmlFor="assistant-prompt">پرسش یا دستور</label>
                <input id="assistant-prompt" className="assistant-input" value={assistantPrompt}
                  onChange={(event) => setAssistantPrompt(event.target.value)} dir="auto"
                  placeholder="پرسش یا دستور دلخواهت را بنویس…" maxLength={2000}
                  onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void requestAssistant("ask"); } }} />
                <div className="assistant-actions" aria-label="عملیات دستیار">
                  {(["summarize", "actions", "rewrite", "ask"] as Operation[]).map((operation) => (
                    <button type="button" key={operation} className={`action-chip ${activeOperation === operation ? "selected" : ""}`}
                      disabled={assistantBusy || busy || !transcript.trim() || (operation === "ask" && !assistantPrompt.trim())}
                      onClick={() => void requestAssistant(operation)}>
                      {operation === "ask" ? "پاسخ به پرسش" : operationLabels[operation]}
                    </button>
                  ))}
                </div>
                {assistantBusy && <div className="assistant-loading" role="status"><span className="spinner" /> دستیار در حال فکرکردن است…</div>}
                {assistantReply && (
                  <div className={`assistant-result ${assistantReply.demo ? "demo-result" : ""}`}>
                    {assistantReply.demo && <span className="demo-label">نمونه نمایشی</span>}
                    <p dir="auto">{assistantReply.text}</p>
                    <button type="button" className="result-copy" onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(assistantReply.text);
                        setStatus({ text: "پاسخ کپی شد.", tone: "success" });
                      } catch {
                        setStatus({ text: "کپی خودکار ممکن نیست.", tone: "error" });
                      }
                    }}><Icon name="copy" size={15} /> کپی پاسخ</button>
                  </div>
                )}
              </section>
            </div>
          </div>
        ) : (
          <section className="library-section">
            <div className="library-heading">
              <div><p className="eyebrow">همه‌چیز سر جای خودش</p><h2>یادداشت‌های من <span>{notes.length.toLocaleString("fa-IR")}</span></h2></div>
              <button type="button" className="button button-primary library-new" onClick={() => { setTab("studio"); setTranscript(""); }}>
                <Icon name="mic" size={17} /> یادداشت تازه
              </button>
            </div>
            {!notes.length ? (
              <div className="empty-library">
                <div className="empty-icon"><Icon name="file" size={26} /></div>
                <h3>هنوز یادداشتی نداری</h3>
                <p>بعد از ضبط یا نوشتن متن، آن را ذخیره کن تا اینجا پیدایش کنی.</p>
                <button type="button" className="text-link" onClick={() => setTab("studio")}>شروع یادداشت تازه <Icon name="arrow" size={16} /></button>
              </div>
            ) : (
              <div className="notes-list">
                {notes.map((note) => (
                  <article className="note-card" key={note.id}>
                    <div className="note-icon"><Icon name="file" size={19} /></div>
                    <button className="note-content" type="button" onClick={() => openNote(note)}>
                      <span className="note-preview" dir="auto">{note.text.slice(0, 115)}{note.text.length > 115 ? "…" : ""}</span>
                      <span className="note-date">{new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium", timeStyle: "short" }).format(new Date(note.createdAt))}</span>
                    </button>
                    <button type="button" className="icon-button delete-note" aria-label="حذف یادداشت"
                      onClick={() => deleteNote(note.id)}><Icon name="trash" size={17} /></button>
                  </article>
                ))}
              </div>
            )}
            <p className="library-privacy"><span>◇</span> یادداشت‌ها فقط در فضای ذخیره‌سازی همین مرورگر نگه‌داری می‌شوند.</p>
          </section>
        )}

        <footer className="app-footer"><span>با حوصله گوش می‌دهیم.</span><span className="footer-dot">·</span><span>ساخته‌شده برای فارسی</span></footer>
      </main>
    </div>
  );
}
