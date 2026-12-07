# Pipeline Audit PoC — Daily Runbook

Startup procedure, demo flow, and known gaps for the local Midnight network
environment (Fedora, Podman, midnight-local-dev).

---

## Startup Checklist (run in this order)

The funding tool owns the chain via testcontainers, so it must come first.

| Step | Command | Wait For |
|------|---------|----------|
| 1. Env vars | `source ~/.bashrc` | Loads `DOCKER_HOST`, `TESTCONTAINERS_RYUK_DISABLED` |
| 2. Funding tool | `cd ~/projects/midnight-test/midnight-local-dev && npm start` | Menu appears (~3–5 min after blocks start producing) |
| 3. Verify DUST | Press `3` in the menu | `DUST balance: 1250000...` (> 0) |
| 4. Leave tool parked | — | **Do NOT exit (option 4 tears down the chain)** |
| 5. API server | `cd ~/projects/midnight-test/pipeline-audit-contract && node api-server/server.js` | `✅ Midnight client ready!` and `✅ Wallet fully synced` (~30–60s) |
| 6. Deploy | `curl -X POST http://localhost:3000/api/deploy` | Contract address in JSON response |

### Troubleshooting

- **Wallet races / `could not balance dust` on deploy** — the wallet hadn't
  finished syncing. The client now gates on `waitForSyncedState()`, but if it
  recurs, wait 30–60s after `Wallet started` before deploying.
- **Containers died overnight** — restart from step 2. Expected after reboot.
- **First funding-tool start after reboot is slow** — image pulls and block
  production take a few minutes.

---

## Demo Flow (Post-Deploy)

```bash
# 1. Whitelist a contractor
curl -X POST http://localhost:3000/api/contractors \
  -H "Content-Type: application/json" \
  -d '{"name": "Acme Pipelines"}'

# 2. Submit a maintenance task (as that contractor)
curl -X POST http://localhost:3000/api/tasks \
  -H "Content-Type: application/json" \
  -d '{
    "taskId": "task-001",
    "segmentId": "seg-A7",
    "contractorName": "Acme Pipelines",
    "timestamp": 1729297200,
    "status": "COMPLETED",
    "reportHash": "abc123def456",
    "detailedMeasurements": "Pressure 45psi, no corrosion",
    "signerSignature": [18, 52]
  }'

# 3. Read the public record back
curl http://localhost:3000/api/tasks/task-001
```

### Negative tests (prove the security story)

- Submit a task with an **unwhitelisted** contractor name → `submitTask`
  returns `false`
- Re-submit the **same taskId** → returns `false` (immutability enforced
  on-chain)

---

## Known Gaps

### Auditor role bootstrap deadlock

`discloseTaskDetails` asserts the caller has an AUDITOR role in
`roleRegistry`, but `roleRegistry` starts empty at deploy and no working path
populates it (`onboardUser` requires an ADMIN that doesn't exist). Options:

1. **Patch:** add an `addAuditor` circuit mirroring `addContractor`
   (symmetric `approvedAuditors` whitelist), or
2. **Demo workaround:** demonstrate the public read path
   (`getTaskStatus`) as the auditor-visible commitment.

### Chain persistence

Each funding-tool restart = new chain = **new contract address required**.
Redeploy fresh each session (~30s). Yesterday's address is dead on a new
chain.

### Not yet implemented

- Cost model (DUST/fees per task at scale)
- Multi-role key management (single genesis wallet signs everything)
- Selective-disclosure policy layer beyond the circuit-level assert