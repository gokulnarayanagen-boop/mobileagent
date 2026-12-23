<div align="center">

<img src="assets/readme/hero-banner.png" alt="Dex — Private On-Device AI Assistant for Android" width="100%" />

<br />

### A private AI assistant redesigned around your day

See what matters today, answer people with a safety window, track real spending, find the way on a map, speak in your language, and run your phone — with the AI running **on the phone itself**.  
Your messages, contacts, location, and voice never leave your device.

<p>
  <img src="https://img.shields.io/badge/version-1.1.0-2DD4BF?style=for-the-badge" alt="Version 1.1.0" />
  <img src="https://img.shields.io/badge/Android-7.0%2B-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/React%20Native-0.83-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React Native 0.83" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Kotlin-20%20Modules-7F52FF?style=for-the-badge&logo=kotlin&logoColor=white" alt="20 Kotlin Native Modules" />
  <img src="https://img.shields.io/badge/AI-llama.cpp%20%2B%20Needle-0D9488?style=for-the-badge" alt="llama.cpp + Needle" />
  <img src="https://img.shields.io/badge/Languages-8%20Indian%20Scripts-FFD95A?style=for-the-badge&labelColor=042F2B" alt="8 Indian Languages" />
  <img src="https://img.shields.io/badge/Tools-55%20Actions-FF9E86?style=for-the-badge&labelColor=042F2B" alt="55 Phone Tools" />
  <img src="https://img.shields.io/badge/tests-2505%20passing-2DD4BF?style=for-the-badge" alt="2505 Tests Passing" />
</p>

