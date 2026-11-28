# Bilingo – Bills that speak your language

Snap any Indian electricity, mobile, broadband or DTH bill. Bilingo reads it with Gemini,
checks it for errors with deterministic code, explains it in English plus Hindi, Telugu
and Tamil (text and voice), compares it with last month, drafts a complaint and finds
where to send it. A Scam Shield checks "pay now or lose power" messages.

**Live app:** https://bilingor.ai.studio
**Demo video:** <YouTube link>
Built for Gemini 4 Sprints – Bangalore Edition (Open Innovation / AI for India).

## How it works
1. Snap – photo or PDF of a bill, pick a language
2. Read – Gemini extracts every line item as structured JSON
3. Check – plain code flags wrong totals, duplicate charges, add-ons, late fees, spikes
4. Explain – plain-language explanation in the chosen language, read aloud (Gemini TTS)
5. Act – English complaint draft + escalation path via Gemini with Google Search grounding

## Tech stack
- Google AI Studio (Build mode) – development
- Gemini API – multimodal extraction (structured output), explanations, TTS, Search grounding
- Google Cloud Run – deployment
- Bills are processed in memory only and never stored. The API key stays server-side.

## Run locally
1. `npm install`
2. Create `.env.local` with `GEMINI_API_KEY=your_key`
3. `npm run dev` → open http://localhost:3000

## Deploy
Publish from Google AI Studio to Cloud Run, or:
`gcloud run deploy bilingo --source . --region asia-south1 --allow-unauthenticated --set-env-vars GEMINI_API_KEY=YOUR_KEY`

## Disclaimer
Not legal or financial advice. Sample bills in the demo are fictional.
