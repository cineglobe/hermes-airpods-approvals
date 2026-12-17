#!/usr/bin/env bash
# Build the Mac helper from the source in helper/ next to this script and install it. Nothing is downloaded.
#
#   desktop/install-helper.sh   (Install in the plugin's settings runs it for you)
#
# macOS only allows head motion for a real app bundle started by Launch Services, so this builds a
# small .app rather than a command-line tool. It needs the Xcode Command Line Tools.
set -euo pipefail

name="Hermes AirPods"
app="$HOME/Applications/$name.app"
root="$(cd "$(dirname "$0")" && pwd)"

if [[ "$(uname)" != "Darwin" ]]; then
  echo "The helper runs on the Mac your AirPods connect to." >&2
  exit 1
fi

command -v swift >/dev/null || { echo "Swift not found. Run: xcode-select --install" >&2; exit 1; }

# Built outside the plugin folder, so no compiled files ever sit inside it.
build="${TMPDIR:-/tmp}/hermes-airpods-build"
swift build --package-path "$root/helper" --scratch-path "$build" -c release
binary="$(swift build --package-path "$root/helper" --scratch-path "$build" -c release --show-bin-path)/HermesAirPods"

pkill -x HermesAirPods || true
rm -rf "$app"
mkdir -p "$app/Contents/MacOS"
cp "$binary" "$app/Contents/MacOS/HermesAirPods"
cp "$root/helper/Info.plist" "$app/Contents/Info.plist"
# Signed for this Mac only. macOS asks for Motion access again after a rebuild.
codesign --force --sign - "$app"

/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"

# Hermes Desktop won't launch apps for a plugin, so a launch job does it: macOS opens the helper when
# the plugin writes this file, and at no other time.
label="dev.cineglobe.hermes-airpods"
data="$HOME/Library/Application Support/Hermes/plugin-files/data/airpods-approvals"
agent="$HOME/Library/LaunchAgents/$label.plist"
mkdir -p "$data" "$(dirname "$agent")"
plutil -create xml1 "$agent"
plutil -insert Label -string "$label" "$agent"
plutil -insert AssociatedBundleIdentifiers -string "$label" "$agent"
plutil -insert ProgramArguments -array "$agent"
plutil -insert ProgramArguments -string /usr/bin/open -append "$agent"
plutil -insert ProgramArguments -string -g -append "$agent"
plutil -insert ProgramArguments -string "$app" -append "$agent"
plutil -insert WatchPaths -array "$agent"
plutil -insert WatchPaths -string "$data/start" -append "$agent"
plutil -insert ThrottleInterval -integer 2 "$agent"

domain="gui/$(id -u)"
launchctl bootout "$domain/$label" 2>/dev/null || true
# The old job can take a moment to leave after bootout.
for attempt in 1 2 3 4 5; do
  launchctl bootstrap "$domain" "$agent" 2>/dev/null && break
  [[ $attempt == 5 ]] && { echo "Couldn't add the launch job at $agent" >&2; exit 1; }
  sleep 1
done

echo "Installed $app"
