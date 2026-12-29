#!/usr/bin/env bash
# overnight-loop.sh — bounded, auditable, human-gated overnight driver
# v4 fixes (this fork, openAgenticWebChallenge/midnight-test):
#   (a) BASE_REPO and STACK_COMPOSE_FILE were still pointing at the original
#       POC's path ($HOME/projects/midnight-test) — v3 was written before the
#       repo moved under openAgenticWebChallenge/. Fixed to the real path.
#   (b) WORKTREE_ROOT moved to a fork-scoped directory so this loop's worktrees/
#       branches/logs never collide with the original POC's nightly runs.
#   (c) Added a PROJECTCONTEXT.md preflight check — BACKLOG.md's operating
#       notes have claimed this requirement since the fork started, but v3
#       never actually enforced it. Enforced now.
#   (d) Prompt wording updated from "pipeline-integrity PoC" to name this fork
#       and point the agent at PROJECTCONTEXT.md/NOTES.md for orientation.
# Carried over from v3 unchanged: permission flags as a quoted bash ARRAY,
# npm install targeting pipeline-audit-contract/ (monorepo root has no
# package.json).
#
# Usage:   ./loop-test-v4.sh
# Halts:   touch STOP  (in run dir or $WORKTREE_ROOT) between tasks;
#          hard cap MAX_TASKS; per-task timeout.

set -euo pipefail

# ---------------------------------------------------------------- config ----
BASE_REPO="$HOME/projects/openAgenticWebChallenge/midnight-test"   # main checkout (untouched by loop)
WORKTREE_ROOT="$HOME/projects/openAgenticWebChallenge/nightly-midnight-test"  # worktrees live here, scoped to this fork
RUN_ID="$(date +%Y%m%d-%H%M%S)"
RUN_DIR="$WORKTREE_ROOT/run-$RUN_ID"              # logs + manifests for this run
BACKLOG_SOURCE="$BASE_REPO/BACKLOG.md"            # YOU write this before bed
PROJECT_CONTEXT="$BASE_REPO/PROJECTCONTEXT.md"    # required orientation doc for the agent
STACK_COMPOSE_FILE="$BASE_REPO/midnight-local-dev/standalone.yml"
MAX_TASKS=8                # hard cap: loop never processes more tasks than this
TASK_TIMEOUT_MIN=90        # per-task wall-clock kill switch
CCR_PROFILE="Claude Code"  # profile name in the CCR UI
AGENT="ccr"                # binary that fronts the profile

# Added 2026-12-28 (human request: "never give up between network failures"):
# this loop runs unattended overnight, so a transient blip (gateway not warmed
# up yet, a flaky model API call, a slow registry pull) should not be treated
# the same as a durable failure. Bounded retry-with-backoff, not infinite -- an
# unattended loop that truly never gives up can spin forever burning the whole
# night on one stuck step; these caps keep that bounded while still absorbing
# ordinary flakiness.
PREFLIGHT_MAX_ATTEMPTS=5   # retry attempts for each preflight network check
PREFLIGHT_RETRY_DELAY=10   # seconds; actual delay = this * attempt number (10,20,30,40)
TASK_MAX_ATTEMPTS=3        # 1 initial try + retries if the agent invocation itself errors/times out
TASK_RETRY_DELAY=60        # seconds; actual delay = this * attempt number (60,120)

# ---------------------------------------------------------------- guardrails
# Containment layers: disposable worktree + remote REMOVED + no credentials +
# env forcing credential prompts to fail closed + deny-array of danger classes.
export GIT_TERMINAL_PROMPT=0
export GIT_ASKPASS=/bin/true

# Array (NOT a plain string) so each spaced rule stays one single argument.
DENY_RULES=(
  "Bash(git push:*)"
  "Bash(git remote:*)"
  "Bash(git clone:*)"
  "Bash(git fetch:*)"
  "Bash(git pull:*)"
  "Bash(sudo *)"
  "Bash(su *)"
  "Bash(rm -rf /*)"
  "WebSearch"
  "WebFetch"
)

