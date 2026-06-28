# JobAgent Pro

AI-assisted Chrome MV3 extension scaffold with a persistent side panel, per-tab sessions, page reading, form filling, local settings/profile storage, and job activity export.

## Run

```bash
npm install
npm run typecheck
npm run build
```

Load the built extension from:

```text
/Users/jalendarreddy/Documents/browser extstion/dist
```

Open `chrome://extensions`, enable Developer mode, choose **Load unpacked**, and select the `dist` folder.

## What is implemented

- Manifest V3 extension with Chrome Side Panel API.
- React + TypeScript side panel with session tabs, agent chat log, task queue, command bar, profile editor, settings, and job log.
- Chat-first command flow: messages like `apply`, `read this job`, `check ATS score`, and `create resume` read the active URL automatically and perform safe local actions before calling a remote/local LLM.
- AI mode settings for Local built-in chat, Ollama, OpenAI/ChatGPT API, Codex-style OpenAI model usage, Anthropic, and custom endpoints.
- Model discovery from Settings: Ollama loads installed local models, OpenAI/Codex loads available API models after an API key is entered, Anthropic shows supported defaults, and custom endpoints can expose `/models`.
- Model connection test automatically loads available models so users select from a dropdown instead of typing model IDs.
- Profile validation with visible save success/error messages.
- Resume upload for TXT, PDF, and DOCX files; uploaded resumes are saved locally in Chrome storage.
- Resume reader that extracts detected skills into the profile.
- Automatic job description reading from the current tab for ATS scoring and resume creation.
- Job-description cleaning that keeps sections such as Description, What you'll do, What you'll need, Responsibilities, Qualifications, Skills, Benefits, and Compensation while removing obvious page boilerplate.
- ATS-style scoring with matched/missing keywords and recruiter-style summary.
- Tailored resume generation, local version saving, text download, and best-effort upload to standard resume file fields on the active page.
- Background service worker with tab-aware session manager using `chrome.storage.session`.
- LLM abstraction for Ollama, OpenAI/Codex, Anthropic, and custom endpoints.
- Bounded ReAct-style agent loop that observes the current tab, asks the configured provider for a JSON action, executes supported actions, and logs results.
- Content scripts for visible text extraction, job detail detection, login/form detection, field classification, click/scroll/wait/fill/submit actions, and page overlay feedback.
- Local profile/settings/job-log storage with CSV export via Chrome downloads.
- Credential vault utility using PIN-derived AES-GCM encryption.
- Static offscreen PDF generator fallback for basic resume PDF output.

## Current limits

- The agent does not submit applications without an LLM action instructing it to do so.
- A Chrome extension cannot directly run the Codex CLI. Use OpenAI/ChatGPT API mode, or expose a local CLI/model wrapper through Custom endpoint.
- XLSX export and full styled PDF resume layout are represented by safe local fallbacks in this v1; no vulnerable PDF/Excel dependencies are installed.
- Site-specific scrapers are heuristic in this first build; generic extraction/fill works across unknown job sites.
- Some ATS websites block scripted file uploads; when that happens, download the generated resume and upload it manually.
