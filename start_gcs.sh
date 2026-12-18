#!/usr/bin/env bash
set -e

polar_root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
# Keep machine-specific paths outside version control. ROS scripts are sourced
# without nounset because some distributions expect unset shell variables.
if [[ -f "$polar_root/gcs.local" ]]; then
  set -a
  source "$polar_root/gcs.local"
  set +a
fi
for polar_setup in "${POLAR_ROS_SETUP:-}" "${POLAR_FAROL_SETUP:-}"; do
  if [[ -n "$polar_setup" ]]; then
    if [[ ! -r "$polar_setup" ]]; then
      echo "Cannot read ROS setup: $polar_setup" >&2
      exit 1
    fi
    source "$polar_setup"
  fi
done

exec python3 "$polar_root/scripts/runGcs.py" "$@"
