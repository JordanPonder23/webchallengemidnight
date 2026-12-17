// agent-network-descriptor/generate.mjs
//
// The generator BACKLOG.md's "Conforming agent-network descriptor" task asks for:
// reads capabilities.config.mjs (the declarative source-of-truth) and emits
// agent-capabilities.json -- but its real job, and the reason it exists at all, is the
// drift check it runs FIRST. Every capability in the config is cross-checked against:
//
//   1. api-server/server.js's actual registered Express routes (regex-extracted from
//      the live source file, not hand-copied) -- a renamed/removed/retyped route
//      fails the build immediately.
//   2. the owning site's site-actions.js -- a capability name with no matching
//      `name: '...'` registration fails the build.
//   3. the owning site's shipped agent-manifest.json actions.agentTools -- a
//      capability missing from (or extra in) the manifest fails the build.
//
// This does NOT replace agentify-website-skill/scripts/build_network.mjs (the
// vendored Neuro-SAN HOCON->network.json compiler+validator already used to build
// pipeline_vendor.network.json/pipeline_auditor.network.json -- see
// SPEC-GAP-ANALYSIS.md section 1.2: "use theirs, write only the domain content").
// This script operates one layer up: it does not touch HOCON or re-run that compiler,
// it only proves the already-built manifests/site-actions.js match this repo's own
// declared source of truth for "which agent has which real capability."
//
// Usage: node agent-network-descriptor/generate.mjs [--check]
//   (no args)  -- run the drift check, then write agent-capabilities.json.
//   --check    -- run the drift check only, exit non-zero if the written file would
//                 differ from what's on disk (same convention as build_network.mjs's
//                 own --check flag).

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, KNOWN_GAPS } from './capabilities.config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.join(__dirname, '..');
const OUT_PATH = path.join(__dirname, 'agent-capabilities.json');

function readFile(relPath) {
  return fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');
}

