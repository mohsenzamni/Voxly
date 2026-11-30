# Voxly

Voxly is a Persian-first voice notes and AI assistant web app. It is an installable, responsive PWA built with Next.js, TypeScript, and plain CSS. A web app keeps microphone and file-upload workflows available on phones without requiring separate iOS and Android codebases. The server-side API keeps provider credentials out of the browser.

## What works

- Record audio from a supported browser or upload an audio file, then review and edit the Persian transcript.
- Save, reopen, copy, share, and delete notes. Notes live in this browser's local storage; Voxly does not keep a server-side library.
- Ask a question about text, summarize it, extract action items, or rewrite it in Persian.
- Use a clearly marked demo mode when provider credentials are unavailable.
- Use a Persian RTL interface with direction-aware text fields, Persian date formatting, and an installable PWA manifest.

## Requirements

- Node.js 20.9 or newer and npm.
- For real assistant responses and transcription, access to a LiteLLM proxy or an OpenAI-compatible provider with the corresponding models.
- Optional local Persian STT: 64-bit Python 3.10–3.12. The pinned PyAV 14.2.0 avoids the PyAV 19 incompatibility with faster-whisper.
- Microphone recording requires HTTPS or `localhost` and browser microphone permission. Audio upload works where the browser supports the selected file.

## Setup

```sh
npm install
cp .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The example configuration enables demo mode: it returns visibly simulated sample transcription and assistant answers, not results from an AI provider.

### LiteLLM chat and transcription

Put your proxy's URL and key in the ignored `.env.local` file, not in source control:

```dotenv
VOXLY_DEMO_MODE=false
VOXLY_CHAT_DEMO_MODE=false
VOXLY_STT_DEMO_MODE=false
LITELLM_BASE_URL=https://llm.nexiant.ai/v1
LITELLM_API_KEY=your-proxy-key
LITELLM_MODEL_NAME=your-chat-model
LITELLM_STT_MODEL=whisper-1
```

Replace the example key and chat model with your own values. Both models must be exposed by your proxy; `MODEL_NAME` is also accepted if `LITELLM_MODEL_NAME` is unset. Restart the server after changing environment variables. A proxy root URL uses `/v1` as its API base; a URL with a path (such as `/v1`) is used directly. The proxy must expose OpenAI-compatible chat-completions and audio-transcription APIs. Transcription uses the `x-litellm-api-key` header and requests JSON with a Persian language hint. Set `VOXLY_STT_DEMO_MODE=true` to use sample transcription without sending audio to the proxy.

### OpenAI or another transcription provider

To use OpenAI or another compatible provider instead, remove `LITELLM_BASE_URL` and `LITELLM_API_KEY` and configure `OPENAI_API_KEY`, `OPENAI_BASE_URL`, and the appropriate model names. Set `VOXLY_DEMO_MODE=false` to enable both capabilities unless the individual flags override it. The API keys are used only by the server and must never be added to client-side environment variables. Use trusted HTTPS endpoints.

### Self-hosted Persian STT fallback

`POST /api/transcribe` remains the only audio endpoint used by the browser. The Next.js server first calls the configured OpenAI-compatible or LiteLLM STT provider; on a timeout, network/server error, or malformed provider response, it calls the Python service when enabled. Voxly validates the file before either provider is called, and provider-side client errors do not trigger fallback. If both providers fail, the API returns HTTP 503. Demo mode remains explicit and does not call either provider.

The independent FastAPI service uses faster-whisper/CTranslate2 and defaults to `MohammadBeigi/faster-whisper-large-v3-turbo-persian-int8`, CPU, int8, Persian (`fa`), and beam size 5. It loads the model once at startup and reuses it. The model weights are downloaded on first startup and stored in the Hugging Face cache, not in this repository. It accepts the same supported audio MIME types and 20 MiB limit as Voxly, enforces a 10-minute maximum, uses VAD, processes one inference at a time, and removes its temporary upload after processing. `/health` reports `{"ready":true}` only after model load; otherwise it returns HTTP 503 with `{"ready":false}`.

#### Windows setup

In the repository root, copy the example configuration, create and activate a virtual environment, then install the pinned service dependencies:

```powershell
Copy-Item .env.example .env.local
py -3.12 -m venv services/local-stt/.venv
.\services\local-stt\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
python -m pip install -r services/local-stt/requirements.txt
```

In `.env.local`, configure `VOXLY_DEMO_MODE=false`, `VOXLY_STT_DEMO_MODE=false`, and `VOXLY_LOCAL_STT_ENABLED=true`. Set the remote provider credentials as needed; if they are absent or the remote is unavailable, the local service can handle transcription. Keep this file private and do not commit it.

Start the local service in one PowerShell window:

```powershell
python -m uvicorn app:app --app-dir services/local-stt --env-file .env.local --host 127.0.0.1 --port 8001
```

Verify readiness in another window:

```powershell
Invoke-RestMethod http://127.0.0.1:8001/health
```

Start Voxly in another terminal with `npm install` (if needed) and `npm run dev`. The Next.js process reads the same `.env.local`; the Python service reads its `STT_*` settings from that file when Uvicorn starts. The Python service can also be started independently with environment variables set in its process. For other operating systems, create/activate a virtual environment and run the equivalent `uvicorn app:app --app-dir services/local-stt --env-file .env.local --host 127.0.0.1 --port 8001` command.

The service binds to loopback by default and requires no localhost credential. If you expose it beyond localhost, use HTTPS and set the same random `STT_API_TOKEN` in the service and `VOXLY_LOCAL_STT_API_KEY` in the Next.js server environment. Do not expose the unauthenticated service directly to an untrusted network.

## Configuration

| Variable | Purpose | Default |
| --- | --- | --- |
| `OPENAI_API_KEY` | Server-side key for transcription and chat requests | unset |
| `OPENAI_BASE_URL` | OpenAI-compatible API base URL | `https://api.openai.com/v1` |
| `OPENAI_STT_MODEL` | Audio transcription model | `whisper-1` |
| `OPENAI_CHAT_MODEL` | Assistant chat-completions model | `gpt-4o-mini` |
| `LITELLM_BASE_URL` | Optional LiteLLM proxy root or API base URL for chat and transcription | unset |
| `LITELLM_API_KEY` | Server-side LiteLLM proxy key | unset |
| `LITELLM_MODEL_NAME` | Proxy model name; falls back to `MODEL_NAME` | `minimax-m2.7-highspeed` |
| `LITELLM_STT_MODEL` | Proxy audio transcription model | `whisper-1` |
| `VOXLY_DEMO_MODE` | Default demo mode for both capabilities | `false` |
| `VOXLY_CHAT_DEMO_MODE` | Override demo mode for chat only | inherits `VOXLY_DEMO_MODE` |
| `VOXLY_STT_DEMO_MODE` | Override demo mode for transcription only | inherits `VOXLY_DEMO_MODE` |
| `VOXLY_LOCAL_STT_ENABLED` | Enable local STT after an eligible remote-provider failure | `false` |
| `VOXLY_LOCAL_STT_BASE_URL` | Server-side local STT service URL | `http://127.0.0.1:8001` |
| `VOXLY_LOCAL_STT_TIMEOUT_MS` | Maximum wait for local transcription (1,000–180,000 ms) | `120000` |
| `VOXLY_LOCAL_STT_API_KEY` | Optional bearer token if the local service is exposed beyond localhost | unset |
| `STT_MODEL_ID` | faster-whisper Hugging Face model ID | `MohammadBeigi/faster-whisper-large-v3-turbo-persian-int8` |
| `STT_DEVICE` | faster-whisper device | `cpu` |
| `STT_COMPUTE_TYPE` | CTranslate2 compute type | `int8` |
| `STT_LANGUAGE` | Transcription language | `fa` |
| `STT_BEAM_SIZE` | Beam search size | `5` |
| `STT_API_TOKEN` | Optional bearer token required by the Python service | unset |

