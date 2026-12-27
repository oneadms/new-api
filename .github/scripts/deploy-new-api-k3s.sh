#!/usr/bin/env bash
set -euo pipefail

# Installed root-owned on the deployment host; the SSH key cannot run other commands.
IFS= read -r request
if [[ ! "$request" =~ ^deploy\ (main-[0-9a-f]{7,40})\ (sha256:[0-9a-f]{64})\ (sha256:[0-9a-f]{64})$ ]]; then
  echo 'Invalid deployment request' >&2
  exit 2
fi
version="${BASH_REMATCH[1]}"
digest="${BASH_REMATCH[2]}"
platform_digest="${BASH_REMATCH[3]}"
repo=ghcr.io/oneadms/new-api
image="$repo@$digest"
kube=(/usr/local/bin/kubectl --kubeconfig=/etc/rancher/k3s/k3s.yaml -n production)

exec 9>/run/lock/new-api-cd.lock
flock -n 9
"${kube[@]}" rollout status deploy/new-api --timeout=60s
pod=$("${kube[@]}" get pods -l app=new-api -o json)
previous_image=$(python3 -c '
import json, sys
pods = json.load(sys.stdin)["items"]
running = [s["imageID"] for p in pods if not p["metadata"].get("deletionTimestamp")
           for s in p["status"].get("containerStatuses", []) if s["name"] == "new-api" and s["ready"]]
if len(running) != 1:
    sys.exit("Expected exactly one ready new-api container")
print(running[0])
' <<< "$pod")
if [[ "$previous_image" != "$repo"@sha256:* || ! "${previous_image##*@}" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo 'Could not identify a pinned rollback image' >&2
  exit 1
fi
service_ip=$("${kube[@]}" get svc new-api -o jsonpath='{.spec.clusterIP}')
if [[ "$service_ip" == *:* ]]; then service_ip="[$service_ip]"; fi
status_url="http://$service_ip:3000/api/status"

check_version() {
  curl --noproxy '*' -fsS --max-time 5 --retry 5 --retry-delay 1 "$status_url" |
    python3 -c 'import json, sys; print(json.load(sys.stdin)["data"]["version"])'
}

previous_version=$(check_version)
if [[ "$previous_image" == "$image" || "$previous_image" == "$repo@$platform_digest" ]] && [[ "$previous_version" == "$version" ]]; then
  echo "$version is already deployed and healthy"
  exit 0
fi

echo "Deploying $image; rollback image: $previous_image"
timeout 180 /usr/local/bin/k3s ctr images pull --hosts-dir /var/lib/rancher/k3s/agent/etc/containerd/certs.d "$image" > /dev/null

verify_deployment() {
  "${kube[@]}" rollout status deploy/new-api --timeout=150s || return 1
  local running_version running_image
  running_image=$("${kube[@]}" get pods -l app=new-api -o jsonpath='{.items[0].status.containerStatuses[?(@.name=="new-api")].imageID}') || return 1
  running_version=$(check_version) || return 1
  echo "Running image: $running_image; /api/status version: $running_version"
  [[ "$running_version" == "$version" && ( "$running_image" == "$image" || "$running_image" == "$repo@$platform_digest" ) ]]
}

"${kube[@]}" set image deploy/new-api "new-api=$image"
if ! verify_deployment; then
  echo 'Deployment verification failed; restoring previous image' >&2
  "${kube[@]}" set image deploy/new-api "new-api=$previous_image"
  "${kube[@]}" rollout status deploy/new-api --timeout=150s
  [[ "$(check_version)" == "$previous_version" ]]
  echo "Restored $previous_version" >&2
  exit 1
fi
