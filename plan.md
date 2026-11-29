# Voxly --- Product Plan and Implementation Brief

> **Purpose:** Use this document as the primary implementation brief for
> GitHub Copilot.\
> **Execution expectation:** Complete the project in the current working
> session as far as the environment and available credentials allow. Do
> not stop after producing a plan or scaffolding. Make sensible
> engineering decisions, implement a working MVP, run checks, and
> document anything that genuinely cannot be completed.

## 1. Product vision

Build **Voxly**, a Persian-first AI voice assistant that makes
speaking, capturing information, and working with it feel natural.

The product should provide a reliable Persian speech-to-text experience
and an AI assistant that can understand and work with the resulting
text. It should be useful as a real application, not merely a demo that
sends text to an LLM.

The initial experience should work well on a phone. Choose the most
suitable delivery approach---installable PWA, native mobile app, or
hybrid---based on the product requirements and the practical constraints
of this repository. Explain the trade-offs briefly, then make the
decision and proceed without asking the user to choose routine technical
details.

## 2. Core user experience

A user should be able to:

1.  Open Voxly on a phone and start a voice recording or provide an
    audio file.
2.  See a transcription of the audio in Persian.
3.  Review and edit the transcript, then copy, share, or save it.
4.  Send text or a transcript to an AI assistant and receive a useful
    response.
5.  Ask the assistant to summarize content, extract action items,
    organize ideas, rewrite text, or answer questions about supplied
    content.
6.  Find previously saved transcripts and notes.

Prioritize a coherent, polished MVP over a large collection of
incomplete features.

## 3. Persian-first requirements

Persian support is a primary product requirement and must influence
implementation and testing---not just translation of the interface.

-   Use Persian as the default UI language.
-   Support right-to-left layout correctly, including navigation, forms,
    transcript editing, and mixed Persian/English text.
-   Handle common Persian writing conventions, punctuation, numerals,
    and date/time presentation where practical.
-   Consider conversational and colloquial Persian, different accents,
    background noise, and mixed Persian-English speech.
-   Evaluate suitable speech-to-text options rather than assuming that
    any multilingual model provides good Persian transcription.
-   Keep the speech-recognition provider replaceable so alternatives can
    be evaluated later.
-   Make provider limitations visible and avoid claiming accuracy that
    has not been tested.
-   Include a small, repeatable Persian evaluation procedure or sample
    test set if feasible.

## 4. AI capabilities and architecture

Choose an appropriate set of technologies and providers based on the
requirements, the existing repository, implementation effort, cost, and
maintainability. Do not force a particular framework or cloud provider
without a clear reason.

The design should allow the application to use replaceable providers
for:

-   Speech-to-text (STT)
-   Large language models (LLMs)
-   Text-to-speech (TTS), if included in the MVP
-   Embeddings or semantic search, if they provide real value

Keep provider-specific code behind small, clear interfaces where this
meaningfully reduces coupling. Avoid building an elaborate plugin
framework or abstracting every component.

Use structured outputs for operations such as summaries and action-item
extraction when appropriate. Handle model errors, timeouts, unavailable
credentials, and malformed responses gracefully.

Do not implement RAG, agents, vector databases, or complex orchestration
merely because they are popular. Add them only if a concrete MVP use
case requires them. A simple searchable transcript library may be
sufficient initially.

## 5. Product scope and priorities

### Must have --- MVP

-   A usable, responsive, phone-first interface.
-   Audio recording and/or audio-file upload, depending on platform
    capabilities.
-   Persian speech-to-text integration through a real provider or a
    clearly documented local/mock fallback when credentials are
    unavailable.
-   Transcript display, editing, copying, and saving.
-   AI text interaction using a configurable LLM provider.
-   Useful transcript actions such as summarization and action-item
    extraction.
-   A basic history/library for saved transcripts.
-   Clear loading, recording, success, empty, and error states.
-   Basic automated tests and setup documentation.

### Nice to have --- only if time and environment permit

-   Text-to-speech responses.
-   Streaming transcription or assistant responses.
-   Search across saved transcripts.
-   Tags, folders, and richer organization.
-   Semantic search or RAG.
-   Background recording, offline support, or advanced mobile
    integrations.

Do not let optional features prevent a working MVP.

## 6. Engineering expectations

-   Prefer a simple, maintainable architecture and clear module
    boundaries.
-   Follow the conventions of the chosen language and framework.
-   Keep business logic separate from UI and external provider
    integrations where appropriate.
-   Use type checking, input validation, and consistent error handling.
-   Add tests for important business logic and critical user flows.
-   Avoid unnecessary dependencies, speculative abstractions, and
    premature microservices.
-   Never hard-code API keys, passwords, tokens, or other secrets.
-   Provide a safe example configuration file such as `.env.example`.
-   Do not log sensitive audio, transcripts, credentials, or personal
    content unnecessarily.
