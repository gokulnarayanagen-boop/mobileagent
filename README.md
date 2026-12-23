<div align="center">

<img src="assets/readme/hero-banner.png" alt="Dex — Private On-Device AI Assistant for Android" width="100%" />

<br />

### A private AI assistant that lives on your Android phone

See your day at a glance, answer people, keep track of money, find the way, and run your phone — with the AI running **on the phone itself**.  
Your messages, contacts, and voice never leave your device.

<p>
  <img src="https://img.shields.io/badge/Android-7.0%2B-3DDC84?style=for-the-badge&logo=android&logoColor=white" alt="Android 7.0+" />
  <img src="https://img.shields.io/badge/React%20Native-0.83-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React Native 0.83" />
  <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript 5.8" />
  <img src="https://img.shields.io/badge/Kotlin-Native%20Modules-7F52FF?style=for-the-badge&logo=kotlin&logoColor=white" alt="Kotlin Native Modules" />
  <img src="https://img.shields.io/badge/AI-llama.cpp%20%2B%20Needle-0D9488?style=for-the-badge" alt="llama.cpp + Needle" />
  <img src="https://img.shields.io/badge/tests-2505%20passing-2DD4BF?style=for-the-badge" alt="Tests Passing" />
</p>

**[⬇️ Download Dex for Android](https://github.com/gokulnarayanagen-boop/mobileagent/releases/latest)** · [How to install](#install-the-app)

[Showcase](#-showcase) · [Highlights](#-highlights) · [Features](#-what-dex-can-do) · [Architecture](#-how-it-works) · [Privacy](#-privacy-by-design) · [Get started](#-get-started) · [Project layout](#-project-layout)

</div>

---

## 📱 Showcase

<div align="center">

<img src="assets/readme/ui-showcase.png" alt="Five Dex screens: Today, Money, Plans, a route in the chat, and a pin on the map" width="100%" />

*Real screens, with made-up people and amounts: your day, your money, your plans, the way to a place, and a pin dropped on the map.*

</div>

---

## ✨ Highlights

| | |
|---|---|
| ☀️ **Your day on one page** | Who is waiting for an answer, what is planned and what you spent, in one sentence. Also as a home screen widget. |
| 🧠 **AI on your phone** | Runs open models (Qwen, Llama, Gemma) with `llama.cpp`, from 0.4 GB for 2 GB phones up. Works offline, no account. |
| 🪡 **Needle** | A 35 MB on-phone helper that picks actions, so even tiny models and phones without a model can control the phone. |
| 🎙️ **Voice mode** | Talk naturally; Dex answers out loud with live captions and keeps listening, like a call. |
| 📱 **Does things, not just talks** | 55 phone tools: messages, WhatsApp, calls, reminders, calendar, torch, hotspot, IR remote… |
| 🗺️ **Maps** | "Distance between Charminar and Golconda Fort" shows the way on a map with its turns. Press and hold to drop a pin. |
| 💸 **Money** | Adds up your bank SMS, asks about payments it isn't sure of, reads a photo of a bill, and remembers who owes you. |
| 🔎 **Live answers** | News, weather, share prices, currency rates, and facts looked up with their source. Free sources, no keys. |
| 📁 **Your files and photos** | "Find my resume", "show my Goa trip photos", "send my resume to Ravi". |
| 🗣️ **Indian languages** | Ask in Telugu, Hindi and six more, and get the answer in the same language, translated on the phone. |
| 🪄 **Assist over any app** | Floating bubble or long-press power opens an overlay that reads the screen and answers in place. |
| 🔗 **Dex Mesh** | Link your phone and tablet. See the tablet's screen on the phone, control it, and send files between the two. |
| 🔒 **Private by design** | Personal data stays on the phone. Every outgoing request is listed in the Activity log. |

---

## 🧭 What Dex can do

### ☀️ Your day: Today, People, Money and Plans

Dex opens on **Today**, not on an old chat. The round button in the middle opens the chat from any page.

| Page | What it shows |
|---|---|
| **Today** | One sentence about your day, the people waiting, your next plans and today's spending. **Listen** reads it out. |
| **People** | Who hasn't had an answer yet, each with a reply drafted for you. Nothing goes out until you tap Send. |
| **Money** | Spending by day or by type, bills still to come, what is safe to spend today, and who owes whom. |
| **Plans** | To-dos, reminders and your calendar in one list. Type "gym at 6" and Dex works out the time. |

- **It starts from the day you install it.** Dex never goes back through older SMS or chats.
- **Home screen widget:** the one thing that matters now, with buttons such as **Done** and **Later** that work without opening Dex. It shows names, never what a message says, and both names and money can be switched off.
- **Morning and evening note:** your day in one sentence, at the time you choose.
- **Fake messages:** Dex warns you about messages that look like fraud, tells you what to do, and can call the 1930 helpline.
- **Scroll guard:** pick the apps you open too often, and Dex asks before you scroll. It only counts opens and minutes.
- **Night diary:** talk for a minute before bed, and get a page for each night.
- **When something happens:** "When Amma messages and I do not look for 10 minutes, ring loudly", "When it is 10 pm, turn on silent".
- **Memory:** ask about anything your phone has seen since the install, also words in your screenshots.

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

- **Best for your phone:** Dex marks the model that suits your phone:
  - it must fit in memory, and in free storage with 1 GB to spare;
  - with 4 GB+ it prefers the best model that picks its own actions;
  - if a speed test showed a model too slow on your phone (under ~5 words a second), it suggests a smaller one.

  It also picks starting settings from the phone's specs, and **Find best settings** runs a one-minute speed test (4 / 6 / 8 threads and GPU) and keeps the fastest.
- **Fast replies:**
  - Only the 1–12 tools a request can need are sent to the model, not all 55: "tell me a joke" needs ~120 tokens of instructions instead of ~800.
  - The parts that never change are read once when the model loads, and reused on every message.
  - "Thinking" is switched off for models that do it (Qwen 3).
  - Settings get lighter while the phone is hot or on battery saver.
- **Remembers your model & waits cleanly:** after a restart or update, the model you had loads again by itself. A live loading card above the composer shows progress, ready state, or load errors — and questions sent while loading automatically wait for the model instead of dropping to a basic reply.
- **Memory:** "Remember that my sister is Priya" is saved and used in later chats; "what did we talk about yesterday?" searches your past chats. All of it stays on the phone.
- **Attachments:** add photos and documents; Dex reads them on the phone. Most models only read the words in a picture; Gemma 3 4B with its photo add-on also sees what is in it.
- **Smart answers (optional, off by default):** for hard questions you can use Claude with your own API key. Anything that touched your phone's data (messages, contacts, calendar…) is never sent, and phone numbers and emails are blanked out.

### 🪡 Needle: actions for small models and low-end phones

Small models are good at chatting but poor at *tool calling* (turning "set an alarm for 6" into the right action with the right details). **Needle** by [Cactus Compute](https://huggingface.co/Cactus-Compute/needle3) is a tiny model (35 MB) made only for that.

- **Comes with the models that need it:** getting Gemma 3 1B, Llama 3.2 1B or the tiny Qwens also downloads Needle. You can also get it on its own in *Models › Actions on small phones*.
- **When it's used:** when no chat model is loaded, or the loaded model is weak at tool calling (Gemma, the 0.5–1B models). Models that call tools well keep doing it themselves.
- **How:** Dex's direct routes go first. Needle then picks from only the relevant tools, and its picks go through the same safety checks and confirm cards as everything else. The chat model, if there is one, writes the reply.
- **On the phone:** it runs through Cactus's Android engine (Apache-2.0) and a small C++ bridge in `android/needle/`.

### 🎙️ Voice mode

Tap the teal waveform button in chat.

1. **Listening:** your words appear as you speak. Pause to send, or tap the orb to send now.
2. **Thinking:** a chip shows what Dex is doing ("Got the live price", "Found the contact").
3. **Speaking:** the reply is read aloud with captions that light up word by word. Cards (prices, weather, message drafts) appear below.
4. **Listening again:** after the answer Dex keeps listening for about 30 seconds, so it works like a conversation. Tap the orb to interrupt.

- Say **"yes"**, **"send it"**, **"call"**, **"haan"** or **"sari"** to confirm a card, and **"no"**, **"cancel"** or **"nahi"** to cancel it.
- Dex gives Android's offline recognizer your installed app names, so it hears them better. They stay on the phone.
- Speech is recognised **on the phone** (Whisper, or Android's offline recognizer), and replies are spoken with an **on-phone voice**. Dex never falls back to an online recognizer or a server voice.
- The mic stays off while Dex is thinking, and Dex warns you if media volume is at zero.

### 🗣️ Telugu, Hindi and other Indian languages

Ask in **Telugu, Hindi, Tamil, Kannada, Marathi, Bengali, Gujarati or Urdu**, by voice or typed, and Dex answers in the same language. The translation happens on the phone (Google's ML Kit). Each language is a download of about 30 MB, made only when you ask for it. Telugu and Hindi work best; the others go through the translator only.

### 📲 Messages, calls and WhatsApp

| Say | What happens |
|---|---|
| "Send hi to Amma on WhatsApp" | Finds Amma in contacts and shows a card with her number to check, then opens WhatsApp with "hi" typed in. |
| "Call to Yugendher sir" | Drops "to" and "sir", finds him even if he's saved as "Yugender", and shows a call card. |
| "What did Amma say?" | Reads her latest WhatsApp or SMS messages from notifications. |
| "Reply: I'll call in 10 minutes" | Replies straight from her notification, without opening WhatsApp. |

- **Finds people the way you say them:** family words (amma → Mom / Mummy / Maa, appa → Dad / Papa…), polite words (sir, madam, ji, garu) and different spellings.
- **Never uses a made-up number:** a number is only used if you typed it or it belongs to a contact.
- **Choose contact:** a button on every message and call card opens your phone's contact list.
- **Send without asking (optional):** turn off asking in *You › Phone access*, and Dex sends texts and makes calls straight away, but only when it's sure who you mean. With **Screen reader & taps** on, Dex can even press WhatsApp's Send button, after checking the typed text is exactly your message.

### 🌐 Live answers from the web

| Ask | Source | Example answer |
|---|---|---|
| "Weather in Nellore" | Open-Meteo | ☀️ 29°C, mainly clear · today 20–29°C |
| "Today gold rate", "latest news" | Google News headlines (your country, from the SIM) | Headlines with publisher and time |
| "Sensex value", "Reliance share price", "dollar rate" | Yahoo Finance | **84,378.97** ▼ 0.16% · Live |
| "Who is Sundar Pichai" | Wikipedia + DuckDuckGo | Answer with photo |
| "Show me pictures of Taj Mahal" | Wikimedia Commons | A row of photos |
| "How many centuries has Virat Kohli scored" | Wikipedia first | The answer from the page, with its source |
| "What time is it in London" | Phone clock + time zone | In London it's 7:03 AM, 5 h 30 min behind you |

- **Facts are checked, not guessed:** a fact question is looked up before Dex answers. With no internet, or nothing found, the reply says it wasn't checked. **Google it** under a reply opens the question in the Google app.
- **Globe button:** tap it in the chat box and every question goes to the web until you tap it off. Small talk and your own things still stay on the phone.
- Nothing needs a key or an account. Only your search words are sent, with names, numbers and emails removed first.
- Optional providers: a **Brave Search** key or your own **SearXNG** server, for full web results.
- With a model loaded, the model writes the answer in its own words from the facts Dex fetched.

### 🗺️ Maps, distances and pins

| Say | What happens |
|---|---|
| "Distance between Charminar and Golconda Fort" | How far by road and on foot, with the way drawn on a map in the chat. |
| "Where is Golconda Fort" | The place on a map, with **Take me there**. |
| "How far is Charminar from here" | Worked out on the phone, in a straight line, so your location isn't sent. |
| "Can I select a pin point" | Asks which area to show, then you drop a pin. |

- **Big map:** tap the map to open it. Drag, pinch or double-tap, and see every turn.
- **Drop a pin:** press and hold anywhere on the map. Dex shows what is there, how far it is, and the way to it or from it.
- **Start** opens Google Maps for live traffic and voice guidance. Dex's own times are for clear roads; in city traffic it can take two or three times as long.

### 💸 Money and OTP

- **"What's my OTP?"** finds the latest one-time code in your SMS and notifications and copies it.
- **Only real payments count:** Dex reads new bank and UPI SMS on the phone. A clear payment counts by itself; anything doubtful waits for your **Count it** or **Leave it out**. You can also choose to be asked about every payment.
- **Kinds:** payments are sorted into 15 kinds by the shop's name. Change one, and Dex remembers it.
- **Add your own:** "add noodles 50", "spent 200 on petrol", "2 coffee 80". Dex finds the kind from a list of over 3,000 everyday things, then asks the AI on the phone.
- **Photo of a bill:** take one and Dex reads the amount, shop and date. You check it before it counts, and the photo isn't kept.
- **Who owes me:** "I lent Ravi 500 for lunch" is noted, isn't counted as spending, and you get a reminder.
- **Safe to spend:** set a monthly limit, and see what is left for today after the bills to come.
- **"How much did I spend this month?"** shows a summary in the chat.

### 📁 Files and photos

- **Find a file by its name:** "find my resume pdf", "show my downloads". Dex looks at file names only, and opens a file only when you tap it. This needs Android's **All files access**, which you turn on yourself.
- **Your photos in the chat:** "show my last 10 photos", "show my Goa trip photos". Dex finds them by date and folder, not by what is in them.
- **Send a file by asking:** "send my resume to Ravi" finds the file and the person, and opens WhatsApp, Telegram or your email with the file ready. You press Send.

### 🗓️ Plans, to-dos, reminders and the morning brief

- **Voice notes to to-dos:** share a voice note (`.opus`, `.m4a`, `.mp3`, `.aac`, `.amr`, `.wav`) from WhatsApp, Telegram, or a recorder app to Dex. Android's `MediaCodec` decodes it locally to 16 kHz WAV, Whisper transcribes it on-device, and Dex turns it into a reviewable checklist (deleting the temporary audio file right after).
- **Say your day or type it:** *"Make a to-do list: call the bank, buy milk, send the report by 3"*, *"add milk to my to-do list"*, or *"mark milk done"*.
- **Today, Tomorrow & Upcoming:** unfinished to-dos carry over to today automatically, timed items register exact-time reminders, and **Plans** and **Today** show what is left.
- **Reminders:** "Remind me to pay rent tomorrow at 9" rings exactly on time, even after a restart, with Done and Snooze buttons.
- **Reminders by place:** "buy milk when I leave office", "remind me when I reach home". Say "this is my home" when you are there. The place stays on the phone.
- **Expiry dates:** say or scan the date on a licence, insurance or passport, and Dex reminds you well before the day.
- **Calendar:** shows and adds events, and "what's on tomorrow?" lists them.
- **Scheduled tasks:** "Every morning at 8, brief me" runs by itself and posts the answer as a notification.
- **Morning brief:** turn it on in *You › Morning note*, pick a time and your city. Each morning you get the weather, gold rate, today's plans, who messaged you and the top news. You can also just say "brief me" any time.

### 🔧 Phone controls

- **Settings:** torch, volume, brightness, Do Not Disturb, ringer, Wi-Fi, Bluetooth, auto-rotate, alarms and timers.
- **Mobile hotspot:** "Turn on hotspot" uses the Quick Settings tile or the phone maker's own hotspot page (vivo, Samsung, Xiaomi…).
- **IR remote** (phones with an IR blaster): "turn off the TV", "AC to 24". Pick your TV and AC brands in *Linked devices*.
- **Media and maps:** control playback, see what's playing, navigate, search places.
- **Open apps by name, even misheard:** "open brae" still opens Brave. If two apps fit equally well, Dex asks which one.
- **Open and search:** "open Brave and search for cricket scores", "search for lofi on YouTube". Also works with Chrome, Netflix, Spotify, Play Store and Maps. In apps with no search link, Dex taps the app's own Search box and types (needs **Screen reader & taps**).
- **Play on YouTube:** "search for lofi on YouTube and play it" starts the first video, skipping ads.
- **Tap and scroll by name** (needs **Screen reader & taps**): "open Netflix and click the Kids profile", or one step at a time: "open Netflix", "click the Kids profile", "scroll down", "go back", "which app is open?". These run straight away because you named the button. Dex refuses buttons labelled Pay, Buy, Send, Delete, Allow and similar; it checks the English label, so icon-only buttons or other languages can be missed. Some video and banking apps hide their screen, so Dex can't tap there.
- **Screen & Assist:** "read my screen" and taps in other apps (only when you ask), plus a **Floating bubble** and **Assist overlay** (long-press power or Quick Settings tile) that snapshot screen text — with an Android 11+ screenshot fallback while hiding the orb — stream answers directly over the active app, and hand off to full chat via **⤢**.
- **Shortcuts:** an **Ask Dex** Quick Settings tile, long-press shortcuts on the app icon (Ask, Morning Brief, Expenses, Plans), and Dex as your phone's assistant (long-press power).

### 🔗 Dex Mesh: phone and tablet together

<div align="center">

<img src="assets/readme/dex-mesh.png" alt="Dex Mesh — Phone and Tablet Connected Over Home Wi-Fi" width="88%" />

</div>

Link a tablet and a phone over **home Wi-Fi or the phone's own hotspot**, using a 6-digit PIN. It works both ways.

**To pair**
1. On the phone, open *You › Linked devices* and turn on **Host mode**. It shows an address (with **Copy**) and a PIN.
2. On the tablet, open *You › Linked devices*, tap **Scan Wi-Fi** or type the address, enter the PIN and tap **Pair device**.
3. To control the tablet from the phone, turn on **Let your phone control this device** on the tablet. It's off until you do.

**From the tablet, use the phone:** ring it, share the clipboard, get the latest OTP, check its battery, switch its hotspot, use its IR blaster, or hand questions to its model.

**See and touch the tablet from the phone:** say "control my tablet". Its screen shows live on the phone, and your taps, swipes, typing, Back, Home and volume work there. It only works while the tablet allows it; a red sign on the tablet says so and stops it. Screen pictures are kept nowhere. For this, also turn on **Show and touch this screen** on the tablet.

**Send files between the two:** they go into *Downloads*, after you look at the card and tap.

**From the phone, use the tablet by asking:** the tablet appears under **Connected to this device** with Ring, Battery and Clipboard buttons, and you can say:

| For | Say |
|---|---|
| Apps and search | "Open Netflix on my tablet", "Open Brave and search for cricket scores on my tablet" |
| Getting around | "Go back", "Go to home screen", "Scroll down", "Click the Kids profile" … *on my tablet* |
| Find and play | "Search for lofi in YouTube on my tablet" lists up to 5 videos on the phone. Then "play 2", "show more", or tap a button |
| What can be tapped | "What profiles are available?" lists what's on the tablet's screen, with **Click …** buttons |
| Screen | "What's on my tablet's screen", "Which app is open on my tablet", "Take a screenshot on my tablet" |
| Media and settings | "Pause music", "Increase volume", "Turn on flashlight", "Set brightness to 40" … *on my tablet* |
| Time | "Set a timer for 10 minutes on my tablet", "Remind me to study at 6 pm on my tablet" |
| The tablet itself | "Ring my tablet", "Mute my tablet", "Lock my tablet", "What is the battery percentage in my tab" |

- Name the tablet to start. For the next 15 minutes, short follow-ups such as "click …", "scroll down", "go back", "pause" or "volume up" carry on there, and the reply names the device. Answers to a list ("play 2", "show more") work for 30 minutes. Opening an app without naming the tablet moves back to the phone.
- The phone's own SMS, calls and OTPs are never passed on.
- Tapping and reading the screen need **Screen reader & taps** on the tablet. Opening apps while Dex is in the background needs **Open apps from the background**, also in *Linked devices*.
- Dex has to be running on both. Removing a device changes the key, so it has to pair again.
- After the hotspot restarts, the phone's address can change and you may need to pair again.

**Offload modes** (tablet to phone): *Phone tasks* · *Smart auto* · *Always phone* · *Off*.

> [!WARNING]
> Mesh traffic is not encrypted yet. Use it on your own home Wi-Fi or hotspot, not on shared networks.

---

## ⚙️ How it works

<div align="center">

<img src="assets/readme/architecture.png" alt="How Dex Works — On-Device Pipeline & Outgoing PII Scrubber" width="100%" />

</div>

1. **Direct routes first.** Common requests are understood straight from your words: messages, calls, OTP, expenses, prices, weather, time, reminders. They're fast, they work without a model, and a small model can't misunderstand them.
2. **Only the tools that fit.** For everything else, Dex picks the 1–12 relevant tools out of 55 from the words of your request (and the previous one, for follow-ups).
3. **The model, or Needle, picks the action.** A capable model reads your question, recent chat and memories, and calls tools itself (ReAct loop). For small models, or with no model, Needle picks the tools instead.
4. **Safety checks.** Sending, calling and taps the model chooses show a card to check first (unless you turn that off). A button you name yourself is tapped straight away, except ones that pay, send, delete or allow. Phone numbers must come from you or your contacts.
5. **Cards.** Results show as interactive cards (message drafts, prices, weather, spend summary), drawn by Dex's own **A2UI** renderer.

<details>
<summary><b>Under the hood: native Android modules</b></summary>

| Module | Job |
|---|---|
| `DeviceAgentModule` | Permissions, device status, SMS, calls, contacts, clipboard, settings, apps, WhatsApp, hotspot, IR |
| `ModelManagerModule` | Model downloads (resumable), device specs, phone state (battery, heat) |
| `VoiceIOModule` + `VoiceNoteDecoder` | On-device speech recognition, TTS, and native `MediaCodec` audio-to-WAV decoding for shared voice notes |
| `PlansModule` + `ScheduledTaskService` | Exact-time reminders and background scheduled tasks |
| `AgentNotificationListenerService` | Reads notifications and keeps their reply handles |
| `AgentAccessibilityService` | Screen reading, Android 11+ screenshot capture, and taps, only on request |
| `AssistSupport` + `AssistActivity` | Floating bubble, overlay assist panel, and share sheet for text, files, and voice notes |
| `DexMeshModule` | Local host, pairing and requests for Dex Mesh, over Wi-Fi or hotspot |
| `ContactPickerModule` | The phone's own contact picker |
| `DayModule` + `RulesEngine`, `ScamCheck`, `ScrollGuard` | The day pages: new messages since the install, rules, fake-message check, app guard |
| `BankSms` | Tells real payments from offers and notices |
| `DexWidget` | The home screen widget |
| `PlacesModule` | Location for reminders by place and "how far from here" |
| `PhoneFilesModule` | Finds files by name, and photos by date and folder |
| `LanguageModule` | Translation on the phone (ML Kit) |
| `MeshRemote` | Shows the tablet's screen and passes on taps |
| `NetSecretsModule` | Private HTTP client and keys stored in the Android Keystore |
| `FilesModule` | Backups and attachments |
| `DexTileService` | The "Ask Dex" Quick Settings tile |
| `NeedleModule` + `android/needle/` | Needle through the Cactus engine (JNI bridge) |

</details>

---

## 🔒 Privacy by design

<div align="center">

<img src="assets/readme/privacy-vault.png" alt="Privacy by Design — Personal Data Stays on Your Phone" width="88%" />

</div>

Dex is built so your personal data stays on your phone.

- ✅ **AI on the phone:** chats are answered by the model on your phone, not a server.
- ✅ **Voice on the phone:** speech recognition and spoken replies use on-phone engines only.
- ✅ **Personal data stays home:** messages, contacts, notifications, calendar, memories and screen text are read on the phone and never uploaded.
- ✅ **From the install on:** Dex reads only messages that arrive after you install it.
- ✅ **Minimal web requests:** only your search words go out, with names, numbers and emails removed first. A name that is also in your contacts is asked about before it is looked up on a map, unless it is clearly a place ("Srinivas Nagar").
- ✅ **Your location is never sent by Dex:** it is used on the phone only, for reminders by place and distances from where you are. On the map, only the places you ask about and the points you pick go to the map services.
- ✅ **Files stay put:** Dex looks at file names, opens a file only when you tap it, and never deletes or moves one. Files found this way never go to Smart answers.
- ✅ **Smart answers are opt-in:** off by default, and even when on, they never receive turns that touched your phone's data.
- ✅ **No ads, no ad ID, and no tracking by Dex.** Google's ML Kit, which reads the text in photos and translates, does this on the phone, but [sends Google usage and performance figures](https://developers.google.com/ml-kit/terms), never your text or pictures.
- ✅ **Screen reader only when asked:** Dex reads the screen only when you ask, or while you allow control from your phone. With Scroll guard on, it also notices which app is open, not what is in it.
- ✅ **Activity log:** every outgoing request and every action Dex takes is listed, with Undo where possible.
- ✅ **Backups without secrets:** keys and passwords are never put in the backup file.

**What Android will ask for:** SMS, contacts, calls, microphone, notifications, calendar, photos, location, all files access, usage access and accessibility. Each one is optional and is asked for when a feature needs it; Dex works without the ones you leave off.

---

## 🚀 Get started

### Install the app

You need a 64-bit (arm64) phone with Android 7.0 or newer. 6 GB of memory or more is best for the AI models. Dex has been tried on Android 16 and 17.

**From a computer, with a cable (works best)**

1. Download **[Dex.apk](https://github.com/gokulnarayanagen-boop/mobileagent/releases/latest/download/Dex.apk)** (170 MB) and Android's [platform tools](https://developer.android.com/tools/releases/platform-tools).
2. On the phone, open *Settings › About phone* and tap **Build number** seven times. Then turn on **USB debugging** in *Developer options*.
3. Connect the phone, tap **Allow** on it, and run this in the folder with both downloads:

   ```bash
   adb install Dex.apk
   ```
4. Turn **USB debugging** off again when you are done.

**On the phone itself**

Download the same file in the phone's browser, open it, and let the browser install apps when Android asks.

> [!NOTE]
> Google Play Protect may block this second way, for example in India, because Dex asks for SMS, notifications and accessibility, which fraud apps misuse too. Dex uses them for your bank messages, for who is waiting for an answer, and for taps you ask for; [Privacy by design](#-privacy-by-design) says what happens with them. If it is blocked, use the cable.

**Is it the real one?** Only download Dex from this page. Android refuses an update that isn't signed with Dex's own key. To check the file, compare its SHA-256 with the one on the release page. The key's own SHA-256 fingerprint, shown by `apksigner verify --print-certs Dex.apk`, is:

```text
eecdd624dc16325a5e427c0d62d6e75b54df0e05cd42f9f952cb6ba70713f5e1
```

**Updates:** Dex doesn't update by itself. Install a newer `Dex.apk` over the old one (`adb install -r Dex.apk`); your chats and models stay.

### Build it yourself: what you need

- Node.js 20+ and npm
- Android Studio (use its bundled **JDK 21**)
- Android SDK 36
- An Android phone, Android 7.0 or newer. An arm64 phone with 6 GB+ RAM is recommended for the AI models.

### Build and install

```bash
# 1. Install packages
npm install

# 2. Check everything
npx tsc --noEmit
npx jest

# 3. Build the release APK (arm64)
cd android
JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home" \
  ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a

# 4. Install on a phone connected with USB debugging
adb install -r app/build/outputs/apk/release/app-release.apk
```

Your own build is signed with the debug key, so it can't be installed over the downloaded Dex, or the other way round. To sign with your own key, add `-PdexKey=/path/to/keystore.properties` with `storeFile`, `storePassword`, `keyAlias` and `keyPassword` in that file.

### First run

1. **Choose what Dex may read:** messages, bank SMS and screenshots, one at a time. You can skip any of them and change it later in *You*.
2. **Load a model:** open *You › AI model*, tap **Get** on the model marked *Best for your phone*, then **Load**. Optionally run **Find best settings**.
3. **Grant access:** open *You › Phone access* and turn on what else you want Dex to use, such as calls, the microphone, your calendar, files, or Screen reader & taps.
4. **Try it:** "What's the weather in Chennai?", "Send hi to Amma on WhatsApp", "Sensex value", or tap the waveform button for voice mode.

> [!TIP]
> Installed from a computer rather than the Play Store? Android may block **Screen reader & taps** as a "Restricted setting". Go to *Settings › Apps › Dex › ⋮ › Allow restricted settings* first.

---

## 🗂️ Project layout

```text
App.tsx                     App shell: models, settings, sheets, persistence
assets/
├── logos/                  App icon concepts and Midnight Orb vector source
└── readme/                 README showcase, architecture, Mesh, and privacy visuals
src/
├── day/                    Today, money, bank SMS, bills, loans, expiry dates, places, rules, widget
├── files/                  Find and send files, photos by date and folder
├── language/               Indian languages: commands, replies, translation
├── agent/                  Orchestrator, direct routes, app names, search & taps, messages, expenses
├── assist/                 Overlay Assist panel (screen snapshot, ask in place) and SharedVoiceNote
├── llm/                    llama.cpp engine, Needle, device tuning, speed test
├── voice/                  Speech in/out, voice-mode confirmations
├── web/                    Web search, facts, news, weather, live prices, maps and routes
├── tools/                  The 55 phone tools, per-request tool picking, safety rules
├── plans/                  Reminders, calendar, scheduled tasks, TodoStore & voice-note parser
├── brief/                  Morning brief
├── mesh/                   Dex Mesh: pairing, linked devices, tablet commands, screen and files
├── memory/                 Saved facts and past-chat search
├── cloud/                  Optional smart mode (Claude)
├── a2ui/                   Interactive card renderer
├── ui/                     Day pages, chat, sheets, map and other components
└── native/                 Bridges to the Kotlin modules
android/app/src/main/java/com/mobileagent/   Kotlin modules and services
android/needle/             Needle bridge: Cactus engine + JNI (build.sh)
__tests__/                  2,505 tests in 88 suites
```

---

## 🧪 Tests

```bash
npx jest
```

The test suite covers the parts where mistakes would matter most:
- understanding requests (messages, calls, OTP, expenses, prices, time)
- contact matching and the made-up-number guard
- the privacy filters for web, maps and Smart answers
- telling real payments from offers, and finding the kind of spending
- places, routes and pins on the map
- speed tuning and the morning brief
- voice confirmations and the card actions
- tool picking, Needle's output parsing and the model suggestions
- Assist screen prompt building and overlay routing
- tablet commands, misheard app names, and the buttons Dex must never tap
- voice notes to to-dos, carry-over storage, and model-loading wait behavior

---

## 🙏 Credits

- [llama.cpp](https://github.com/ggml-org/llama.cpp) via [llama.rn](https://github.com/mybigday/llama.rn), and [whisper.cpp](https://github.com/ggml-org/whisper.cpp) via whisper.rn
- [Needle](https://huggingface.co/Cactus-Compute/needle3) and the [Cactus](https://github.com/cactus-compute/cactus) engine by Cactus Compute (Apache-2.0)
- Models by Qwen (Alibaba), Google (Gemma) and Meta (Llama), under their own licences
- Free data: Open-Meteo, Wikipedia, Wikimedia Commons, DuckDuckGo, Google News, Yahoo Finance
- Maps: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, with [Photon](https://photon.komoot.io), [Nominatim](https://nominatim.org) and [OSRM](https://project-osrm.org)
- Text in photos and translation: Google ML Kit

---

<div align="center">

<img src="assets/logos/concept-1-midnight-orb.png" alt="Dex" width="44" />

Made with 💚 by **Gokul**

</div>