// ---- 1. Extract the real, live route table from a server file ----
// Two styles exist in this repo: api-server/server.js is Express
// (`app.get('/path', ...)`), while vendor-console/server.js and
// auditor-gui/server.js are raw node:http with a hand-rolled dispatcher
// (`url.pathname === '/path' && req.method === 'GET'`). A capability may be served
// by either layer (api-server directly, or a thin same-site proxy route in front of
// it) -- both are "the real API surface," so both get extracted.
function extractRoutesFromFile(relPath) {
  const src = readFile(relPath);
  const routes = new Set();

  const expressRe = /app\.(get|post|put|delete)\(\s*(['"`])((?:(?!\2).)*)\2/g;
  let m;
  while ((m = expressRe.exec(src)) !== null) {
    routes.add(`${m[1].toUpperCase()} ${m[3]}`);
  }

  const httpDispatchRe = /url\.pathname\s*===\s*(['"`])((?:(?!\1).)*)\1\s*&&\s*req\.method\s*===\s*(['"`])([A-Z]+)\3/g;
  while ((m = httpDispatchRe.exec(src)) !== null) {
    routes.add(`${m[4]} ${m[2]}`);
  }

  if (routes.size === 0) {
    throw new Error(`extractRoutesFromFile(${relPath}) found zero routes -- the regex almost certainly broke against a rewrite. Fix the regex before trusting any drift check below.`);
  }
  return routes;
}

// ---- 2. Does this site's site-actions.js register a tool with this exact name? ----
function siteActionsRegistersName(siteActionsSrc, name) {
  const re = new RegExp(`name:\\s*(['"\`])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\1`);
  return re.test(siteActionsSrc);
}

export function generate() {
  const errors = [];
  const apiServerRoutes = extractRoutesFromFile('api-server/server.js');
  const agentsOut = [];

  for (const agent of AGENTS) {
    const manifestRaw = readFile(agent.manifestPath);
    const manifest = JSON.parse(manifestRaw);
    const siteActionsSrc = readFile(agent.siteActionsPath);
    // A capability may be served by api-server directly, or by this site's own
    // thin proxy server (e.g. GET /api/contract-status) -- union both route tables
    // so either counts as "a real, registered route."
    const ownServerRoutes = extractRoutesFromFile(`${agent.site}/server.js`);
    const routeTable = new Set([...apiServerRoutes, ...ownServerRoutes]);

    const declaredNames = agent.capabilities.map((c) => c.name);
    const network = (manifest.networks || [])[0];
    const shippedNames = (manifest.actions && manifest.actions.agentTools) || [];

    // Manifest<->config parity, both directions -- this file must be a COMPLETE
    // description of what's shipped, not just a non-contradicting subset.
    for (const name of declaredNames) {
      if (!shippedNames.includes(name)) {
        errors.push(`${agent.id}: capabilities.config.mjs declares "${name}" but ${agent.manifestPath}'s actions.agentTools does not list it.`);
      }
    }
    for (const name of shippedNames) {
      if (!declaredNames.includes(name)) {
        errors.push(`${agent.id}: ${agent.manifestPath}'s actions.agentTools lists "${name}" but capabilities.config.mjs does not declare it -- the descriptor would under-report a real capability.`);
      }
    }

    if (!network || network.front_man !== agent.agentName) {
      errors.push(`${agent.id}: ${agent.manifestPath}'s networks[0].front_man is "${network && network.front_man}", expected "${agent.agentName}".`);
    }
    if (!network || network.name !== agent.networkName) {
      errors.push(`${agent.id}: ${agent.manifestPath}'s networks[0].name is "${network && network.name}", expected "${agent.networkName}".`);
    }

    const capabilitiesOut = [];
    for (const cap of agent.capabilities) {
      // config <-> site-actions.js parity
      if (!siteActionsRegistersName(siteActionsSrc, cap.name)) {
        errors.push(`${agent.id}: capabilities.config.mjs declares "${cap.name}" but ${agent.siteActionsPath} has no action registered with that name.`);
      }
      // config <-> real api-server routes parity
      for (const { method, path: routePath } of cap.httpApi) {
        const key = `${method} ${routePath}`;
        if (!routeTable.has(key)) {
          errors.push(`${agent.id}/${cap.name}: declared route "${key}" is not registered in api-server/server.js. Either the config is stale or the route was renamed/removed.`);
        }
      }
      capabilitiesOut.push({
        name: cap.name,
        effect: cap.effect,
        description: cap.description,
        httpApi: cap.httpApi,
      });
    }

    agentsOut.push({
      id: agent.id,
      agentName: agent.agentName,
      networkName: agent.networkName,
      site: agent.site,
      manifestPath: agent.manifestPath,
      description: agent.description,
      capabilities: capabilitiesOut,
    });
  }

  // KNOWN_GAPS entries must themselves point at routes that are still real, or the
  // "honest gap" note has quietly become a lie.
  for (const gap of KNOWN_GAPS) {
    const key = `${gap.httpApi.method} ${gap.httpApi.path}`;
    if (!apiServerRoutes.has(key)) {
      errors.push(`KNOWN_GAPS: declared route "${key}" is not registered in api-server/server.js -- update or remove this gap entry.`);
    }
  }

  if (errors.length > 0) {
    const msg = ['Agent-network descriptor drift check FAILED:', ...errors.map((e) => `  - ${e}`)].join('\n');
    throw new Error(msg);
  }

  return {
    generatedAt: new Date().toISOString(),
    generatedBy: 'agent-network-descriptor/generate.mjs',
    sourceOfTruth: 'agent-network-descriptor/capabilities.config.mjs',
    note:
      'Cross-cutting index of real agent capabilities across every published network ' +
      'in this repo, mechanically checked against api-server/server.js\'s live routes, ' +
      'each site\'s site-actions.js, and each site\'s shipped agent-manifest.json. This ' +
      'file is NOT itself one of the two spec-required public artifacts (those are each ' +
      'site\'s own agent-manifest.json + *.network.json, already served with CORS at ' +
      'each site\'s root) -- it is internal documentation/tooling output, committed for ' +
      'transparency and re-checked by tests/agent-network-descriptor-spec.mjs.',
    agents: agentsOut,
    knownGaps: KNOWN_GAPS,
  };
}

function main() {
  const checkOnly = process.argv.includes('--check');
  let result;
  try {
    result = generate();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
  const serialized = JSON.stringify(result, null, 2) + '\n';

  if (checkOnly) {
    const onDisk = fs.existsSync(OUT_PATH) ? fs.readFileSync(OUT_PATH, 'utf8') : null;
    // generatedAt always differs -- compare everything else.
    const strip = (s) => (s === null ? null : s.replace(/"generatedAt": "[^"]*"/, '"generatedAt": ""'));
    if (strip(onDisk) !== strip(serialized)) {
      console.error(`${OUT_PATH} is missing or out of date. Run without --check to regenerate.`);
      process.exit(1);
    }
    console.log('Drift check passed; agent-capabilities.json is up to date.');
    return;
  }

  fs.writeFileSync(OUT_PATH, serialized);
  console.log(`Drift check passed. Wrote ${path.relative(REPO_ROOT, OUT_PATH)}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
