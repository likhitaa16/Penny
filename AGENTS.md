# Penny — Project Context & Rules

## Product Overview
Penny ("A penny for your thoughts") is a privacy-first study focus & self-care check-in companion featuring Penny the penguin.
- Open HTTP and HTTPS tabs pause behind a gentle Care Pause screen when a timer expires or when the user clicks "Brain Fog / Stuck". Penny’s extension pages stay accessible.
- Users arrange at least one Session block and one care Task block before starting. Blocks run top to bottom.
- Economy: Start with 100 pennies. Each uncompleted task holds 1 penny inside a melting ice cube countdown. Completing in time earns +1 penny (Penny jumps onto an iceberg and slides). Letting the ice thaw completely forces a choice: lose the penny, redo, or pivot. 5 pennies can be spent on an Override.
- Penny marks progress in the focus timeline. The reward scene shows the igloo penny collector.

## Tech Stack & Architecture
- Frontend/Extension: React + TypeScript + Vite + Tailwind CSS (Chrome Manifest V3).
- AI/ML: Transient webcam capture with a non-camera fallback, plus Gemini API (`@google/genai`) via lightweight backend proxy or server route for custom task verification and end-of-session pattern summaries.
- Privacy: Never store raw webcam frames; keep camera processing local or transient.

## Hackathon Build Rules
- Keep state deterministic in a clean state machine (`IDLE`, `FOCUS`, `CARE_LOCK`, `BUFFER_5M`, `REWARD_SLIDE`, `RECAP`).
- Always include a non-camera fallback and a "Demo Mode" quick-trigger so live demos never stall on lighting/webcam quirks.
- Keep UI calm, scannable, and compact—avoid cluttered modals or harsh red alarms.
