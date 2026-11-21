# Penny

Penny is a Chrome extension for study intervals and gentle care pauses.

## Build and load

```sh
cd extension
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select `extension/dist`, then click Penny’s toolbar icon to open the session page.

## Try Penny

Choose a study interval and three to five care tasks, then start focusing. The 20-second setup timer is a planning window. You can start as soon as you’re ready and keep editing if the timer runs out.

Use **Simulate blocked site** or **Brain Fog / Stuck** in Demo Mode to enter care immediately. **Finish buffer now** skips the buffer, and **Fast-forward timer** advances the current countdown. Care tasks use manual confirmation. Each task gets a 60-second thaw timer. An Override ends the current care pause and starts the buffer. A 2× Power-Up doubles the next completed task’s reward in the current session.

Edit **Distracting domains** to choose which sites redirect to Care Pause. The default list includes YouTube, X, Reddit, TikTok, and Instagram. The rules apply to top-level navigation and include subdomains. Study pages stay open.

Choose **5-Min Finish Buffer** at the start of a Care Pause to resume browsing briefly. The pending care tasks return at the end of five minutes, with a fresh ice timer. During focus, the floating Penny widget shows the balance and time until the next Care Pause. Drag it by the igloo or use the arrow keys while its move button is focused.

Penny saves the wallet, domain list, setup preferences, and active session in Chrome’s local extension storage. The Gemini key in `.env.example` is reserved for a future server-side integration.
