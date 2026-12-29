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

# The old pod may still be draining SSE requests after rollout status succeeds.
running_image() {
  "${kube[@]}" get pods -l app=new-api -o json | python3 -c '
import json, sys
pods = json.load(sys.stdin)["items"]
running = [s["imageID"] for p in pods if not p["metadata"].get("deletionTimestamp")
           if any(c["type"] == "Ready" and c["status"] == "True" for c in p["status"].get("conditions", []))
           for s in p["status"].get("containerStatuses", []) if s["name"] == "new-api" and s["ready"]]
if len(running) != 1:
    sys.exit("Expected exactly one ready new-api pod")
print(running[0])'
}

previous_image=$(running_image)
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

verify_deployment() {
  local expected_version=$1 expected_image=$2 alternate_image=$3 actual_version actual_image
  "${kube[@]}" rollout status deploy/new-api --timeout=420s || return 1
  actual_image=$(running_image) || return 1
  actual_version=$(check_version) || return 1
  echo "Running image: $actual_image; /api/status version: $actual_version"
  [[ "$actual_version" == "$expected_version" && ( "$actual_image" == "$expected_image" || "$actual_image" == "$alternate_image" ) ]]
}

previous_version=$(check_version)
previous_revision=$("${kube[@]}" get deploy new-api -o jsonpath='{.metadata.annotations.deployment\.kubernetes\.io/revision}')
previous_template_image=$("${kube[@]}" get deploy new-api -o jsonpath='{.spec.template.spec.containers[?(@.name=="new-api")].image}')
if [[ ! "$previous_revision" =~ ^[1-9][0-9]*$ || "$previous_template_image" != "$repo"@sha256:* ]]; then
  echo 'Rollback requires a revision with a pinned image' >&2
  exit 1
fi

echo "Deploying $image; rollback revision: $previous_revision ($previous_image)"
if [[ "$previous_image" != "$image" && "$previous_image" != "$repo@$platform_digest" ]]; then
  timeout 180 /usr/local/bin/k3s ctr images pull --hosts-dir /var/lib/rancher/k3s/agent/etc/containerd/certs.d "$image" > /dev/null
fi

# Apply the strategy and pod template atomically, even for a same-image policy update.
# Only the validated digest and version above are interpolated into the patch.
"${kube[@]}" patch deploy new-api --type=strategic --patch-file=/dev/stdin <<PATCH
spec:
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxUnavailable: 0
      maxSurge: 1
  minReadySeconds: 10
  template:
    spec:
      # Allow endpoint removal before SIGTERM, then HTTP/SSE drain and final cleanup.
      terminationGracePeriodSeconds: 330
      containers:
        - name: new-api
          image: $image
          imagePullPolicy: IfNotPresent
          env:
            - name: SHUTDOWN_TIMEOUT_SECONDS
              value: "300"
          lifecycle:
            preStop:
              exec:
                command: ["/usr/bin/sleep", "10"]
          startupProbe:
            httpGet: null
            exec:
              command:
                - /bin/sh
                - -c
                - >-
                  wget --no-proxy -qO- -T 3 -t 1 http://127.0.0.1:3000/api/status
                  | grep -F '"version":"$version"' >/dev/null
            periodSeconds: 5
            timeoutSeconds: 4
            failureThreshold: 60
          readinessProbe:
            httpGet:
              path: /api/status
              port: 3000
            periodSeconds: 5
            timeoutSeconds: 3
            successThreshold: 2
            failureThreshold: 3
PATCH

if ! verify_deployment "$version" "$image" "$repo@$platform_digest"; then
  # Restore the previous probes as well as the pinned image, keeping RollingUpdate.
  echo 'Deployment verification failed; restoring previous revision' >&2
  "${kube[@]}" rollout undo deploy/new-api --to-revision="$previous_revision"
  verify_deployment "$previous_version" "$previous_image" "$previous_template_image"
  echo "Restored $previous_version" >&2
  exit 1
fi
