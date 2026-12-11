<div align="center">

# 🟢 Dex

### A private AI assistant that lives on your Android phone

Chat, talk, send messages, check prices and run your phone, with the AI running **on the phone itself**.
Your messages, contacts and voice never leave it.

![Android](https://img.shields.io/badge/Android-7.0%2B-3DDC84?logo=android&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.83-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?logo=typescript&logoColor=white)
![Kotlin](https://img.shields.io/badge/Kotlin-native%20modules-7F52FF?logo=kotlin&logoColor=white)
![llama.cpp](https://img.shields.io/badge/AI-llama.cpp%20on%20device-0D9488)
![Tests](https://img.shields.io/badge/tests-353%20passing-2DD4BF)

[Features](#-what-dex-can-do) · [How it works](#-how-it-works) · [Privacy](#-privacy-by-design) · [Get started](#-get-started) · [Project layout](#-project-layout)

</div>

---

## ✨ Highlights

| | |
|---|---|
| 🧠 **AI on your phone** | Runs open models (Qwen, Llama, Gemma) with `llama.cpp`. Works offline, no account. |
| 🎙️ **Voice mode** | Talk naturally; Dex answers out loud with live captions and keeps listening, like a call. |
| 📱 **Does things, not just talks** | 53 phone tools: messages, WhatsApp, calls, reminders, calendar, torch, hotspot, IR remote… |
| 🔎 **Live answers** | News, weather, Sensex/Nifty, share prices and currency rates, from free sources, no keys. |
| 💸 **Money** | Latest OTP in one tap, and a spending summary from your bank SMS. |
| 🔗 **Dex Mesh** | Pair a tablet with your phone over home Wi-Fi and use the phone's SMS, OTP, IR and hotspot from it. |
| 🔒 **Private by design** | Personal data stays on the phone. Every outgoing request is listed in the Activity log. |

---

## 🧭 What Dex can do

### 💬 Chat with an AI that runs on the phone

- **Models you can download in the app:** Qwen 2.5 3B, Qwen 2.5 1.5B, Llama 3.2 3B and Gemma 3 4B (Gemma can also look at photos with its vision add-on). You can also import any `.gguf` file.
- **Best for your phone:** Dex reads your phone's memory and processor cores, marks the model that fits best, and picks starting settings. **Find best settings** runs a one-minute speed test (4 / 6 / 8 threads and GPU) and keeps the fastest.
- **Fast replies:** Dex reads its instructions once when the model loads and reuses them on every message, so only your new words need reading. It also lightens the settings while the phone is hot or on battery saver.
- **Remembers your model:** after a restart or update, the model you had loads again by itself.
- **Memory:** "Remember that my sister is Priya" is saved and used in later chats; "what did we talk about yesterday?" searches your past chats. All of it stays on the phone.
- **Attachments:** add photos and documents; Dex reads them on the phone.
- **Smart mode (optional, off by default):** for hard questions you can use Claude with your own API key. Anything that touched your phone's data (messages, contacts, calendar…) is never sent, and phone numbers and emails are blanked out.

### 🎙️ Voice mode

Tap the teal waveform button in chat.

1. **Listening:** your words appear as you speak. Pause to send, or tap the orb to send now.
2. **Thinking:** a chip shows what Dex is doing ("Got the live price", "Found the contact").
3. **Speaking:** the reply is read aloud with captions that light up word by word. Cards (prices, weather, message drafts) appear below.
4. **Listening again:** after the answer Dex keeps listening for about 30 seconds, so it works like a conversation. Tap the orb to interrupt.

- Say **"yes"**, **"send it"**, **"call"**, **"haan"** or **"sari"** to confirm a card, and **"no"**, **"cancel"** or **"nahi"** to cancel it.
- Speech is recognised **on the phone** (Whisper, or Android's offline recognizer), and replies are spoken with an **on-phone voice**. Dex never falls back to an online recognizer or a server voice.
- The mic stays off while Dex is thinking, and Dex warns you if media volume is at zero.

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
- **Send without asking (optional):** turn off asking in *Phone access & safety*, and Dex sends texts and makes calls straight away, but only when it's sure who you mean. With **Screen reader & taps** on, Dex can even press WhatsApp's Send button, after checking the typed text is exactly your message.

### 🌐 Live answers from the web

| Ask | Source | Example answer |
|---|---|---|
| "Weather in Nellore" | Open-Meteo | ☀️ 29°C, mainly clear · today 20–29°C |
| "Today gold rate", "latest news" | Google News headlines (your country, from the SIM) | Headlines with publisher and time |
| "Sensex value", "Reliance share price", "dollar rate" | Yahoo Finance | **84,378.97** ▼ 0.16% · Live |
| "Who is Sundar Pichai" | Wikipedia + DuckDuckGo | Answer with photo |
| "Show me pictures of Taj Mahal" | Wikimedia Commons | A row of photos |
| "What time is it in London" | Phone clock + time zone | In London it's 7:03 AM, 5 h 30 min behind you |

- Nothing needs a key or an account. Only your search words are sent, with names, numbers and emails removed first.
- Optional providers: a **Brave Search** key or your own **SearXNG** server, for full web results.
- With a model loaded, the model writes the answer in its own words from the facts Dex fetched.

### 💸 OTP and expenses

- **"What's my OTP?"** finds the latest one-time code in your SMS and notifications and copies it.
- **"How much did I spend this month?"** reads bank and UPI SMS on the phone and shows a **Spend Summary**: total spent, credited, top categories and recent transactions.
- **Not mine:** tap it on any transaction (a transfer to yourself, a family card…) to leave it out of your totals. Dex remembers it, and **Show again** brings it back.
- **Add your own:** "add 30rs for tea", "spent 200 on petrol", "I paid 50 rupees for parking". Dex picks the category for you.
- **Clear:** "clear the expenses I added today" removes the ones you added.

### 🗓️ Plans, reminders and the morning brief

- **Reminders:** "Remind me to pay rent tomorrow at 9" rings exactly on time, even after a restart, with Done and Snooze buttons.
- **Calendar:** shows and adds events, and "what's on tomorrow?" lists them.
- **Scheduled tasks:** "Every morning at 8, brief me" runs by itself and posts the answer as a notification.
- **Morning brief:** turn it on in *Plans*, pick a time and your city. Each morning you get the weather, gold rate, today's plans, who messaged you and the top news. You can also just say "brief me" any time.

### 🔧 Phone controls

- **Settings:** torch, volume, brightness, Do Not Disturb, ringer, Wi-Fi, Bluetooth, auto-rotate, alarms and timers.
- **Mobile hotspot:** "Turn on hotspot" uses the Quick Settings tile or the phone maker's own hotspot page (vivo, Samsung, Xiaomi…).
- **IR remote** (phones with an IR blaster): "turn off the TV", "AC to 24". Pick your TV and AC brands in *Devices*.
- **Media and maps:** control playback, see what's playing, navigate, search places.
- **Screen:** "read my screen" and taps in other apps, but only when you ask.
- **Shortcuts:** an **Ask Dex** Quick Settings tile, long-press shortcuts on the app icon (Ask, Morning Brief, Expenses, Plans), and Dex as your phone's assistant (long-press power).

### 🔗 Dex Mesh: phone and tablet together

Pair a tablet with your phone over **home Wi-Fi**, using a 6-digit PIN. From the tablet you can then:

- ring your phone to find it
- pull or send the clipboard
- get the latest OTP
- check the phone's battery
- switch its hotspot
- use its IR blaster
- hand questions to the phone's model

**Offload modes:** *Phone tasks* · *Smart auto* · *Always phone* · *Off*.

> ⚠️ Mesh traffic is not encrypted yet. Use it on your own home Wi-Fi, not on shared networks.

---

## ⚙️ How it works

```mermaid
flowchart TD
    A["🗣️ You type or speak"] --> B{"Can the phone answer directly?"}
    B -- "time · reminders · messages · calls · OTP · expenses · prices · weather" --> C["⚡ Direct route<br/>(no model needed, instant)"]
    B -- "open question" --> D["🧠 On-phone model<br/>(llama.cpp)"]
    C --> E["Facts + cards"]
    D -- "tool call" --> F["📱 53 phone tools<br/>(Kotlin modules)"]
    F --> D
    E --> G{"Model loaded?"}
    G -- yes --> H["Model writes the reply<br/>from the facts only"]
    G -- no --> I["Plain answer"]
    H --> J["💬 Chat · 🔊 Voice · 🃏 Cards"]
    I --> J
    D --> J
```

1. **Direct routes first.** Common requests are understood straight from your words: messages, calls, OTP, expenses, prices, weather, time, reminders. They're fast, they work without a model, and a small model can't misunderstand them.
2. **The model for everything else.** The on-phone model reads your question, recent chat and memories, and can call any of the 53 tools (ReAct loop).
3. **Safety checks.** Sending, calling and tapping in other apps show a card to check first (unless you turn that off). Phone numbers must come from you or your contacts.
4. **Cards.** Results show as interactive cards (message drafts, prices, weather, spend summary), drawn by Dex's own **A2UI** renderer.

<details>
<summary><b>Under the hood: native Android modules</b></summary>

| Module | Job |
|---|---|
| `DeviceAgentModule` | Permissions, device status, SMS, calls, contacts, clipboard, settings, apps, WhatsApp, hotspot, IR |
| `ModelManagerModule` | Model downloads (resumable), device specs, phone state (battery, heat) |
| `VoiceIOModule` | On-device speech recognition and on-phone text-to-speech |
| `PlansModule` + `ScheduledTaskService` | Exact-time reminders and background scheduled tasks |
| `AgentNotificationListenerService` | Reads notifications and keeps their reply handles |
| `AgentAccessibilityService` | Screen reading and taps, only on request |
| `DexMeshModule` | Home-network host, pairing and requests for Dex Mesh |
| `ContactPickerModule` | The phone's own contact picker |
| `NetSecretsModule` | Private HTTP client and keys stored in the Android Keystore |
| `FilesModule` | Backups and attachments |
| `DexTileService` | The "Ask Dex" Quick Settings tile |

</details>

---

## 🔒 Privacy by design

Dex is built so your personal data stays on your phone.

- ✅ **AI on the phone:** chats are answered by the model on your phone, not a server.
- ✅ **Voice on the phone:** speech recognition and spoken replies use on-phone engines only.
- ✅ **Personal data stays home:** messages, contacts, notifications, calendar, memories and screen text are read on the phone and never uploaded.
- ✅ **Minimal web requests:** only your search words go out, with names, numbers and emails removed first.
- ✅ **Smart mode is opt-in:** it's off by default, and even when on, it never receives turns that touched your phone's data.
- ✅ **No location permission, no ad ID, no analytics, no crash reporters.**
- ✅ **Screen reader only when asked:** it never reads in the background.
- ✅ **Activity log:** every outgoing request and every action Dex takes is listed, with Undo where possible.
- ✅ **Backups without secrets:** keys and passwords are never put in the backup file.

---

## 🚀 Get started

### What you need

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

### First run

1. **Load a model:** open **Models**, tap **Get** on the model marked *Best for your phone*, then **Load**. Optionally run **Find best settings**.
2. **Grant access:** open **Phone access & safety** and turn on what you want Dex to use: Messages & contacts, Calls, Microphone, Calendar, App notifications, and optionally Screen reader & taps.
3. **Try it:** "What's the weather in Chennai?", "Send hi to Amma on WhatsApp", "Sensex value", or tap the waveform button for voice mode.

> 💡 Installed from a computer rather than the Play Store? Android may block **Screen reader & taps** as a "Restricted setting". Go to *Settings › Apps › Dex › ⋮ › Allow restricted settings* first.

---

## 🗂️ Project layout

```text
App.tsx                     App shell: models, settings, sheets, persistence
src/
├── agent/                  Orchestrator, direct routes, messages & contacts, OTP & expenses
├── llm/                    llama.cpp engine, device tuning, speed test
├── voice/                  Speech in/out, voice-mode confirmations
├── web/                    Web search, news, weather, live prices, cards
├── tools/                  The 53 phone tools and safety rules
├── plans/                  Reminders, calendar, scheduled tasks
├── brief/                  Morning brief
├── mesh/                   Dex Mesh client
├── memory/                 Saved facts and past-chat search
├── cloud/                  Optional smart mode (Claude)
├── a2ui/                   Interactive card renderer
├── ui/                     Screens, sheets and components
└── native/                 Bridges to the Kotlin modules
android/app/src/main/java/com/mobileagent/   Kotlin modules and services
__tests__/                  353 tests across 25 suites
```

---

## 🧪 Tests

```bash
npx jest
```

The 353 tests cover the parts where mistakes would matter most:
- understanding requests (messages, calls, OTP, expenses, prices, time)
- contact matching and the made-up-number guard
- the privacy filters for web and Smart mode
- speed tuning and the morning brief
- voice confirmations and the card actions

---

<div align="center">

Made with 💚 by **Gokul**

</div>
