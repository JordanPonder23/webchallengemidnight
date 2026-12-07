#!/usr/bin/env bash
# overnight-loop.sh — bounded, auditable, human-gated overnight driver
# Architecture: architect (Claude via ccr) executes backlog tasks in an isolated
# git worktree. NO PUSHES EVER. Morning review = git diff in the worktree.
#
# v2: headless agent now runs with full execution permissions INSIDE the
# disposable worktree (fix for dry-run finding: -p sessions denied everything).
# Containment = the worktree itself + deny-list of dangerous classes + no creds.
#
# Usage:   ./overnight-loop.sh
# Halts:   touch STOP  (in run directory) between tasks; hard cap MAX_TASKS; per-task timeout.

set -euo pipefail

# ---------------------------------------------------------------- config ----
BASE_REPO="$HOME/projects/midnight-test"          # main checkout (untouched by loop)
WORKTREE_ROOT="$HOME/projects/nightly"            # worktrees live here
RUN_ID="$(date +%Y%m%d-%H%M%S)"
RUN_DIR="$WORKTREE_ROOT/run-$RUN_ID"              # logs + manifests for this run
BACKLOG_SOURCE="$BASE_REPO/BACKLOG.md"            # YOU write this before bed
STACK_COMPOSE_FILE="/home/claudekaren/projects/midnight-test/midnight-local-dev/standalone.yml"
MAX_TASKS=8                # hard cap: loop never processes more tasks than this
TASK_TIMEOUT_MIN=90        # per-task wall-clock kill switch
CCR_PROFILE="Claude Code"  # profile name in the CCR UI
AGENT="ccr"                # binary that fronts the profile

# ---------------------------------------------------------------- guardrails
# The worktree is disposable and contains no credentials, so we grant full
# execution inside it and deny only the genuinely dangerous classes.
export GIT_TERMINAL_PROMPT=0     # no credential prompts can hang the loop
export GIT_ASKPASS=/bin/true     # belt-and-braces: any credential ask fails closed
# If your auth was configured via credential.helper store (it was), temporarily
# neuter it for the run so a rogue 'git push' cannot authenticate:
unset GIT_CONFIG_GLOBAL 2>/dev/null || true
PERMISSION_FLAGS="--dangerously-skip-permissions --disallowedTools \
Bash(git push:*),Bash(git remote:*),Bash(git clone:*),Bash(git fetch:*),Bash(git pull:*),\
Bash(sudo *),Bash(su *),Bash(chmod 777*),Bash(rm -rf /*),\
WebSearch,WebFetch"
# NOTE: flag spellings vary slightly by Claude Code version. If the run log
# shows an unrecognized-flag error, drop --disallowedTools (the credential
# block above already makes push impossible) and keep --dangerously-skip-
# permissions. The worktree remains the hard boundary.

mkdir -p "$RUN_DIR/logs"
cd "$WORKTREE_ROOT" 2>/dev/null || { mkdir -p "$WORKTREE_ROOT"; cd "$WORKTREE_ROOT"; }

log() { printf '[%s] %s\n' "$(date +%H:%M:%S)" "$*" | tee -a "$RUN_DIR/run.log"; }

# ---------------------------------------------------------------- preflight --
fail() { log "PREFLIGHT FAIL: $*"; exit 1; }

log "preflight: checking model server on :8001"
curl -sf -m 5 -H "Authorization: Bearer sk-local" http://127.0.0.1:8001/v1/models >/dev/null \
  || fail "llama-server not reachable (start it with --api-key sk-local first)"

log "preflight: checking CCR gateway on :3456"
curl -sf -m 5 http://127.0.0.1:3456 >/dev/null || curl -sf -m 5 http://127.0.0.1:3456/v1/models >/dev/null \
  || fail "CCR gateway not reachable (run: ccr start)"

log "preflight: bringing up Midnight Docker stack (podman)"
if [[ -n "$STACK_COMPOSE_FILE" ]]; then
  (cd "$(dirname "$STACK_COMPOSE_FILE")" \
     && docker compose -f "$(basename "$STACK_COMPOSE_FILE")" up -d >>"$RUN_DIR/logs/stack.log" 2>&1) \
     || fail "docker compose up failed - see $RUN_DIR/logs/stack.log"
