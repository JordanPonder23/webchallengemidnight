# Pipeline Integrity Audit — an open agentic website

A hackathon fork, built for the **Open Agentic Web Challenge**, of a working proof of concept:
a pipeline-maintenance audit platform where vendor work reports are committed to the
[Midnight Network](https://midnight.network/) as cryptographic commitments, authorized by
in-circuit Schnorr/Jubjub signatures, and selectively disclosable to auditors — never the raw
report content itself.

Reframed for the challenge's thesis: agents on the open web can't trust each other's claims.
This project makes agent identity cryptographically bound (a signature-bound keypair, not a
login) and agent claims privately verifiable (a ZK-backed on-chain commitment, not chat output)
— demonstrated on an industry where an unverifiable claim costs real money: pipeline integrity.

## Live demo

- **Vendor console** (submit and look up tasks): https://vendor.jordan-audit.online
- **Auditor GUI** (compare/audit real on-chain records): https://auditor.jordan-audit.online

Both are real, publicly reachable instances backed by a genuine Midnight devnet (node + indexer
+ proof server) running on the same box — every submission and audit is a real transaction with
a real zero-knowledge proof, not a mock.

## What's in this repo

- `pipeline-audit-contract/` — the actual product: the Compact smart contract, the `api-server`
  that talks to it, the two browser GUIs (`vendor-console`, `auditor-gui`), the agent-network
  descriptors/manifests the challenge's spec requires, and the test suites that verify all of it
  against a real running stack.
- `midnight-local-dev/` — the local Midnight stack (node, indexer, proof server) used for both
  development and this project's own public deployment.
- `community/` — three self-contained writeups distilling reusable Midnight/Compact patterns
  (browser-signing, identity adapters, agent-network descriptors) that anyone can lift into their
  own project without needing this repo's context.
- `PRIVACY-ARCHITECTURE.md`, `AGENTIC-WEB-SPEC.md`, `CHALLENGE-REQS.md` — the design and spec
  documents this project is built against.

## Run it yourself, locally

Prerequisites: Node.js 22+, Podman (or Docker) with Compose support.

Start the Midnight stack (node, indexer, proof server):

```bash
cd midnight-local-dev
podman compose -f standalone.yml up -d
# wait for all three to report healthy:
curl -s http://127.0.0.1:9944/health
curl -s http://127.0.0.1:6300/version
curl -s http://127.0.0.1:8088/ready
```

Install and run the application (three Node processes, each its own terminal):

```bash
cd pipeline-audit-contract
npm install --legacy-peer-deps

node api-server/server.js                  # :3000 — talks to the contract
(cd vendor-console && node server.js)       # :3200 — submit/lookup tasks
(cd auditor-gui && node server.js)          # :3100 — audit/compare records
```

Deploy a fresh contract and seed some demo data:

```bash
curl -s -X POST http://127.0.0.1:3000/api/deploy
node pipeline-audit-contract/scripts/seed-demo.mjs
```

Then open `http://localhost:3200` and `http://localhost:3100`.

## Known traps

- `expected instance of X` → a duplicate Midnight package in `node_modules`; the postinstall
  hook handles this, but `npm dedupe` if it recurs.
- Indexer 404s → wrong GraphQL path; the correct one is `/api/v4/graphql` (not `v3`, not bare).
- `could not balance dust` → NIGHT isn't registered for DUST yet, or the accrual wait hasn't
  elapsed.
- `Failed to read verifier key` → use `NodeZkConfigProvider` pointing at managed artifacts, not
  `FetchZkConfigProvider`.
- Enabling `ufw` on a box running Podman/Docker containers blocks their traffic unless you also
  set `DEFAULT_FORWARD_POLICY="ACCEPT"` in `/etc/default/ufw` and allow the container bridge
  interface (`ufw allow in on <bridge-name>`) — otherwise containers can start but can't reach
  the network at all, which looks like a DNS or connectivity bug rather than a firewall one.

## License

MIT — see [LICENSE](LICENSE).
