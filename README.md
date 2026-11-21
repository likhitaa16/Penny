# Penny

Penny is a Chrome extension for study intervals and gentle care pauses.

## Build and load

```sh
cd extension
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select `extension/dist`, then click Penny’s toolbar icon to open the session page.

## Try Slice 1

Choose a study interval and three to five care tasks, then start focusing. The 20-second setup timer is a planning window. You can start as soon as you’re ready and keep editing if the timer runs out.

Use **Trigger Care Pause** in the Demo Mode bar to enter care immediately. Use **Fast-forward timer** to reach an interval deadline, thaw a cube, skip the reward animation, or end the five-minute buffer. Care tasks use manual confirmation. Each task gets a 60-second thaw timer. An Override ends the current care pause and starts the buffer. A 2× Power-Up doubles the next completed task’s reward in the current session.

Penny saves the wallet, setup preferences, and active session in Chrome’s local extension storage. The Gemini key in `.env.example` is reserved for a future server-side integration.