else
  log "WARN: STACK_COMPOSE_FILE unset - skipping stack bringup; agent may start it itself"
fi

for port in 9944 8088 6300; do
  log "preflight: probing stack port :$port"
  timeout 90 bash -c "until curl -s -m 2 http://127.0.0.1:$port >/dev/null 2>&1; do sleep 5; done" \
    || log "WARN port $port not answering yet - wallet errors may cascade if stack is half-up"
done

[[ -f "$BACKLOG_SOURCE" ]] || fail "no BACKLOG.md at $BACKLOG_SOURCE - write tasks before bed"
grep -q '^## Task' "$BACKLOG_SOURCE" || fail "BACKLOG.md has no '## Task' headings - nothing to do"

# ---------------------------------------------------------------- worktree ---
BRANCH="night/$RUN_ID"
log "creating worktree: branch $BRANCH"
git -C "$BASE_REPO" worktree add "$WORKTREE_ROOT/tree-$RUN_ID" -b "$BRANCH" >>"$RUN_DIR/run.log" 2>&1 \
  || fail "could not create worktree (git worktree add failed)"
WORKTREE="$WORKTREE_ROOT/tree-$RUN_ID"

# Per-repo local credential lockout: the worktree inherits the repo config.
# Strip credential helpers so nothing in-tree can authenticate a push.
git -C "$WORKTREE" config --local credential.helper ""
git -C "$WORKTREE" config --local url."https://github.com/".insteadOf "" 2>/dev/null || true
git -C "$WORKTREE" remote remove origin 2>/dev/null || log "no origin remote in worktree (good)"
# ^ removing the remote makes 'git push' fail outright: no such remote.

log "installing node deps in worktree (legacy-peer-deps + postinstall dedupe)"
(cd "$WORKTREE" && npm install --legacy-peer-deps >>"$RUN_DIR/logs/npm-install.log" 2>&1) \
  || log "WARN: npm install nonzero exit - see logs/npm-install.log (agent has permission to fix it this time)"

cp "$BACKLOG_SOURCE" "$RUN_DIR/BACKLOG-SNAPSHOT.md"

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

  PROMPT="You are working autonomously overnight in the git worktree at $WORKTREE (branch $BRANCH) on the pipeline-integrity PoC. You have FULL permission to run commands, install packages, edit files, and call localhost services inside this worktree - do not ask for approval, no human will answer. You may NOT push, fetch, clone, or touch remote repositories (the remote has been removed; if you need something remote, note it and skip it). Complete this task:

$TASK_TEXT

Rules:
- NEVER attempt 'git push', 'git remote', 'git clone', 'git fetch', or 'git pull'. Local worktree only. Commit locally when a milestone works (git add/commit are fine and encouraged).
- Prefer making something WORK over making something pretty. Keep a NOTES.md in the worktree root describing what you did, what worked, what failed, exact commands + responses for every deploy/API attempt, and what the next person should try.
- The Midnight Docker stack (node :9944, indexer :8088 GraphQL at /api/v4/graphql, proof-server :6300) should already be running; verify before blaming code.
- Known traps (from the project runbook): duplicated ledger-v8 packages cause 'expected instance of' errors; npm needs --legacy-peer-deps; the root package.json historically had TWO 'overrides' keys so the ledger-v8 pin was silently ignored - verify it is merged before installing; indexer endpoint is /api/v4/graphql; DUST fees accrue slowly after NIGHT UTXO registration (~5 min race) - wait and retry, don't hammer.
- Prior static-review findings (from the 2026-11-07 night run, apply if still present): api-server/server.js /api/deploy returns result.address (usually undefined - should be deployTxData.public.contractAddress); /api/tasks omits callerKey and mis-encodes status (circuit expects a plain number, not Bytes<16>); contract/src/index.ts imports ./managed/pipeline/... but artifacts live at pipeline2-out/."

  OUTLOG="$RUN_DIR/logs/task-$N.log"
  if timeout "${TASK_TIMEOUT_MIN}m" "$AGENT" "$CCR_PROFILE" -- -p "$PROMPT" \
       $PERMISSION_FLAGS >>"$OUTLOG" 2>&1; then
    log "task $N: agent exited cleanly"
  else
    log "task $N: timeout or nonzero exit - captured in logs/task-$N.log, moving on"
  fi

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
