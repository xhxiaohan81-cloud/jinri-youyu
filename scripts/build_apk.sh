#!/usr/bin/env bash
# 构建「今日有鱼」Android APK（无需 Gradle）。
#
# 依赖：
#   JDK 17+（java / javac / jar / keytool）
#   Android SDK Platform 33 的 android.jar
#   aapt2、zipalign、apksigner（Android SDK build-tools）
#   d8.jar（build-tools 的 lib/d8.jar，或单独下载）
#   python3
#
# 可用环境变量覆盖路径：
#   JAVA_HOME  ANDROID_HOME  ANDROID_SDK_ROOT  BUILD_TOOLS_DIR
#   ANDROID_JAR  D8_JAR  AAPT2  ZIPALIGN  APKSIGNER
#   KEYSTORE  KEYSTORE_PASS  KEY_ALIAS
#   OUT_DIR
#
# 示例（把尖括号内容换成本机路径）：
#   JAVA_HOME=/usr/lib/jvm/java-17-openjdk-arm64 \
#   ANDROID_JAR=$HOME/android-sdk/platforms/android-33/android.jar \
#   D8_JAR=$HOME/android-sdk/build-tools/34.0.0/lib/d8.jar \
#   AAPT2=$HOME/android-sdk/build-tools/34.0.0/aapt2 \
#   ZIPALIGN=$HOME/android-sdk/build-tools/34.0.0/zipalign \
#   APKSIGNER=$HOME/android-sdk/build-tools/34.0.0/apksigner \
#   scripts/build_apk.sh
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ANDROID_DIR="$ROOT_DIR/android"
BUILD_DIR="$ANDROID_DIR/build"
ASSETS_DIR="$ANDROID_DIR/assets/www"

if [ -n "${JAVA_HOME:-}" ]; then
  export PATH="$JAVA_HOME/bin:$PATH"
fi

SDK_ROOT="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
BUILD_TOOLS_DIR="${BUILD_TOOLS_DIR:-}"
if [ -z "$BUILD_TOOLS_DIR" ] && [ -n "$SDK_ROOT" ]; then
  BUILD_TOOLS_DIR="$(ls -d "$SDK_ROOT"/build-tools/* 2>/dev/null | sort -V | tail -1 || true)"
fi

ANDROID_JAR="${ANDROID_JAR:-${SDK_ROOT:+$SDK_ROOT/platforms/android-33/android.jar}}"
D8_JAR="${D8_JAR:-${BUILD_TOOLS_DIR:+$BUILD_TOOLS_DIR/lib/d8.jar}}"
AAPT2="${AAPT2:-${BUILD_TOOLS_DIR:+$BUILD_TOOLS_DIR/aapt2}}"
ZIPALIGN="${ZIPALIGN:-${BUILD_TOOLS_DIR:+$BUILD_TOOLS_DIR/zipalign}}"
APKSIGNER="${APKSIGNER:-${BUILD_TOOLS_DIR:+$BUILD_TOOLS_DIR/apksigner}}"
KEYSTORE="${KEYSTORE:-$ANDROID_DIR/autoplan.keystore}"
KEYSTORE_PASS="${KEYSTORE_PASS:-autoplan123}"
KEY_ALIAS="${KEY_ALIAS:-autoplan}"
OUT_DIR="${OUT_DIR:-$ROOT_DIR/dist}"
VERSION_NAME="$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$ANDROID_DIR/AndroidManifest.xml" | head -1)"

die() {
  echo "错误：$*" >&2
  exit 1
}

[ -n "$ANDROID_JAR" ] && [ -f "$ANDROID_JAR" ] || die "未找到 android.jar，请设置 ANDROID_JAR（需要 Android Platform 33）或 ANDROID_HOME。"
[ -n "$D8_JAR" ] && [ -f "$D8_JAR" ] || die "未找到 d8.jar，请设置 D8_JAR（例如 build-tools/<版本>/lib/d8.jar）。"
for pair in "AAPT2=$AAPT2" "ZIPALIGN=$ZIPALIGN" "APKSIGNER=$APKSIGNER"; do
  name="${pair%%=*}"
  tool="${pair#*=}"
  [ -n "$tool" ] || die "未设置 $name，请指定工具路径。"
  command -v "$tool" >/dev/null 2>&1 || die "找不到可执行文件：$name=$tool"
