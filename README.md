# MobileAgent

An on-device Android AI agent built with React Native (`0.83.10`), TypeScript, `llama.rn` (`llama.cpp`), a custom Kotlin Android bridge, and an A2UI dynamic card renderer.

## Architecture

### Native Android Bridge (`android/app/src/main/java/com/mobileagent/agent/`)
- **`DeviceAgentModule.kt`**: Exposes Android permissions, live hardware telemetry (battery %, charging, network, volume, brightness, DND, flashlight, total/available RAM), clipboard read/write, launchable app discovery & launch, URL opening, alarms/timers, phone calls, contact search, SMS read/send, notification capture/reply, on-screen UI inspection & interaction, and `TextToSpeech` / `SpeechRecognizer`.
- **`ModelManagerModule.kt`**: Reports device RAM & free storage, lists locally stored `.gguf` files, downloads models with redirect handling & `Range`-based resume (`ModelDownloadProgress` events), supports cancellation/deletion, and imports external `.gguf` files via Android's document picker (`ACTION_OPEN_DOCUMENT`).
- **`AgentNotificationListenerService.kt` & `NotificationStore.kt`**: Captures recent incoming notifications (including `MessagingStyle` payloads and `RemoteInput` inline-reply handles) in a rolling 100-item thread-safe buffer.
- **`AgentAccessibilityService.kt`**: Snapshots visible text and indexed interactive UI elements (`click`, `type`, `scroll`, `back`, `home`, `recents` + gesture fallbacks).
- **`DeviceAgentPackage.kt`**: Registers native modules in `MainApplication.kt`.

### TypeScript Agent & UI Layer (`src/`)
- **Native Wrappers**: `src/native/DeviceAgent.ts`, `src/native/ModelManager.ts` (with `CURATED_GGUF_CATALOG`: `Qwen2.5-3B-Instruct`, `Qwen2.5-1.5B-Instruct`, `Llama-3.2-3B-Instruct`, `Gemma-3-4B-IT`).
- **Local LLM Engine**: `src/llm/LlamaEngine.ts` wrapping `llama.rn` (`initLlama`, streaming completion, stop, release).
- **Tools & Safety**: `src/tools/ToolRegistry.ts` defines 20 Android device tools (`TOOL_SPECS`), prompt assembly (`buildSystemPrompt`), `<tool_call>` / fenced-JSON parsing (`parseToolCalls`), and Tier-2 approval gating (`requiresApproval` defaults to `true` for `send_sms`, `reply_to_notification`, `make_call`, and `perform_ui_action`).
- **Orchestrator & A2UI**: `src/agent/AgentOrchestrator.ts` and `src/agent/RealSurfaceBuilder.ts` run a multi-step local LLM ReAct loop when a `.gguf` model is loaded, or Direct Native Mode when no model is loaded, rendering interactive A2UI surfaces (`src/a2ui/`).
- **UI**: `App.tsx`, `src/ui/screens/AgentScreen.tsx`, `src/ui/screens/ModelsSheet.tsx`, `src/ui/components/VoiceOverlay.tsx`, `src/ui/screens/AccessSheet.tsx`, `src/ui/screens/PersonalizationSheet.tsx`.

## Development & Verification

```bash
# Type-check and run unit tests
npx tsc --noEmit
npm test -- --watchAll=false

# Build Android debug APK (arm64-v8a)
cd android
./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a --no-daemon

# Install on a connected ADB device with Metro reverse forwarding
adb reverse tcp:8081 tcp:8081
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## On-Device Setup (Permissions & GGUF Models)

1. **Permissions & System Services**: Open the **Access** sheet in the app to grant runtime permissions (SMS, Contacts, Phone, Microphone, Notifications) and enable **Notification Listener**, **Accessibility Service**, **Display Over Other Apps**, and **Modify System Settings** in Android Settings.
2. **Local GGUF Models**: Open **Local Models** to download a curated `.gguf` model directly to app storage, or tap **Import Local GGUF** to pick an existing `.gguf` file from device storage, then load it into RAM. Direct Native Mode works without a loaded `.gguf` for direct tool commands (device controls, messages/notifications summary, opening apps, alarms, and timers).
