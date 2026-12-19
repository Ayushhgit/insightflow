#!/usr/bin/env bash
# Runs ./gradlew of the current folder in CI. Usage: gradle-ci.sh <arguments for Gradle>
# Maven Central turns GitHub's machines away now and then ("429 Too Many Requests"). What was fetched before that stays,
# so the build is tried again after a pause. Every other failure ends it at once.
log=$(mktemp)
for pause in 30 90 0; do
  ./gradlew "$@" 2>&1 | tee "$log"
  status=${PIPESTATUS[0]}
  [ "$status" -eq 0 ] && exit 0
  grep -q "status code 429" "$log" || exit "$status"
  [ "$pause" -eq 0 ] && exit "$status"
  echo "Maven Central is busy. Trying again in $pause seconds."
  sleep "$pause"
done