**[⬇️ Download Dex v1.1.0 for Android](https://github.com/gokulnarayanagen-boop/mobileagent/releases/latest)** · [How to install](#install-the-app)

[Showcase](#-showcase) · [Feature Spotlight](#-feature-spotlight) · [Highlights](#-highlights) · [What Dex can do](#-what-dex-can-do) · [Architecture](#-how-it-works) · [Privacy](#-privacy-by-design) · [Get started](#-get-started) · [Project layout](#-project-layout)

</div>

---

## 📱 Showcase

<div align="center">

<img src="assets/readme/ui-showcase.png" alt="Five redesigned Dex screens: Today, Money, Plans, a route in Ask chat, and a dropped pin on the map" width="100%" />

*Real screens from the redesigned app, with made-up people and amounts: **Today** (mint teal), **Money** (sunny yellow), **Plans** (periwinkle), **Ask** (deep pine with route cards), and **Map** (press-and-hold pin drop). After 8 pm, Today shifts automatically to Night mode.*

</div>

---

## 🧩 Feature Spotlight

<div align="center">

<img src="assets/readme/features-bento.png" alt="Dex v1.1.0 Feature Spotlight: People 5s Undo, Voice Mode, 8 Indian Languages, Smart Money & Bill OCR, Home Widget & Night Diary, Places & Expiries, Scam & Scroll Guard, Assist Overlay & Voice Notes" width="100%" />

*Every screen shares one bold, color-coded visual language using `Anek Latin` — so you know where you are before reading a word.*

</div>

---

## ✨ Highlights

| | |
|---|---|
| ☀️ **Your day on one page** | Color-coded **Today**, **People**, **Money**, **Plans** and **You** pages — opening on one clear sentence about your day, plus an automatic Night look after 8 pm. |
| 🪟 **Home screen widget** | Shows the one thing that matters now with **Done** and **Later** buttons that work without opening Dex. Toggle names and money off anytime. |
| 🧠 **AI on your phone** | Runs open models (Qwen, Llama, Gemma) via `llama.cpp`, from 0.4 GB for 2 GB phones up. Works offline with no account. |
| 🪡 **Needle (35 MB)** | Tiny on-phone helper by Cactus Compute that picks tool actions, so even 0.5–1B models or phones with no chat LLM can control the phone. |
| 🎙️ **Voice mode** | Talk naturally with live word-by-word captions, 30s follow-up listening, and on-device Whisper or Android offline speech. |
| 🗣️ **8 Indian languages** | Speak or type in Telugu, Hindi, Tamil, Kannada, Marathi, Bengali, Gujarati or Urdu — answered and spoken back in the same script, translated on-device. |
| 📱 **55 phone tools** | Messages, WhatsApp, calls, reminders, calendar, torch, hotspot, IR remote, in-app search, YouTube auto-play, screen taps and more. |
| 🗺️ **Maps & dropped pins** | Real OpenStreetMap routes with turn-by-turn directions right in chat. Press and hold anywhere on the map to drop a pin and measure distance. |
| 💸 **Smart money & bills** | Filters real bank/UPI SMS, asks about doubtful payments, scans bill photos (never kept), sorts 15 categories, tracks Safe-to-Spend and who owes whom. |
| 🛡️ **Scam & Scroll guard** | Spots fraud SMS with red-flag explanations and one-tap **1930** helpline dialing, plus mindful check-ins before you doomscroll. |
| 🔎 **Live answers** | News, weather, share prices, currency rates, photos, and facts checked against free sources with links — no API keys needed. |
| 📁 **Files & photos** | "Find my resume", "show my Goa trip photos", "send my resume to Ravi" — searches names, dates and folders only. |
| 🪄 **Assist over any app** | Floating bubble or long-press power opens an overlay that reads text (with Android 11+ screenshot fallback) and answers in place. |
| 🔗 **Dex Mesh** | Pair your phone and tablet over home Wi-Fi or hotspot. View and touch the tablet's screen live from the phone, send files, and offload AI. |
| 🔒 **Private by design** | Personal data stays on the phone from the day you install it. Every outgoing request is scrubbed and logged in Activity. |

---

## 🧭 What Dex can do

### ☀️ Your day: Today, People, Money, Plans and You

Dex opens on **Today**, not on an old chat thread. The round Midnight Orb button in the middle opens **Ask** (chat) from any tab.

| Page | Color | What it shows |
|---|---|---|
| **Today** | Mint Teal | One sentence about your day, who is waiting, next plans and today's spending. **Listen** reads it out aloud. Shifts to **Night mode** after 8 pm. |
| **People** | Coral Peach | Everyone waiting for a reply, one at a time, with 3 replies drafted for you. **Send** waits **5 seconds with Undo** before anything actually leaves. |
| **Money** | Sunny Yellow | Spending by day or by kind, bills still to come, Safe-to-Spend for today, doubtful payments waiting for review, and who owes whom. |
| **Plans** | Periwinkle | A week strip with to-dos, reminders and calendar events in one list. Type *"gym at 6"* and Dex works out the time. |
| **You** | Mist Sage | Morning & evening notes, nudges, scroll guard, AI model, voice, language, expiry dates, automation rules, widget settings, permissions and Activity log. |

- **Starts fresh from install day:** Dex never goes back through old SMS or chat history.
- **Home screen widget:** Shows the single thing that matters now, with buttons such as **Done**, **Later** and **Got it back** that work straight from your home screen. It shows names, never message contents — and both names and money can be switched off.
- **Morning & evening notes:** Your day in one sentence at the times you pick.
- **"Someone needs an answer" nudges:** Pick the people you never want to miss, and Dex reminds you if they have waited too long.
- **Scam guard:** Flags suspicious SMS that look like fraud, explains what gives them away, and offers a one-tap call to the **1930** helpline.
- **Scroll guard:** Choose the apps you open too often and let Dex pause and check in before you scroll. It counts opens and minutes only — never what is on the screen.
- **Night diary:** After 8 pm, talk for a minute while the moon fills up and save a calm page for each night.
- **When something happens (Rules):** *"When Amma messages and I do not look for 10 minutes, ring loudly"*, *"When it is 10 pm, turn on silent"*.
- **Memory & retention:** Ask about anything your phone has seen since install — including words inside screenshots. Choose what Dex remembers and for how long, or wipe it all in *You › What Dex remembers*.

### 💬 Chat with an AI that runs on the phone

- **Models you can download in the app** (or import any `.gguf` file):

  | Model | Download | Needs | Picks its own actions? |
  |---|---|---|---|
  | Qwen 2.5 0.5B | 0.5 GB | 2 GB RAM | Needle does |
  | Qwen 3 0.6B | 0.4 GB | 2 GB RAM | Needle does |
  | Gemma 3 1B | 0.8 GB | 3 GB RAM | Needle does |
  | Llama 3.2 1B | 0.8 GB | 3 GB RAM | Needle does |
  | Qwen 3 1.7B | 1.1 GB | 4 GB RAM | ✅ |
  | Qwen 2.5 1.5B | 1.1 GB | 4 GB RAM | ✅ |
  | Qwen 2.5 3B | 2.0 GB | 6 GB RAM | ✅ |
  | Llama 3.2 3B | 2.0 GB | 6 GB RAM | ✅ |
  | Gemma 3 4B (+ photo add-on) | 2.5 GB | 8 GB RAM | Needle does |

- **Best for your phone:** Dex marks the model that fits your device:
  - it must fit in memory, and in free storage with 1 GB to spare;
  - with 4 GB+ RAM it prefers the strongest model that picks its own actions;
  - if a speed test shows a model is too slow on your phone (under ~5 words/sec), it suggests a smaller one.

  It also picks starting settings from device specs, and **Find best settings** runs a one-minute benchmark (4 / 6 / 8 threads and GPU) to keep the fastest configuration.
- **Fast replies:**
  - Only the 1–12 tools a request actually needs are sent to the model, not all 55 — *"tell me a joke"* needs ~120 tokens of instructions instead of ~800.
  - Static prompt parts are read once at load time and KV-cached across every message.
  - "Thinking" mode is switched off for reasoning models (Qwen 3).
  - Settings automatically lighten when the phone gets warm or enters battery saver.
- **Remembers your model & waits cleanly:** After a restart or update, your last model reloads automatically. A live loading card above the composer shows progress, ready state, or errors — and questions sent while loading wait automatically instead of falling back to a basic reply.
- **Memory & chat search:** *"Remember that my sister is Priya"* is saved locally and recalled in future chats; *"what did we talk about yesterday?"* searches past chats on-device.
- **Attachments:** Add photos and documents; Dex reads them locally. Most models read extracted text; Gemma 3 4B with its photo add-on also understands what is in the image.
- **Smart answers (optional, off by default):** For hard open-ended questions, connect Claude with your own API key. Any turn that touched your phone's data (messages, contacts, calendar, files…) is never sent, and phone numbers and emails are scrubbed first.

### 🪡 Needle: actions for small models and low-end phones

Small models chat well but struggle with *tool calling* (turning *"set an alarm for 6"* into the exact action and arguments). **Needle** by [Cactus Compute](https://huggingface.co/Cactus-Compute/needle3) is a tiny 35 MB model built purely for that.

- **Bundled automatically:** Downloading Gemma 3 1B, Llama 3.2 1B or the tiny Qwens also downloads Needle (or grab it solo under *Models › Actions on small phones*).
- **When it runs:** When no chat LLM is loaded, or when the active model is weak at tool calling (Gemma, 0.5–1B models). Capable tool-calling models keep handling calls themselves.
- **How it works:** Direct routes run first. Needle then picks only from the filtered relevant tools, and every selection goes through the same safety checks and confirm cards. The chat LLM (if loaded) writes the natural reply.
- **Native engine:** Runs on-device through Cactus's Android engine (Apache-2.0) and a compact C++ JNI bridge in `android/needle/`.

### 🎙️ Voice mode

Tap the teal waveform button in **Ask**.

1. **Listening:** Words appear live as you speak. Pause to send, or tap the orb to send immediately.
2. **Thinking:** A status chip shows what Dex is doing (*"Got the live price"*, *"Found the contact"*).
3. **Speaking:** Replies play aloud with captions lighting up word by word, while cards (prices, weather, drafts) appear below.
4. **Listening again:** After replying, Dex stays open for ~30 seconds of natural follow-up. Tap the orb to interrupt.

- Say **"yes"**, **"send it"**, **"call"**, **"haan"** or **"sari"** to confirm a card — and **"no"**, **"cancel"** or **"nahi"** to cancel.
- Dex hints Android's offline recognizer with your installed app names so it hears them reliably (they never leave the phone).
- Speech recognition runs **on-device** (Whisper or Android's offline recognizer) and replies use an **on-device voice**. Dex never falls back to cloud speech APIs.
- The mic stays off while thinking, and Dex warns you if media volume is muted.

### 🗣️ Telugu, Hindi and 6 more Indian languages

Speak or type in **8 Indian languages** and Dex answers and speaks back in the same language, translated on the phone via Google ML Kit:

**Telugu** (`తెలుగు`) · **Hindi** (`हिन्दी`) · **Tamil** (`தமிழ்`) · **Kannada** (`ಕನ್ನಡ`) · **Marathi** (`मराठी`) · **Bengali** (`বাংলা`) · **Gujarati** (`ગુજરાતી`) · **Urdu** (`اردو`)

- Each language pack is a ~30 MB download fetched only when you pick it.
- Built-in script-aware phonetic matching means contacts, apps, and commands match across scripts and spellings (for example, `యూట్యూబ్` → YouTube, `రవి` → Ravi).
- Telugu and Hindi have the richest tuned phrasing; the other six run through the on-device translator.

### 📲 Messages, calls and WhatsApp

| Say | What happens |
|---|---|
| *"Send hi to Amma on WhatsApp"* | Finds Amma in contacts, shows a check card with her number, then opens WhatsApp pre-filled with "hi". |
| *"Call to Yugendher sir"* | Drops "to" and "sir", matches even if saved as "Yugender", and shows a call card. |
| *"What did Amma say?"* | Reads her latest WhatsApp or SMS messages from notifications. |
| *"Reply: I'll call in 10 minutes"* | Replies directly from her notification without opening WhatsApp. |

- **Natural Indian matching:** Handles family terms (`amma` → Mom / Mummy / Maa, `appa` → Dad / Papa…), honorifics (`sir`, `madam`, `ji`, `garu`), and spelling variations.
- **Zero made-up numbers:** A number is only used if you typed it or it comes directly from your contacts.
- **Choose contact:** Every message and call card includes a button opening your native contact picker.
- **Send without asking (optional):** Turn off confirmation in *You › Phone access* to send and call straight away when the recipient is unambiguous. With **Screen reader & taps** enabled, Dex can even tap WhatsApp's Send button after verifying the draft matches word-for-word.

### 🗺️ Maps, distances and pins

| Say | What happens |
|---|---|
| *"Distance between Charminar and Golconda Fort"* | Road and walking distance with the route drawn on a real map inside chat. |
| *"Where is Golconda Fort"* | Shows the place on a map with **Take me there**. |
| *"How far is Charminar from here"* | Calculated locally on the phone in a straight line — your location is never sent. |
| *"Can I select a pin point"* | Asks which area to open so you can drop a pin directly. |

- **Full-screen map:** Tap any map card to expand, pan, pinch, double-tap, and inspect every turn.
- **Drop a pin:** Press and hold anywhere on the map to see the address, straight-line distance, and directions to or from the pin.
- **Start** hands off to Google Maps for live traffic and voice guidance. (Dex's own ETAs assume clear roads; city traffic can take 2–3× longer.)

### 💸 Money, bill scanning, loans and OTP

- **Instant OTP:** *"What's my OTP?"* grabs the latest one-time code from SMS and notifications and copies it.
- **Real payments only:** Reads new bank and UPI SMS locally. Clear payments are logged automatically; ambiguous ones wait in your check queue for **Count it** or **Leave it out**. You can also choose to review every payment.
- **15 spending categories:** Sorted automatically by shop name; reclassify once and Dex remembers it.
- **Add by hand:** *"add noodles 50"*, *"spent 200 on petrol"*, *"2 coffee 80"* — matched against 3,000+ everyday item words, then the on-device AI if needed.
- **Photo of a bill:** Snap a receipt and Dex extracts amount, shop and date via on-device ML Kit OCR. You verify it before it counts, and the photo is **never kept**.
- **Who owes whom:** *"I lent Ravi 500 for lunch"* records a loan without counting it as spending, tracks partial repayments, and sets a reminder.
- **Safe to spend:** Set a monthly limit to see what is safe to spend today after upcoming bills.
- **Chat summaries:** *"How much did I spend this month?"* returns a clean visual breakdown card.

### 🌐 Live answers from the web

| Ask | Source | Example |
|---|---|---|
| *"Weather in Nellore"* | Open-Meteo | ☀️ 29°C, mainly clear · today 20–29°C |
| *"Today gold rate"*, *"latest news"* | Google News (country from SIM) | Headlines with publisher and time |
| *"Sensex value"*, *"Reliance share price"*, *"dollar rate"* | Yahoo Finance | **84,378.97** ▼ 0.16% · Live |
| *"Who is Sundar Pichai"* | Wikipedia + DuckDuckGo | Answer with photo |
| *"Show me pictures of Taj Mahal"* | Wikimedia Commons | Horizontal photo strip |
| *"How many centuries has Virat Kohli scored"* | Wikipedia first | Answer cited with its source |
| *"What time is it in London"* | Phone clock + time zone | In London it's 7:03 AM, 5 h 30 min behind you |

- **Facts are checked, not guessed:** Fact questions search first; when offline or unverified, Dex tells you plainly. Tap **Google it** under any reply to open it in the Google app.
- **Globe toggle:** Tap the globe in the chat box to send questions to the web until toggled off. Small talk and personal data always stay on the phone.
- **No keys required.** Only scrubbed search words leave the device (names, numbers and emails stripped first). Optional **Brave Search** or self-hosted **SearXNG** supported for full web results.
- With a local LLM loaded, the model summarizes the fetched facts naturally in its own words.

### 📁 Files and photos

- **Find by name:** *"find my resume pdf"*, *"show my downloads"*. Dex checks filenames only and opens a file only when you tap it (requires Android's **All files access**, enabled manually).
- **Browse photos in chat:** *"show my last 10 photos"*, *"show my Goa trip photos"*. Matched by date and folder name — never by scanning image contents.
- **Send by asking:** *"send my resume to Ravi"* matches both file and contact, then opens WhatsApp, Telegram or Email with the attachment staged for you to press Send.

### 🗓️ Plans, voice notes, places and expiry dates

- **Voice notes to to-dos:** Share an audio note (`.opus`, `.m4a`, `.mp3`, `.aac`, `.amr`, `.wav`) from WhatsApp, Telegram or a recorder to Dex. Android's `MediaCodec` decodes it locally to 16 kHz WAV, Whisper transcribes it on-device, and Dex turns it into a reviewable checklist (deleting the temp audio copy immediately after).
- **Say or type your day:** *"Make a to-do list: call the bank, buy milk, send the report by 3"*, *"add milk to my to-do list"*, or *"mark milk done"*.
- **Carry-over & exact alarms:** Unfinished to-dos carry over to today automatically. Timed items register exact-time alarms that survive restarts, with **Done** and **Snooze** buttons.
- **Reminders by place:** *"buy milk when I leave office"*, *"remind me when I reach home"*. Say *"this is my home"* while there — coordinates stay strictly on-device.
- **Expiry dates:** Say or scan the expiry date on a licence, insurance policy or passport, and Dex alerts you well ahead of the day.
- **Calendar & scheduled tasks:** View/add/delete events, or schedule recurring prompts like *"Every morning at 8, brief me"*.
- **Morning brief:** Configure time and city under *You › Morning note* for daily weather, gold rate, plans, waiting messages and top news. Say *"brief me"* anytime.

### 🔧 Phone controls and Assist overlay

- **Hardware & settings:** Torch, volume, brightness, Do Not Disturb, ringer, Wi-Fi, Bluetooth, auto-rotate, alarms and timers.
- **Mobile hotspot:** Uses the Quick Settings tile or the OEM hotspot settings page (vivo, Samsung, Xiaomi…).
- **IR remote** (phones with IR blasters): *"turn off the TV"*, *"AC to 24"*. Pick brands under *Linked devices*.
- **Media, maps & fuzzy apps:** Control playback, see what's playing, navigate, and open apps even when misheard (*"open brae"* → Brave).
- **Open & search in-app:** *"open Brave and search for cricket scores"*, *"search for lofi on YouTube"* (also Chrome, Netflix, Spotify, Play Store, Maps). Apps without deep search links get tapped & typed into automatically with **Screen reader & taps**.
- **Play on YouTube:** *"search for lofi on YouTube and play it"* starts the first result while skipping ads.
- **Tap & scroll by name** (needs **Screen reader & taps**): *"open Netflix and click the Kids profile"*, *"scroll down"*, *"go back"*, *"which app is open?"*. Actions you name directly run immediately — **except** buttons labelled Pay, Buy, Send, Delete, Allow and similar, which Dex refuses. (Checks English labels; icon-only or other-language buttons may not be matched, and secure video/banking apps hide their screen.)
- **Floating bubble & Assist overlay:** Long-press power or tap the Quick Settings tile to read the active screen (text snapshot with Android 11+ screenshot fallback while hiding the orb), stream answers right over the app, or expand into full chat via **⤢**.
- **Shortcuts:** **Ask Dex** Quick Settings tile, long-press app icon shortcuts (Ask, Morning Brief, Expenses, Plans), and default Android assistant role.

### 🔗 Dex Mesh: phone and tablet together

<div align="center">

<img src="assets/readme/dex-mesh.png" alt="Dex Mesh — Android Phone and Tablet Linked Over Home Wi-Fi" width="90%" />

</div>

Link a phone and tablet over **home Wi-Fi or the phone's own hotspot** with a 6-digit PIN. Works both ways.

**To pair**
1. On the phone, open *You › Linked devices* and turn on **Host mode** to get an address (**Copy**) and 6-digit PIN.
2. On the tablet, open *You › Linked devices*, tap **Scan Wi-Fi** (or paste the address), enter the PIN and tap **Pair device**.
3. To control the tablet from the phone, enable **Let your phone control this device** on the tablet (off by default).

**See and touch the tablet live:** Say *"control my tablet"*. The tablet screen streams live onto the phone — taps, swipes, typing, Back, Home and volume all carry over. A red indicator dot stays visible on the tablet to show active control and lets you stop it anytime. Screen frames are kept nowhere. (Also enable **Show and touch this screen** on the tablet.)

**Send files both ways:** Shared files land in *Downloads* only after you check the card and accept.

**From the tablet, use the phone:** Ring it, share clipboard, fetch latest OTP, check battery, toggle hotspot, trigger IR blaster, or offload prompts to the phone's AI model.

**From the phone, control the tablet by voice or chat:**

| For | Say |
|---|---|
| Apps & search | *"Open Netflix on my tablet"*, *"Open Brave and search for cricket scores on my tablet"* |
| Navigation | *"Go back"*, *"Go to home screen"*, *"Scroll down"*, *"Click the Kids profile"* … *on my tablet* |
| Find & play | *"Search for lofi in YouTube on my tablet"* lists up to 5 videos on the phone; then *"play 2"*, *"show more"*, or tap |
| What's clickable | *"What profiles are available?"* lists on-screen controls with **Click …** buttons |
| Screen | *"What's on my tablet's screen"*, *"Which app is open on my tablet"*, *"Take a screenshot on my tablet"* |
| Media & settings | *"Pause music"*, *"Increase volume"*, *"Turn on flashlight"*, *"Set brightness to 40"* … *on my tablet* |
| Time | *"Set a timer for 10 minutes on my tablet"*, *"Remind me to study at 6 pm on my tablet"* |
| Device itself | *"Ring my tablet"*, *"Mute my tablet"*, *"Lock my tablet"*, *"What is the battery percentage in my tab"* |

- Naming the tablet keeps short follow-ups (*"click …"*, *"scroll down"*, *"go back"*, *"pause"*, *"volume up"*) routed there for 15 minutes (list replies like *"play 2"* last 30 minutes). Opening an app without naming the tablet returns control to the phone.
- Personal SMS, calls and OTPs on the phone are never relayed over Mesh.
- Tapping and screen reading require **Screen reader & taps** on the tablet; launching apps from background requires **Open apps from the background** under *Linked devices*.
- Dex must be running on both devices. Removing a device rotates its key and requires re-pairing. (Hotspot IP changes may also require re-pairing.)

**Offload modes** (tablet → phone): *Phone tasks* · *Smart auto* · *Always phone* · *Off*.

> [!WARNING]
> Mesh traffic is not encrypted yet. Use it only on your own home Wi-Fi or personal hotspot, not on public or shared networks.

---

## ⚙️ How it works

<div align="center">

<img src="assets/readme/architecture.png" alt="How Dex Works v1.1.0 — On-Device Pipeline, 55 Phone Tools, 20 Kotlin Modules & Outgoing PII Scrubber" width="100%" />

</div>

1. **Direct routes first.** Common requests are parsed directly from your words: messages, calls, OTP, bank SMS & bills, who owes whom, reminders & places, maps & pins, files & photos, prices, weather and time. Instant, offline-ready, and impossible for a tiny model to hallucinate.
2. **Only the tools that fit.** For open-ended asks, Dex selects the 1–12 relevant tools out of **55** using your current prompt and follow-up context (`~120 tokens` vs `~800`).
3. **The model — or Needle — picks the action.** Capable models drive a KV-cached ReAct loop; small 0.5–1B models or no-LLM setups hand tool selection to **Needle** (35 MB). On-device ML Kit handles bill OCR and 8 Indian languages.
4. **Safety guard.** Sending, calling and model-chosen taps require confirmation cards (with **5s Undo** on People replies). Directly named buttons run right away except Pay, Buy, Send, Delete and Allow. Phone numbers must come from you or your contacts.
5. **Cards & logs.** Results render as interactive **A2UI** cards, Day pages, Home Widget updates, or spoken TTS — all recorded in the Activity log with Undo where possible.

<details>
<summary><b>Under the hood: 20 native Android Kotlin modules & services</b></summary>

| Module | Job |
|---|---|
| `DeviceAgentModule` | Permissions, device status, SMS, calls, contacts, clipboard, settings, apps, WhatsApp, hotspot, IR |
| `ModelManagerModule` | Resumable model downloads, device specs, thermal and battery state |
| `VoiceIOModule` + `VoiceNoteDecoder` | On-device speech recognition, TTS, and native `MediaCodec` audio-to-WAV decoding for voice notes |
| `PlansModule` + `ScheduledTaskService` | Exact-time alarms/reminders and background scheduled tasks |
| `AgentNotificationListenerService` | Reads incoming notifications and holds reply handles |
| `AgentAccessibilityService` | Screen reading, Android 11+ screenshot fallback, and user-requested taps |
| `AssistSupport` + `AssistActivity` | Floating bubble, overlay assist panel, and share sheet for text, files and voice notes |
| `DexMeshModule` | Local host, 6-digit PIN pairing, and Wi-Fi/hotspot request bridge |
| `ContactPickerModule` | Android's native contact picker |
| `DayModule` + `RulesEngine`, `ScamCheck`, `ScrollGuard` | Day screens backend: messages since install, automation rules, fraud check, scroll guard |
| `BankSms` | Separates real bank/UPI payments from offers and notices |
| `DexWidget` | Home screen widget with live actions and privacy toggles |
| `PlacesModule` | On-device location for geofence reminders and local straight-line distances |
| `PhoneFilesModule` | Finds files by name and photos by date/folder |
| `LanguageModule` | On-device translation across 8 Indian languages (ML Kit) |
| `MeshRemote` | Live tablet screen stream and touch forwarding |
| `NetSecretsModule` | Private HTTP client and secrets stored in Android Keystore |
| `FilesModule` | Backups and chat attachments |
| `DexTileService` | "Ask Dex" Quick Settings tile |
| `NeedleModule` + `android/needle/` | Needle 35 MB model via Cactus engine (JNI bridge) |

</details>

---

## 🔒 Privacy by design

<div align="center">

<img src="assets/readme/privacy-vault.png" alt="Privacy by Design — Personal Data Encrypted Inside an On-Device Vault" width="90%" />

</div>

Dex is built so your personal data stays on your phone.

- ✅ **AI on the phone:** Chats are answered by the model on your device, not a cloud server.
- ✅ **Voice on the phone:** Speech recognition and spoken replies use on-device engines only.
- ✅ **Personal data stays home:** Messages, contacts, notifications, calendar, memories and screen text are processed locally and never uploaded.
- ✅ **From install day forward:** Dex reads only messages arriving after you install it.
- ✅ **Minimal web requests:** Only your search words leave the phone, with names, numbers and emails stripped first. Any name that matches a contact prompts before map lookup unless it clearly denotes a place (e.g., *"Srinivas Nagar"*).
- ✅ **Location never leaves via Dex:** Used strictly on-device for place reminders and "distance from here". On maps, only the places you ask about and pins you drop are sent to OpenStreetMap services.
- ✅ **Bill photos aren't kept:** Scanned receipts are parsed in memory via OCR and discarded immediately.
- ✅ **Files stay put:** Dex checks file names only, opens files only on tap, and never deletes or moves them. Found files never go to Smart answers.
- ✅ **Smart answers are opt-in:** Off by default, and even when enabled, turns that touched device data are blocked.
- ✅ **No ads, no ad ID, no Dex tracking.** Note: Google's ML Kit (used locally for photo text OCR and translation) processes data on-device, but [sends Google usage and performance figures](https://developers.google.com/ml-kit/terms) — never your text or images.
- ✅ **Screen reader only on request:** Reads the screen only when you ask or during active Mesh control. With Scroll guard enabled, it checks only which app is open, never its contents.
- ✅ **Activity log & clean backups:** Every outgoing request and action is logged with Undo where possible. Keys and passwords are never written to backup files.

**Optional Android permissions:** SMS, contacts, calls, microphone, notifications, calendar, photos, location, all files access, usage access and accessibility. Every permission is optional and requested only when you use its feature.

---

## 🚀 Get started

### Install the app

Requires a 64-bit (`arm64`) phone running Android 7.0 or newer (6 GB+ RAM recommended for AI models). Tested on Android 16 and 17.

**From a computer, with a cable (recommended)**

1. Download **[Dex.apk](https://github.com/gokulnarayanagen-boop/mobileagent/releases/latest/download/Dex.apk)** (170 MB) and Android's [platform tools](https://developer.android.com/tools/releases/platform-tools).
2. On your phone, open *Settings › About phone* and tap **Build number** seven times. Turn on **USB debugging** in *Developer options*.
3. Connect the phone, tap **Allow**, and run this inside the folder containing both downloads:

   ```bash
   adb install Dex.apk
   ```
4. Turn **USB debugging** back off when finished.

**Directly on the phone**

Download `Dex.apk` in your phone's browser, open it, and allow the browser to install unknown apps when prompted.

> [!NOTE]
> Google Play Protect may block direct browser installs (for example in India), because Dex requests SMS, notifications and accessibility — permissions fraud apps also misuse. Dex uses them for bank messages, waiting replies and taps you ask for; see [Privacy by design](#-privacy-by-design) for full details. If blocked, install with the cable method above.

**Verify it's genuine:** Only download Dex from this repository's releases. Android rejects updates not signed with Dex's key. Compare the APK's SHA-256 against the release page; the signing certificate fingerprint from `apksigner verify --print-certs Dex.apk` is:

```text
eecdd624dc16325a5e427c0d62d6e75b54df0e05cd42f9f952cb6ba70713f5e1
```

**Updates:** Dex does not auto-update. Install a newer `Dex.apk` right over the previous one (`adb install -r Dex.apk`); your chats and downloaded models stay intact.

### Build it yourself

**Prerequisites**
- Node.js 20+ and npm
- Android Studio (using its bundled **JDK 21**)
- Android SDK 36
- An Android phone, Android 7.0+ (`arm64`, 6 GB+ RAM recommended)

```bash
# 1. Install packages
npm install

# 2. Typecheck & run tests
npx tsc --noEmit
npx jest

# 3. Build the release APK (arm64)
cd android
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a

# 4. Install on a connected phone with USB debugging enabled
adb install -r app/build/outputs/apk/release/app-release.apk
```

Self-built APKs use the debug key, so they cannot install over the downloaded release APK (or vice versa). To sign with your own key, pass `-PdexKey=/path/to/keystore.properties` containing `storeFile`, `storePassword`, `keyAlias` and `keyPassword`.

### First run

1. **Choose what Dex may read:** Messages, bank SMS and screenshots — one step at a time. Skip anything and change it later in **You**.
2. **Load a model:** Open *You › AI model*, tap **Get** on the model marked *Best for your phone*, then **Load**. Optionally run **Find best settings**.
3. **Grant access:** Open *You › Phone access* to enable extras like calls, mic, calendar, files, or Screen reader & taps.
4. **Try it:** *"What's the weather in Chennai?"*, *"Send hi to Amma on WhatsApp"*, *"Distance between Charminar and Golconda Fort"*, or tap the waveform orb for Voice mode.

> [!TIP]
> Installed via computer instead of Play Store? Android may mark **Screen reader & taps** as a "Restricted setting". Go to *Settings › Apps › Dex › ⋮ › Allow restricted settings* first.

---

## 🗂️ Project layout

```text
App.tsx                     App shell: models, settings, sheets, persistence
assets/
├── logos/                  App icon concepts and Midnight Orb vector source
└── readme/                 Hero banner, real UI showcase, feature bento, Mesh, architecture & privacy visuals
src/
├── day/                    Today, People, Money, bank SMS, bills, loans, expiries, places, rules, widget
├── files/                  Find and send files, photos by date and folder
├── language/               8 Indian languages: commands, replies, phonetic script matching, translation
├── agent/                  Orchestrator, direct routes, app names, search & taps, messages, expenses
├── assist/                 Overlay Assist panel (screen snapshot, ask in place) and SharedVoiceNote
├── llm/                    llama.cpp engine, Needle, device tuning, speed test
├── voice/                  On-device speech in/out, voice-mode confirmations
├── web/                    Web search, facts, news, weather, live prices, maps and routes
├── tools/                  The 55 phone tools, per-request tool picking, safety rules
├── plans/                  Reminders, calendar, scheduled tasks, TodoStore & voice-note parser
├── brief/                  Morning brief
├── mesh/                   Dex Mesh: pairing, linked devices, tablet commands, screen and files
├── memory/                 Saved facts and past-chat search
├── cloud/                  Optional Smart mode (Claude)
├── a2ui/                   Interactive card renderer
├── ui/                     Day screens (color-blocked), dark-teal chat, sheets, map and components
└── native/                 Bridges to the 20 Kotlin modules
android/app/src/main/java/com/mobileagent/   Kotlin modules and services
android/needle/             Needle bridge: Cactus engine + JNI (build.sh)
__tests__/                  2,505 tests in 88 suites
```

---

## 🧪 Tests

```bash
npx jest
```

The **2,505-test** suite across **88 suites** guards the paths where mistakes matter most:
- understanding requests (messages, calls, OTP, expenses, prices, time)
- contact matching and the made-up-number guard
- privacy filters for web, maps and Smart answers
- separating real bank/UPI payments from offers and auto-categorizing spending
- places, routes and dropped pins on the map
- device tuning, speed tests and the morning brief
- voice confirmations and interactive card actions
- tool picking, Needle output parsing and model recommendations
- Assist screen prompt building and overlay routing
- tablet commands, misheard app names and dangerous-button blocking
- voice notes to to-dos, carry-over storage and model-loading queue behavior

---

## 🙏 Credits

- [llama.cpp](https://github.com/ggml-org/llama.cpp) via [llama.rn](https://github.com/mybigday/llama.rn), and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) via whisper.rn
- [Needle](https://huggingface.co/Cactus-Compute/needle3) and the [Cactus](https://github.com/cactus-compute/cactus) engine by Cactus Compute (Apache-2.0)
- Open models by Qwen (Alibaba), Google (Gemma) and Meta (Llama), under their respective licences
- Typography: [Anek Latin](https://github.com/EkType/Anek) (Ek Type, SIL OFL)
- Free data: Open-Meteo, Wikipedia, Wikimedia Commons, DuckDuckGo, Google News, Yahoo Finance
- Maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, with [Photon](https://photon.komoot.io), [Nominatim](https://nominatim.org) and [OSRM](https://project-osrm.org)
- On-device bill OCR and Indian-language translation: Google ML Kit

---

<div align="center">

<img src="assets/logos/concept-1-midnight-orb.png" alt="Dex" width="46" />

**Dex v1.1.0** — Made with 💚 by **Gokul**

</div>
