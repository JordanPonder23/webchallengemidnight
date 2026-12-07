Overview — one paragraph: what this PoC is (Midnight-based pipeline maintenance audit trail) and what the two directories are.

Prerequisites — Node.js version, Docker + Docker Compose, OS notes (your Ubuntu→Fedora move).

Start the chain — the exact commands used: midnight-local-dev startup (or raw docker compose -f standalone.yml up), what containers to expect (node :9944, indexer :8088, proof-server :6300), DUST registration step, and the ~5 minute wait for DUST to accrue before deploying.

Configure & run —

cd pipeline-audit-contract
npm install --legacy-peer-deps
node api-server/server.js

Endpoints — POST /api/deploy, POST /api/contractors, POST /api/tasks, with example Postman bodies.

Deployed contract address — where it's saved (deployed-address.json, once implemented) and that the API should reuse it rather than redeploy.

Known traps — the four from our saga:

expected instance of X → duplicate Midnight package in node_modules (postinstall handles it; if it recurs: npm dedupe)
Indexer 404s → wrong GraphQL path; correct is /api/v4/graphql (not v3, not bare)
could not balance dust → NIGHT not registered for DUST, or the 5-min accrual wait hasn't elapsed
Failed to read verifier key → use NodeZkConfigProvider pointing at managed artifacts, not FetchZkConfigProvider