With demo mode disabled and no credentials or local fallback configured, AI endpoints return a clear service-unavailable error; they do not silently pretend to contact a provider. When LiteLLM is configured, both capabilities use its URL and key. The remote transcription request sends the audio file, a Persian language hint, and a vocabulary prompt to the configured provider. Assistant requests send the entered transcript/text and selected operation. Providers may process data according to their own terms and retention policies; do not submit sensitive content unless you accept those terms.

## Development

```sh
npm run dev       # local development server
npm test          # unit tests
npm run lint      # ESLint
npm run typecheck # TypeScript
npm run build     # production build
npm start         # serve a production build
```

## Architecture and privacy

- `app/` contains the RTL user interface, PWA manifest, and route handlers.
- `lib/` contains request validation, provider calls, and demo replies.
- `POST /api/transcribe` validates audio type/size before sending it to the remote STT provider and, for eligible provider failures, the optional local service. The browser never communicates directly with the Python service. Neither server persists uploaded audio or transcript content.
- `services/local-stt/` contains the separately runnable FastAPI service, pinned Python requirements, and mocked-model API tests.
- `POST /api/assistant` validates text and operation before sending it to the configured chat-completions API.
- Notes are stored in browser `localStorage`; clearing browser data removes them. Each note can also be deleted in the library. There is no account, cloud sync, or cross-device backup.
- Provider keys stay on the server. Audio and assistant text are sent only when the user requests transcription or an assistant action. Voxly does not log the content.

## Persian evaluation

For a repeatable manual check, record or upload a short Persian utterance that includes colloquial speech, punctuation pauses, and (optionally) an English product name. Compare the returned text against a human reference, edit the transcript, save/reopen it, and try both summarization and action-item extraction. Use the same audio and reference when comparing configured providers. Voxly has not been evaluated against a formal Persian benchmark; actual transcription quality varies with the model, accent, recording, and noise.

## Limitations

- Real transcription and assistant responses require a valid configured API key, network access, and provider/model availability.
- The first local STT startup downloads model weights and may take a while; large Whisper models can be slow and memory-intensive on CPU. Short audio and a machine with sufficient RAM are recommended. Real transcription quality has not been benchmarked here.
- Demo transcription is fixed sample text and does not analyze the submitted audio; demo answers are illustrative only.
- Audio uploads are limited to 20 MiB and 10 minutes. Recordings stop automatically at 10 minutes; shorter clips are easier to review and use less memory.
- Recording availability and supported codecs vary by browser/device. The app does not currently transcribe continuously, speak responses aloud, sync notes, or provide offline AI processing.
