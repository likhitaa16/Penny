# Penny

Penny is a Chrome extension for a total study session with gentle care pauses.

## Build and load

```sh
cd extension
npm ci
npm run build
```

Open `chrome://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select `extension/dist`, then click Penny’s toolbar icon to open the session page.

## Try Penny

Choose a total study duration and three to five manual care tasks, then start focusing. The 20-second setup timer is a planning window. You can start as soon as you’re ready and keep editing if the timer runs out.

Open the **Demo** pill for controls. Use **Trigger Brain Fog** to enter care immediately. **End 5 more mins now** skips the extra time, and **Fast-forward timer** advances the current countdown. Care tasks offer a Gemini camera check and a no-camera Quick Check-In. Each task gets a 60-second thaw timer. An Override ends the current care pause and starts the buffer.

Care Pause covers open HTTP and HTTPS tabs without navigating away. Penny’s own extension pages stay accessible.

Choose **5 more mins** at the start of a Care Pause to resume browsing briefly. The pending care tasks return at the end of five minutes, with a fresh ice timer. During Focus, the buffer, and Care Pause, the floating Penny widget shows the balance and current countdown on regular web pages. In setup, open **Demo** and select **Preview widget in Idle** to try it before starting. Drag it by the igloo or use the arrow keys while its move button is focused.

Penny saves the wallet, setup preferences, and active session in Chrome’s local extension storage. The Gemini key in `.env.example` is reserved for a future server-side integration.

## Care-task reminders

Penny schedules a midpoint reminder on shorter sessions and a reminder every 15 minutes on longer ones. A one-minute custom session has no room for a reminder. In setup, set an exact minute offset, choose a preset task or write your own, and add or remove reminders. The 1hr, 2hr, and 3hr presets and the custom minutes field adjust the total time immediately. Default reminders adapt to the duration. Edited reminders move earlier if needed, and excess reminders are hidden while the shorter schedule is being edited.

At each checkpoint, Penny pauses the focus clock and opens the check-in. Choose **Open camera**, **No Camera / Quick Check-In**, or **5 more mins**. Time spent in care, rewards, or a break does not count against focus time.

## Care verification

With a Gemini key configured, **Complete Care Task** opens the camera preview. **Capture Check** sends one transient photo and the exact task label to Gemini. **No Camera / Quick Check-In** remains available and is labeled as self-reported.

For development builds, set `VITE_GEMINI_API_KEY` before building. Vite embeds the key in the generated extension, so use a test credential and keep that build private. Penny never saves frames. The recap has an offline summary and can optionally send only aggregate session counts to Gemini. A shared deployment should use a server-side proxy with a server-owned key.

The three verification buttons in Demo Mode exercise the local pass, Gemini pass, and lighting fallback without using the camera or calling Gemini. The reward animation suspends blocking briefly. After the slide, the focus timer resumes where it left off. Remaining care tasks carry forward to the next Care Pause while focus time remains.

When a reminder or the five-minute deferral ends, open web tabs show Care Pause even if Penny is closed. When total study time reaches zero, Penny opens Recap. **End session** opens Recap immediately. The recap shows the completed focus block, verified care tasks, net pennies, thaw choices, and a two-sentence insight. **Start New Session** keeps the wallet and setup preferences while clearing the previous session’s totals.
