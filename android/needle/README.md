# Needle bridge

`libdexneedle.so` lets Dex run **Needle** (Cactus Compute), a ~35 MB on-phone
model that picks tool calls. Dex uses it when no chat model is loaded, or the
loaded model is weak at tool calling (Gemma, the smallest models).

- `libcactus.a`, `cactus.h`: Cactus engine 4.2.2, android-arm64, from
  https://huggingface.co/Cactus-Compute/cactus (Apache-2.0, see `LICENSE-cactus`).
- `needle_jni.cpp`: Dex's JNI bridge (load the model, pick tool calls).
- `build.sh`: rebuilds `app/src/main/jniLibs/arm64-v8a/libdexneedle.so` with the NDK.

The Needle weights (`needle3.cact`, Apache-2.0) are not bundled: the app
downloads them from https://huggingface.co/Cactus-Compute/needle3 when the
user taps **Get** in Models.
