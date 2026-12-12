#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# 1. Python virtual environment & dependencies
if [ ! -x "$REPO_ROOT/.venv/bin/python" ] || [ ! -x "$REPO_ROOT/.venv/bin/pip" ]; then
  python3 -m venv "$REPO_ROOT/.venv"
fi
"$REPO_ROOT/.venv/bin/pip" install --no-input -r "$REPO_ROOT/requirements.txt"

# Strip non-interactive early-return guard from ~/.bashrc and persist .venv/bin on PATH
touch "$HOME/.bashrc"
sed -i '/case \$- in/,/esac/d' "$HOME/.bashrc" 2>/dev/null || true
VENV_EXPORT="export PATH=\"$REPO_ROOT/.venv/bin:\$PATH\""
grep -qxF "$VENV_EXPORT" "$HOME/.bashrc" || echo "$VENV_EXPORT" >> "$HOME/.bashrc"

# 2. Android SDK local.properties (fast startup; Gradle downloads dependencies on demand)
ANDROID_SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$ANDROID_SDK_DIR" ] && [ -d "/opt/android-sdk" ]; then
  ANDROID_SDK_DIR="/opt/android-sdk"
fi
if [ -n "$ANDROID_SDK_DIR" ] && [ -d "$ANDROID_SDK_DIR" ] && [ -d "$REPO_ROOT/android" ]; then
  printf 'sdk.dir=%s\n' "$ANDROID_SDK_DIR" > "$REPO_ROOT/android/local.properties"
fi
if [ -f "$REPO_ROOT/android/gradlew" ]; then
  chmod +x "$REPO_ROOT/android/gradlew"
fi

# 3. Configure Google's Maven Central mirror for Gradle when reachable
#    (avoids HTTP 429 rate-limits from repo.maven.apache.org in shared cloud environments)
MIRROR_PROBE_URL="https://maven-central.storage-download.googleapis.com/maven2/junit/junit/4.13.2/junit-4.13.2.pom"
if command -v curl >/dev/null 2>&1 && curl -fsSI --max-time 3 -o /dev/null "$MIRROR_PROBE_URL"; then
  mkdir -p "$HOME/.gradle/init.d"
  cat <<'EOF' > "$HOME/.gradle/init.d/maven-mirror.gradle"
def mirrorUrl = "https://maven-central.storage-download.googleapis.com/maven2"

def rewriteRepos = { RepositoryHandler repos ->
    repos.all { ArtifactRepository repo ->
        if (repo instanceof MavenArtifactRepository) {
            def url = repo.url?.toString() ?: ""
            if (url.startsWith("https://repo.maven.apache.org/maven2") ||
                url.startsWith("https://repo1.maven.org/maven2")) {
                repo.setUrl(mirrorUrl)
            }
        }
    }
}

gradle.beforeSettings { settings ->
    rewriteRepos(settings.pluginManagement.repositories)
    rewriteRepos(settings.dependencyResolutionManagement.repositories)
}

gradle.allprojects { project ->
    rewriteRepos(project.buildscript.repositories)
    rewriteRepos(project.repositories)
}
EOF
fi
