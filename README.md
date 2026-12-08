# Daleel (دليل): tax facilitation assistant, concept demo

An assistant in Egyptian Arabic and English that helps small businesses, freelancers and online sellers understand Egypt's tax facilitation packages: which apply to them, what they would pay, and how to register. It also gives the Ministry of Finance and the Tax Authority a live view of where people get stuck.

This is a concept demo. Figures are illustrative and do not replace the Egyptian Tax Authority.

## What works

| Screen | What it shows |
|---|---|
| Ask (`/`) | Chat with cited answers. Each source shows its effective date, and the assistant warns when a measure has expired. It offers 3 follow-up questions and hands off to the Tax Authority (hotline 16395) when unsure. Voice input works in Chrome. |
| Calculate (`/#check`) | Eligibility checker and savings calculator using the Law 6/2025 bands, a revenue estimator for online sellers, and a printable one-page report. Runs entirely in the browser. |
| Register (`/#register`) | Registration steps with documents and legal references. |
| More (`/#more`) | Why register, plus the product roadmap with mockups (WhatsApp, OCR, reminders, staff and accountant mode). |
| Dashboard (`/dashboard`) | Anonymous analytics: confusion points, registration funnel, activity, governorate, and policy feedback. |

Demo links: `/?sample=1#check` pre-fills an example online seller; add `&lang=en` for English.

## How it works

- **Model:** Groq free tier (`openai/gpt-oss-120b`, falling back to `llama-3.3-70b-versatile` and `openai/gpt-oss-20b`). `llama-3.1-8b-instant` rewrites dialect questions into search keywords.
- **Grounding:** `kb/kb.json` holds bilingual entries. Each one has a source, an effective date and a status (in force, expiring, expired, announced). BM25 keyword search picks the top 5 entries for each question.
- **Numbers never come from the model:** `kb/rules.json` holds the rates, thresholds and steps, each with its legal reference, and the browser computes the results.
- **Privacy:** analytics store only the topic, language and any activity or governorate the user chose to share. No question text, no figures, no IDs.
- **No dependencies:** plain Node 18+. `lib/app.mjs` handles every request; `server.mjs` runs it locally and `api/index.mjs` runs it as a Vercel function.

## Deploy (Vercel)

`public/` is served as static files and `/api/*` goes to the function (see `vercel.json`). Set `GROQ_API_KEY` as a Vercel environment variable. On Vercel, dashboard counts live in `/tmp`, so they reset on cold starts; the sample data always shows.

## Run locally

```bash
cp .env.example .env   # then put your Groq key in .env
node server.mjs        # http://localhost:7860 (Docker also works: see Dockerfile)
```

## Sources

The fact base was verified on 8 Dec 2026 against Laws 5, 6 and 7 of 2025, Minister of Finance Decree 420/2025, Laws 148 to 153 of 2026, and ETA and Ministry of Finance announcements. See `kb/kb.json` for each entry's citation.