mkdir -p "$RUN_DIR/logs"
cd "$WORKTREE_ROOT" 2>/dev/null || { mkdir -p "$WORKTREE_ROOT"; cd "$WORKTREE_ROOT"; }

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*" | tee -a "$RUN_DIR/run.log"; }

# Generic retry-with-backoff: runs "$@" up to max_attempts times, sleeping an
# increasing delay between failures. Returns the last exit status once
# attempts are exhausted. label is just for logging.
retry() {
  local max_attempts="$1" base_delay="$2" label="$3"; shift 3
  local attempt=1 status=0
  until "$@"; do
    status=$?
    if (( attempt >= max_attempts )); then
      log "retry: $label failed after $attempt attempt(s), exit $status - giving up"
      return "$status"
    fi
    local delay=$(( base_delay * attempt ))
    log "retry: $label failed (exit $status), attempt $attempt/$max_attempts - retrying in ${delay}s"
    sleep "$delay"
    attempt=$((attempt+1))
  done
  (( attempt > 1 )) && log "retry: $label succeeded on attempt $attempt/$max_attempts"
  return 0
}

# ---------------------------------------------------------------- preflight --
fail() { log "PREFLIGHT FAIL: $*"; exit 1; }

check_model_server() { curl -sf -m 5 -H "Authorization: Bearer sk-local" http://127.0.0.1:8001/v1/models >/dev/null; }
check_ccr_gateway() { curl -sf -m 5 http://127.0.0.1:3456 >/dev/null 2>&1 || curl -sf -m 5 http://127.0.0.1:3456/v1/models >/dev/null 2>&1; }
bring_up_stack() {
  (cd "$(dirname "$STACK_COMPOSE_FILE")" \
     && docker compose -f "$(basename "$STACK_COMPOSE_FILE")" up -d >>"$RUN_DIR/logs/stack.log" 2>&1)
}

log "preflight: checking model server on :8001"
retry "$PREFLIGHT_MAX_ATTEMPTS" "$PREFLIGHT_RETRY_DELAY" "model server :8001" check_model_server \
  || fail "llama-server not reachable after $PREFLIGHT_MAX_ATTEMPTS attempts (start it with --api-key sk-local first)"

log "preflight: checking CCR gateway on :3456"
retry "$PREFLIGHT_MAX_ATTEMPTS" "$PREFLIGHT_RETRY_DELAY" "CCR gateway :3456" check_ccr_gateway \
  || fail "CCR gateway not reachable after $PREFLIGHT_MAX_ATTEMPTS attempts (run: ccr start)"

log "preflight: bringing up Midnight Docker stack (podman)"
if [[ -n "$STACK_COMPOSE_FILE" ]]; then
  retry "$PREFLIGHT_MAX_ATTEMPTS" "$PREFLIGHT_RETRY_DELAY" "docker compose up" bring_up_stack \
     || fail "docker compose up failed after $PREFLIGHT_MAX_ATTEMPTS attempts - see $RUN_DIR/logs/stack.log"
else
  log "WARN: STACK_COMPOSE_FILE unset - skipping stack bringup; agent may start it itself"
fi

for port in 9944 8088 6300; do
  log "preflight: probing stack port :$port"
  timeout 90 bash -c "until curl -s -m 2 http://127.0.0.1:$port >/dev/null 2>&1; do sleep 5; done" \
    || log "WARN port $port not answering yet - wallet errors may cascade if stack is half-up"
done

# MCP servers (playwright, fetch, octocode-mcp, midnight) are left ENABLED
# for the agent -- not on DENY_RULES, deliberately (2026-12-15 decision,
# extended 2026-12-17 to add octocode-mcp + midnight to THIS repo's own
# .mcp.json -- they previously only lived in a .mcp.json two directories up
# at ~/projects/, which the agent's cwd inside a worktree never sees: Claude
# Code resolves .mcp.json from the exact launch cwd only, it does not walk
# up parent directories the way CLAUDE.md does. .claude/settings.json here
# is tracked (unlike settings.local.json, which is gitignored and so never
# reaches a fresh `git worktree add` checkout) and sets
# enableAllProjectMcpServers so approval isn't a gate either; the agent is
# invoked via `claude -p` here which per Claude Code's docs connects
# .mcp.json servers unconditionally regardless of folder trust/approval
# anyway, but the tracked settings.json is kept as defense-in-depth.
#
# playwright/fetch/octocode-mcp are npx/uvx-launched stdio servers, which
# means their FIRST invocation ever has to download the package before it
# can speak the MCP handshake -- exactly what caused octocode-mcp to report
# a 30s CONNECT_TIMEOUT earlier today, resolved only by a manual /mcp retry
# once the package was cached. An unattended run has no one to retry for
# it, so pre-warm each such package here (best-effort -- a warmup failure
# is logged, never fails preflight; the real session may still connect
# fine, or may not, but at least the attempt is made and visible in the log
# instead of silently skipped). midnight is an HTTP server with its own
# OAuth session (no npx/uvx cold-start), so it gets a plain reachability
# probe instead of a package warmup.
MCP_WARM_LOG="$RUN_DIR/logs/mcp-warmup.log"
: > "$MCP_WARM_LOG"
log "preflight: pre-warming MCP server packages (cold npx/uvx install is a known connect-timeout cause)"
while IFS= read -r mcp_cmd; do
  log "preflight: mcp warmup -> $mcp_cmd"
  if timeout 60 bash -c "$mcp_cmd" </dev/null >>"$MCP_WARM_LOG" 2>&1; then
    log "preflight: mcp warmup ok -> $mcp_cmd"
  else
    log "WARN: mcp warmup failed/timed out (package may still be cached enough to connect) -> $mcp_cmd"
  fi
done <<'MCP_WARMUP_CMDS'
npx -y @playwright/mcp@latest --version
uvx mcp-server-fetch --help
npx -y octocode-mcp --version
MCP_WARMUP_CMDS

log "preflight: probing midnight MCP server reachability (HTTP, OAuth session already established)"
if curl -sf -m 10 -o /dev/null -w '%{http_code}' "https://midnight.mcp.kapa.ai" >>"$MCP_WARM_LOG" 2>&1; then
  log "preflight: midnight MCP endpoint reachable"
else
  log "WARN: midnight MCP endpoint not reachable from this host (agent may still connect once session resumes, or OAuth may need re-auth -- see $MCP_WARM_LOG)"
fi

[[ -f "$BACKLOG_SOURCE" ]] || fail "no BACKLOG.md at $BACKLOG_SOURCE - write tasks before bed"
grep -q '^## Task' "$BACKLOG_SOURCE" || fail "BACKLOG.md has no '## Task' headings - nothing to do"
[[ -f "$PROJECT_CONTEXT" ]] || fail "no PROJECTCONTEXT.md at $PROJECT_CONTEXT - write it before running the loop"

# ---------------------------------------------------------------- worktree ---
BRANCH="night/$RUN_ID"
log "creating worktree: branch $BRANCH"
git -C "$BASE_REPO" worktree add "$WORKTREE_ROOT/tree-$RUN_ID" -b "$BRANCH" >>"$RUN_DIR/run.log" 2>&1 \
  || fail "could not create worktree (git worktree add failed)"
WORKTREE="$WORKTREE_ROOT/tree-$RUN_ID"

# Credential starvation inside the worktree: remove the remote outright so
# 'git push' fails with "no such remote" before auth is ever consulted.
git -C "$WORKTREE" config --local credential.helper ""
git -C "$WORKTREE" remote remove origin 2>/dev/null || log "no origin remote in worktree (good)"

# npm lives in the monorepo subdir, not the repo root (ENOENT lesson from v2)
NPM_DIR="$WORKTREE/pipeline-audit-contract"
[[ -d "$NPM_DIR" ]] || NPM_DIR="$WORKTREE"
log "installing node deps in $NPM_DIR (legacy-peer-deps + postinstall dedupe)"
(cd "$NPM_DIR" && npm install --legacy-peer-deps >>"$RUN_DIR/logs/npm-install.log" 2>&1) \
  || log "WARN: npm install nonzero exit - see logs/npm-install.log (agent has permission to fix it this time)"

cp "$BACKLOG_SOURCE" "$RUN_DIR/BACKLOG-SNAPSHOT.md"
cp "$PROJECT_CONTEXT" "$RUN_DIR/PROJECTCONTEXT-SNAPSHOT.md"

# ---------------------------------------------------------------- loop -------
TASKS=$(grep -n '^## Task' "$BACKLOG_SOURCE" | cut -d: -f1)
TOTAL=$(grep -c '^## Task' "$BACKLOG_SOURCE" || true)
N=0

for ln in $TASKS; do
  N=$((N+1))
  (( N > MAX_TASKS )) && { log "hard cap reached ($MAX_TASKS) - stopping"; break; }
  [[ -f "$RUN_DIR/STOP" || -f "$WORKTREE_ROOT/STOP" ]] && { log "STOP file found - halting cleanly"; break; }

  # task body = from its '## Task' heading to the next one (or EOF)
  END=$(( ln + 1 )); NEXT=$(awk -v s="$ln" 'NR>s && /^## Task/ {print NR; exit}' "$BACKLOG_SOURCE")
  [[ -n "${NEXT:-}" ]] && END=$NEXT
  TASK_TEXT=$(sed -n "$ln,$((END-1))p" "$BACKLOG_SOURCE")

  TITLE=$(echo "$TASK_TEXT" | head -1 | sed 's/^## *//')
  log "task $N/$TOTAL: $TITLE"

  # Mechanical skip enforcement: a tagged task is skipped by the SCRIPT,
  # never handed to the agent at all. Do not rely on prose in the task body
  # ("blocked", "don't start without go-ahead") -- the agent runs with
  # --dangerously-skip-permissions and no human in the loop to catch it if
  # it decides otherwise. Untag the heading in BACKLOG.md to unlock a task.
  #
  # FIXED 2026-12-14: this used to grep only $TITLE (the heading line) for
  # the EXACT literal "[BLOCKED]"/"[REQUIRES-GO-AHEAD]" with nothing else in
  # the brackets. The real convention in this file has always been a
  # free-text tag on the line AFTER the heading, e.g.
  # "[BLOCKED until X is merged and the human untags.]" -- that never
  # matched, on either count. Every "blocked" task got handed to the agent
  # anyway; the only thing that ever stopped one from being built was the
  # agent choosing to decline after reading BACKLOG.md itself. Now scans the
  # full task body and matches a line that STARTS with "[BLOCKED" or
  # "[REQUIRES-GO-AHEAD" (anchored, so "[UNBLOCKED ...]" does not match).
  if echo "$TASK_TEXT" | grep -qE '^\[BLOCKED|^\[REQUIRES-GO-AHEAD'; then
    log "task $N: tagged BLOCKED/REQUIRES-GO-AHEAD in body - skipping without invoking agent"
    {
      echo "## Task $N: $TITLE ($(date))"
      echo "SKIPPED by orchestrator (tagged heading) - agent never invoked."
      echo "==="
    } >> "$RUN_DIR/manifest.md"
    continue
  fi

  PROMPT="You are working autonomously overnight in the git worktree at $WORKTREE (branch $BRANCH) on the Open Agentic Web Challenge fork of the pipeline-integrity-audit platform. Read PROJECTCONTEXT.md and NOTES.md at the worktree root FIRST for the thesis, deadline, and standing rules before touching anything. You have FULL permission to run commands, install packages, edit files, and call localhost services inside this worktree - do not ask for approval, no human will answer. You may NOT push, fetch, clone, or touch remote repositories (the remote has been removed; if you need something remote, note it and skip it). Complete this task:

$TASK_TEXT

Rules:
- NEVER attempt 'git push', 'git remote', 'git clone', 'git fetch', or 'git pull'. Local worktree only. Commit locally when a milestone works (git add/commit are fine and encouraged).
- Prefer making something WORK over making something pretty. Keep a NOTES.md in the worktree root describing what you did, what worked, what failed, exact commands + responses for every deploy/API attempt, and what the next person should try.
- The Midnight Docker stack (node :9944, indexer :8088 GraphQL at /api/v4/graphql, proof-server :6300) should already be running; verify before blaming code.
- Known traps (from the project runbook): duplicated ledger-v8 packages cause 'expected instance of' errors; npm needs --legacy-peer-deps and the monorepo root is pipeline-audit-contract/; indexer endpoint is /api/v4/graphql; DUST fees accrue slowly after NIGHT UTXO registration (~5 min race) - wait and retry, don't hammer; the local indexer sometimes crash-loops under load - that's documented infra, restart it, don't 'fix' code for it."

  OUTLOG="$RUN_DIR/logs/task-$N.log"

  # Build the agent command as an ARRAY: every flag arrives intact, no word-splitting.
  AGENT_CMD=(timeout "${TASK_TIMEOUT_MIN}m" "$AGENT" "$CCR_PROFILE" -- -p "$PROMPT"
             --dangerously-skip-permissions
             --disallowedTools "${DENY_RULES[*]}")
  # NOTE: ${DENY_RULES[*]} joins array elements with a single space into ONE
  # argument - exactly the format claude's --disallowedTools expects (rules are
  # space-separated within one flag value). If your claude version instead
  # wants them as separate args, replace with "${DENY_RULES[@]}".

  log "invoking agent (flags joined as one --disallowedTools value)"
  # Retries the SAME task (same worktree/branch) on failure or timeout -- a
  # nonzero exit here is as likely to be a network blip (model API hiccup,
  # CCR gateway dropout) as a real task problem, and the worktree already
  # keeps any partial commits from the failed attempt, so a retry resumes
  # rather than starting over. Still bounded (TASK_MAX_ATTEMPTS), not
  # infinite -- see the config block's comment for why.
  task_attempt=1
  while true; do
    if "${AGENT_CMD[@]}" >>"$OUTLOG" 2>&1; then
      log "task $N: agent exited cleanly (attempt $task_attempt/$TASK_MAX_ATTEMPTS)"
      break
    fi
    task_status=$?
    if (( task_attempt >= TASK_MAX_ATTEMPTS )); then
      log "task $N: timeout or nonzero exit on final attempt $task_attempt/$TASK_MAX_ATTEMPTS (exit $task_status) - captured in logs/task-$N.log, moving on"
      break
    fi
    task_delay=$(( TASK_RETRY_DELAY * task_attempt ))
    log "task $N: timeout or nonzero exit on attempt $task_attempt/$TASK_MAX_ATTEMPTS (exit $task_status) - retrying same task/worktree in ${task_delay}s"
    sleep "$task_delay"
    task_attempt=$((task_attempt+1))
  done

  # manifest: what changed
  {
    echo "## Task $N: $TITLE ($(date))"
    git -C "$WORKTREE" log main..HEAD --oneline || true
    echo "--- files changed:"
    git -C "$WORKTREE" status --short
    echo "==="
  } >> "$RUN_DIR/manifest.md"
done

# ---------------------------------------------------------------- wrap-up ----
log "run complete. changed files summary:"
cat "$RUN_DIR/manifest.md"
log "morning ritual: cd $WORKTREE && git status && git diff main --stat"
log "merge if good:  git -C $BASE_REPO merge $BRANCH"
log "discard if bad: git -C $BASE_REPO worktree remove $WORKTREE && git -C $BASE_REPO branch -D $BRANCH"
log "all logs in:    $RUN_DIR"