done
for cmd in java javac jar keytool python3; do
  command -v "$cmd" >/dev/null 2>&1 || die "缺少命令：$cmd"
done
[ -n "$VERSION_NAME" ] || die "无法从 AndroidManifest.xml 读取 versionName。"

# 1. 同步网页资源到 assets/www
rm -rf "$ASSETS_DIR"
mkdir -p "$ASSETS_DIR"
for f in index.html styles.css app.js scheduler.js sw.js manifest.webmanifest \
         icon-192.png icon-512.png icon-maskable-512.png icon.svg; do
  [ -f "$ROOT_DIR/$f" ] || die "缺少网页资源：$f"
  cp "$ROOT_DIR/$f" "$ASSETS_DIR/$f"
done

# 2. 编译资源与链接
rm -rf "$BUILD_DIR"
mkdir -p "$BUILD_DIR/classes" "$BUILD_DIR/dex"
"$AAPT2" compile --dir "$ANDROID_DIR/res" -o "$BUILD_DIR/res.zip"
"$AAPT2" link -o "$BUILD_DIR/base.apk" -I "$ANDROID_JAR" \
  --manifest "$ANDROID_DIR/AndroidManifest.xml" -R "$BUILD_DIR/res.zip" \
  --min-sdk-version 23 --target-sdk-version 33

# 3. 编译 Java 并转换为 dex
mapfile -t JAVA_SOURCES < <(find "$ANDROID_DIR/java" -name '*.java' -print)
javac -encoding UTF-8 -source 8 -target 8 -Xlint:-options \
  -bootclasspath "$ANDROID_JAR" -d "$BUILD_DIR/classes" "${JAVA_SOURCES[@]}"
jar cf "$BUILD_DIR/classes.jar" -C "$BUILD_DIR/classes" .
java -cp "$D8_JAR" com.android.tools.r8.D8 --release --lib "$ANDROID_JAR" \
  --min-api 23 --output "$BUILD_DIR/dex" "$BUILD_DIR/classes.jar"

# 4. 打包网页资源与 classes.dex
python3 - "$BUILD_DIR/base.apk" "$BUILD_DIR/unaligned.apk" "$ASSETS_DIR" "$BUILD_DIR/dex/classes.dex" <<'PY'
import os
import sys
import zipfile

base, out, assets_dir, dex = sys.argv[1:5]
with zipfile.ZipFile(base) as zin, zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        if item.filename == 'classes.dex' or item.filename.startswith('assets/'):
            continue
        zout.writestr(item, zin.read(item.filename))
    for root, _dirs, files in os.walk(assets_dir):
        for name in files:
            path = os.path.join(root, name)
            arcname = 'assets/www/' + os.path.relpath(path, assets_dir).replace(os.sep, '/')
            zout.write(path, arcname)
    zout.write(dex, 'classes.dex')
PY

# 5. 对齐、签名
"$ZIPALIGN" -f -p 4 "$BUILD_DIR/unaligned.apk" "$BUILD_DIR/aligned.apk"

mkdir -p "$(dirname "$KEYSTORE")"
if [ ! -f "$KEYSTORE" ]; then
  echo "未找到签名证书，生成新的调试证书：$KEYSTORE"
  keytool -genkeypair -keystore "$KEYSTORE" -alias "$KEY_ALIAS" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "$KEYSTORE_PASS" -keypass "$KEYSTORE_PASS" \
    -dname "CN=Youyu, O=Youyu, C=CN" >/dev/null 2>&1
fi

"$APKSIGNER" sign --ks "$KEYSTORE" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEYSTORE_PASS" --key-pass "pass:$KEYSTORE_PASS" \
  --out "$BUILD_DIR/youyu-signed.apk" "$BUILD_DIR/aligned.apk"

mkdir -p "$OUT_DIR"
OUT_APK="$OUT_DIR/今日有鱼-v$VERSION_NAME.apk"
cp "$BUILD_DIR/youyu-signed.apk" "$OUT_APK"
"$APKSIGNER" verify --verbose "$OUT_APK" >/dev/null
echo "已生成：$OUT_APK"
