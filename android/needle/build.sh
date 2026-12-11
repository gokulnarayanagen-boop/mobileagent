#!/bin/sh
# Builds libdexneedle.so (Dex's bridge to the Cactus engine) for arm64 phones.
# Cactus engine: https://huggingface.co/Cactus-Compute/cactus (release 4.2.2,
# android-arm64, Apache-2.0). Run again after updating libcactus.a.
set -e
cd "$(dirname "$0")"
NDK=$(ls -d "$HOME"/Library/Android/sdk/ndk/* | sort -V | tail -1)
CXX="$NDK/toolchains/llvm/prebuilt/darwin-x86_64/bin/aarch64-linux-android24-clang++"
OUT=../app/src/main/jniLibs/arm64-v8a
mkdir -p "$OUT"
"$CXX" -shared -fPIC -O2 -std=c++17 -static-libstdc++ \
  -Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384 \
  needle_jni.cpp libcactus.a -llog -lm \
  -o "$OUT/libdexneedle.so"
echo "built $OUT/libdexneedle.so"
