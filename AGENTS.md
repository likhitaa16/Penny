# Penny — Project Context & Rules

## Product Overview
Penny ("A penny for your thoughts") is a privacy-first study focus & self-care check-in companion featuring Penny the penguin.
- Distracting sites pause behind a gentle Care Pause screen at study intervals or when the user clicks "Brain Fog / Stuck".
- Users pick 3–5 physical care tasks before starting (e.g., drink water, brush teeth, stretch, step outside).
- Economy: Start with 100 pennies. Each uncompleted task holds 1 penny inside a melting ice cube countdown. Completing in time earns +1 penny (Penny jumps onto an iceberg and slides). Letting the ice thaw completely forces a choice: lose the penny, redo, or pivot. 5 pennies can be spent on an Override or a 2x Power-Up.
- Status icon shows an igloo with a small cluster of pennies at the entrance.

## Tech Stack & Architecture
- Frontend/Extension: React + TypeScript + Vite + Tailwind CSS (Chrome Manifest V3).
- AI/ML: Local browser-side check first (Transformers.js / MediaPipe / webcam frame check with non-camera fallback) + Gemini API (`@google/genai`) via lightweight backend proxy or server route for custom task verification, reflection tagging, and end-of-session pattern summaries.
- Privacy: Never store raw webcam frames; keep camera processing local or transient.

## Hackathon Build Rules
- Keep state deterministic in a clean state machine (`IDLE`, `FOCUS`, `CARE_LOCK`, `BUFFER_5M`, `REWARD_SLIDE`, `RECAP`).
- Always include a non-camera fallback and a "Demo Mode" quick-trigger so live demos never stall on lighting/webcam quirks.
- Keep UI calm, scannable, and compact—avoid cluttered modals or harsh red alarms.
