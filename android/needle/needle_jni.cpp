// Dex <-> Cactus engine bridge for Needle (on-device tool picking).
// Needle reads a request plus the tools Dex offers and returns the tool
// calls as JSON. Everything runs on the phone.
#include <jni.h>
#include <mutex>
#include <string>
#include <vector>
#include <cstdio>
#include "cactus.h"

static std::mutex g_lock;
static std::vector<unsigned char> g_weights;  // kept alive while loaded
static bool g_loaded = false;

static std::string toStd(JNIEnv* env, jstring s) {
  if (!s) return std::string();
  const char* c = env->GetStringUTFChars(s, nullptr);
  std::string out(c ? c : "");
  if (c) env->ReleaseStringUTFChars(s, c);
  return out;
}

static jstring lastError(JNIEnv* env) {
  const char* e = cactus_last_error();
  return env->NewStringUTF(e ? e : "unknown error");
}

extern "C" JNIEXPORT jstring JNICALL
Java_com_mobileagent_agent_NeedleModule_nativeLoad(JNIEnv* env, jclass, jstring jpath, jint threads) {
  std::lock_guard<std::mutex> guard(g_lock);
  std::string path = toStd(env, jpath);
  FILE* f = std::fopen(path.c_str(), "rb");
  if (!f) return env->NewStringUTF("could not open the model file");
  std::fseek(f, 0, SEEK_END);
  long size = std::ftell(f);
  std::fseek(f, 0, SEEK_SET);
  if (size <= 0) {
    std::fclose(f);
    return env->NewStringUTF("the model file is empty");
  }
  std::vector<unsigned char> buf(static_cast<size_t>(size));
  size_t got = std::fread(buf.data(), 1, buf.size(), f);
  std::fclose(f);
  if (got != buf.size()) return env->NewStringUTF("could not read the model file");
  if (threads > 0) cactus_set_threads(threads);
  int rc = cactus_load(buf.data(), static_cast<unsigned long long>(buf.size()));
  if (rc < 0) return lastError(env);
  g_weights.swap(buf);
  g_loaded = true;
  return nullptr;  // null = loaded
}

// One request: set the tools, ask, return the engine's JSON (or "ERR:<why>").
extern "C" JNIEXPORT jstring JNICALL
Java_com_mobileagent_agent_NeedleModule_nativePick(
    JNIEnv* env, jclass, jstring jsystem, jstring jtools, jstring jinput, jint maxTokens) {
  std::lock_guard<std::mutex> guard(g_lock);
  if (!g_loaded) return env->NewStringUTF("ERR:Needle is not loaded");
  std::string system = toStd(env, jsystem);
  std::string tools = toStd(env, jtools);
  std::string input = toStd(env, jinput);
  cactus_reset();
  if (cactus_init(system.empty() ? nullptr : system.c_str(), tools.c_str(), nullptr) < 0) {
    std::string e = std::string("ERR:") + (cactus_last_error() ? cactus_last_error() : "init failed");
    return env->NewStringUTF(e.c_str());
  }
  std::vector<char> out(64 * 1024);
  int n = cactus_complete(input.c_str(), nullptr, 0, maxTokens > 0 ? maxTokens : 256,
                          out.data(), static_cast<int>(out.size()));
  if (n < 0) {
    std::string e = std::string("ERR:") + (cactus_last_error() ? cactus_last_error() : "complete failed");
    return env->NewStringUTF(e.c_str());
  }
  if (n >= static_cast<int>(out.size())) n = static_cast<int>(out.size()) - 1;
  out[static_cast<size_t>(n)] = '\0';
  return env->NewStringUTF(out.data());
}

extern "C" JNIEXPORT jboolean JNICALL
Java_com_mobileagent_agent_NeedleModule_nativeIsLoaded(JNIEnv*, jclass) {
  std::lock_guard<std::mutex> guard(g_lock);
  return g_loaded ? JNI_TRUE : JNI_FALSE;
}