-   Make data retention and deletion behavior clear to the user.
-   Include accessibility basics and sensible keyboard behavior where
    applicable.

## 7. Git and `.gitignore` requirements

Create a root-level **`.gitignore`** file appropriate to the actual
technologies and tools selected for this project.

`.gitignore` is a plain-text configuration file interpreted by Git. It
is **not** a programming-language file, and it is named exactly
`.gitignore` (not `.ignore`).

At minimum, review and exclude applicable items such as:

-   Environment files containing secrets (for example `.env`,
    `.env.local`, and provider-specific local configuration).
-   Dependency directories and package-manager caches.
-   Python virtual environments, bytecode, and test/lint caches, if
    Python is used.
-   JavaScript/TypeScript, mobile, or web build outputs and generated
    caches, if applicable.
-   IDE/editor metadata and operating-system-generated files.
-   Logs, temporary files, coverage reports, and generated test
    artifacts.
-   Signing keys, certificates, keystores, and other private build
    credentials.

Important rules:

-   Keep safe templates such as `.env.example` tracked. Use an explicit
    exception if a broad ignore pattern would otherwise exclude it.
-   Do not ignore source code, lockfiles, migrations, tests,
    documentation, or required project configuration.
-   Do not blindly copy a generic ignore file. Generate and review
    patterns based on the stack actually selected.
-   Check `git status` before finishing and ensure no secrets or
    generated clutter are staged or committed.
-   If a sensitive file is already tracked, explain that adding it to
    `.gitignore` does not remove it from Git history; take appropriate
    steps only when safe and authorized.
-   Do not add real credentials to `.env.example`; use descriptive
    placeholders.

## 8. Privacy and security

Audio and transcripts may contain sensitive personal information.

-   Request microphone access only when needed and explain its purpose.
-   Make recording state obvious and provide a clear stop/cancel action.
-   Avoid uploading or retaining audio longer than necessary for the
    chosen workflow.
-   Use secure transport for network requests.
-   Keep secrets on the server side when the chosen architecture has a
    backend; never embed private provider keys in a distributable
    client.
-   Validate file type, size, and duration before processing uploads.
-   Provide a way to delete saved content.
-   Document which external AI providers receive audio or text and what
    data is sent, to the extent known.

## 9. Execution workflow --- finish in this session

Work autonomously and sequentially:

1.  Inspect the repository, existing files, Git status, and available
    tooling.
2.  Identify constraints that could affect the implementation, including
    platform, microphone, audio-file, deployment, and
    provider-credential limitations.
3.  Choose a practical stack and architecture. Record the key decisions
    briefly in the README or an architecture note.
4.  Create or update the project structure, `.gitignore`, example
    environment configuration, and documentation.
5.  Implement the end-to-end MVP---not just isolated components or
    placeholder screens.
6.  Add tests for critical logic and user flows.
7.  Run formatting, linting, type checks, tests, and build checks that
    are available.
8.  Fix issues found by those checks. Do not claim a check passed unless
    it was actually run successfully.
9.  Review the final Git diff and `git status` for accidental secrets,
    generated files, or unrelated changes.
10. Update the README with setup, run, test, provider configuration, and
    known limitations.

Do not stop to ask for approval on ordinary implementation choices. If a
decision is genuinely blocked, choose the safest reasonable fallback,
document it, and continue. Do not fabricate API credentials or pretend
an external provider works without valid configuration.

If credentials are unavailable, still implement the provider
integration, configuration validation, useful error messages, and a
clearly identified mock/demo mode so the rest of the application can be
run and tested. Make it obvious which behavior is real and which is
simulated.

If the session or environment imposes a hard limit, prioritize a
runnable end-to-end MVP and report exactly what remains. Do not claim
the entire product is complete if it is not.

## 10. Definition of done

The task is complete for this session when:

-   The chosen application can be started locally using documented
    instructions.
-   A user can complete the implemented core flow from audio input to
    transcript and AI-assisted action, subject to configured provider
    credentials.
-   Persian and RTL behavior have been checked in the actual interface.
-   The `.gitignore` matches the selected stack and preserves safe
    example configuration.
-   Critical tests and available quality checks have been run, with
    results reported accurately.
-   The README explains architecture choices, setup, environment
    variables, tests, provider configuration, privacy considerations,
    and known limitations.

## 11. Final report

At the end, provide a concise report containing:

1.  The platform and technology choices, with short reasons.
2.  What was implemented and which end-to-end flows work.
3.  Which STT, LLM, and optional TTS providers are integrated.
4.  How to configure credentials and run the project.
5.  Tests, linting, type checks, and builds actually executed, with
    their results.
6.  Persian-specific behavior tested and any known limitations.
7.  Any incomplete work or blockers, stated plainly.
8.  The most valuable next steps after the MVP.

**Guiding principle:** Make Voxly genuinely useful for Persian-speaking
users. Prefer a small, working, well-tested product over an ambitious
but unfinished architecture.
