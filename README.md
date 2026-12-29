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

Stack at least one Session block and one Task block, then select **Start**. The 20-second setup timer is a planning window. You can start as soon as you’re ready and keep editing if the timer runs out.

Open the **Demo** pill for controls. Use **Trigger Brain Fog** to enter care immediately. **End 5 more mins now** skips the extra time, and **Fast-forward timer** advances the current countdown. Care tasks offer a Gemini camera check and a no-camera Quick Check-In. Each task gets a 60-second thaw timer. An Override ends the current care pause and starts the buffer.

Care Pause covers open HTTP and HTTPS tabs without navigating away. Penny’s own extension pages stay accessible.

Select **Pause timer** in Penny, or **Pause** on the floating widget, to freeze a focus block, care task, or 5-minute buffer. **Resume** continues from the same time, even if Chrome was closed. Care Pause keeps covering web tabs while its timer is paused.

Choose **5 more mins** at the start of a Care Pause to resume browsing briefly. The pending care tasks return at the end of five minutes, with a fresh ice timer. During Focus, the buffer, and Care Pause, the floating Penny widget shows the current countdown on regular web pages. During focus it also shows the horizontal block path. Minimize it to keep just the timer. In setup, open **Demo** and select **Preview widget in Idle** to try it before starting. Drag it by Penny or use the arrow keys while its move button is focused. Its position and minimized state are shared by all tabs until Chrome closes.

Penny saves the wallet, setup preferences, and active session in Chrome’s local extension storage. The Gemini key in `.env.example` is reserved for a future server-side integration.

## Block stack

Use **+ Add Session** and **+ Add Task**, then drag blocks or move them with the arrow buttons. Edit study minutes on Session blocks. Task blocks can use a preset or a custom label. The 1hr, 2hr, 3hr, and custom templates replace the stack with a sample sequence.

Each Session block runs its own focus timer. Task blocks open the check-in automatically, even if Penny was closed. Choose **Open camera**, **No Camera / Quick Check-In**, or **5 more mins**.

## Care verification

With a Gemini key configured, **Complete Care Task** opens the camera preview. **Capture Check** sends one transient photo and the exact task label to Gemini. **No Camera / Quick Check-In** remains available and is labeled as self-reported.

For development builds, set `VITE_GEMINI_API_KEY` before building. Vite embeds the key in the generated extension, so use a test credential and keep that build private. Penny never saves frames. The recap has an offline summary and can optionally send only aggregate session counts to Gemini. A shared deployment should use a server-side proxy with a server-owned key.

The three verification buttons in Demo Mode exercise the local pass, Gemini pass, and lighting fallback without using the camera or calling Gemini. The reward animation suspends blocking briefly. After a Task block, Penny advances to the next block. A manual Brain Fog break during a Session block resumes its remaining focus time.

Task blocks lock open web tabs even if Penny is closed. Penny opens Recap after the last block. **End session** opens Recap immediately. The recap shows the completed focus block, verified care tasks, net pennies, thaw choices, and a two-sentence insight. **Start New Session** keeps the wallet and setup preferences while clearing the previous session’s totals.
