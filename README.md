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

Open the **Demo** pill for controls. Use **Simulate blocked site** or **Trigger Brain Fog** to enter care immediately. **Finish buffer now** skips the buffer, and **Fast-forward timer** advances the current countdown. Care tasks offer a local camera check and a no-camera Quick Check-In. Each task gets a 60-second thaw timer. An Override ends the current care pause and starts the buffer. A 2× Power-Up doubles the next completed task’s reward in the current session.

Edit **Distracting domains** to choose which sites redirect to Care Pause. The default list includes YouTube, X, Reddit, TikTok, and Instagram. The rules apply to top-level navigation and include subdomains. Study pages stay open.

Choose **5-Min Finish Buffer** at the start of a Care Pause to resume browsing briefly. The pending care tasks return at the end of five minutes, with a fresh ice timer. During Focus, the buffer, and Care Pause, the floating Penny widget shows the balance and current countdown on regular web pages. In setup, open **Demo** and select **Preview widget in Idle** to try it before starting. Drag it by the igloo or use the arrow keys while its move button is focused.

Penny saves the wallet, domain list, setup preferences, and active session in Chrome’s local extension storage. The Gemini key in `.env.example` is reserved for a future server-side integration.

## Care verification

Select **Complete Care Task** to open the camera preview. **Capture Check** samples lighting and motion on the device. It is a lightweight check for the demo. **No Camera / Quick Check-In** is available throughout the check-in.

For optional Gemini testing, enter a test API key under **Gemini settings**. The key stays in extension-local settings and is accessible only to trusted extension contexts. After an inconclusive check, **Send one frame to Gemini** shares one transient frame and the task label. Penny never saves frames. The recap has an offline summary and can optionally send only aggregate session counts to Gemini. A shared deployment should use a server-side proxy with a server-owned key.

The three verification buttons in Demo Mode exercise the local pass, Gemini pass, and lighting fallback without using the camera or calling Gemini. The reward animation suspends blocking briefly. The focus timer resumes where it left off and an optional reflection card appears. Save a quick tag or note, or skip straight to the focus screen. Remaining care tasks carry forward to the next Care Pause.

When the focus or buffer timer ends, open web tabs show Care Pause even if Penny is closed. Completing the end-of-focus care queue opens Recap. **End session** opens Recap immediately. The recap shows the completed focus block, verified care tasks, net pennies, thaw choices, and a two-sentence insight. **Start New Session** keeps the wallet and setup preferences while clearing the previous session’s reflections and totals.
