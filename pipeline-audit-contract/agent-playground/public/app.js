// agent-playground/public/app.js — human-usable wiring around playground.js.
//
// Every DOM handler below calls a plain exported function from
// playground.js and nothing else (site_actions.md's "the page's own UI and
// any agent tool call the SAME function" rule, same discipline vendor-
// console/auditor-gui's own app.js follow for their forms). This file is
// also where the machine-usable half of this task's done condition is
// exposed: `window.AgentPlayground` is the exact same module namespace a
// Node test (test/agent-playground-e2e.mjs) imports over HTTP -- a second
// agent/site embedding this page (or driving it via a real browser
// automation tool) can call `window.AgentPlayground.invoke(...)` directly,
// with no DOM interaction at all.
import * as Playground from './playground.js';
import { upsertByokProfile, getSelectedByokProfile, deleteByokProfile } from './runtime/byok.js';

window.AgentPlayground = Playground;

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function pre(obj) {
    return `<pre class="result">${escapeHtml(JSON.stringify(obj, null, 2))}</pre>`;
}

// ---- Contract-status banner (same shape as vendor-console/auditor-gui) ----
async function loadContractStatus() {
    const el = document.getElementById('contract-status-banner');
    try {
        const { response } = await Playground.vendorGetConsoleState();
        el.className = 'status-banner ' + (response.connected ? 'status-banner-connected' : 'status-banner-disconnected');
        el.textContent = response.connected
            ? `🟢 Connected — contract: ${String(response.contractAddress || '').slice(0, 10)}…${String(response.contractAddress || '').slice(-8)}`
            : `🔴 Not connected — ${response.error || 'api-server unreachable'}`;
    } catch (err) {
        el.className = 'status-banner status-banner-disconnected';
        el.textContent = `🔴 Could not check contract status: ${err.message}`;
    }
}
loadContractStatus();

// ---- 1. Agent identity ----
let currentAgent = null; // the live AgentIdentity instance this tab is driving
let currentNetwork = 'vendor';

document.getElementById('generate-agent-btn').addEventListener('click', async () => {
    const el = document.getElementById('agent-identity-result');
    currentNetwork = document.getElementById('agent-network-select').value;
    const seed = document.getElementById('agent-seed').value.trim();
    el.textContent = 'Deriving keypair locally (Web Crypto, this tab only)...';
    try {
        currentAgent = seed ? await Playground.agentFromSeed(seed) : await Playground.generateAgent();
        el.innerHTML = `
            <div class="success-banner">✅ Agent identity ready for <strong>${currentNetwork}</strong>.</div>
            ${pre({ callerKey: currentAgent.callerKeyHex, pubKeyX: currentAgent.identity.pkX.toString(), pubKeyY: currentAgent.identity.pkY.toString(), seedUsed: !!seed })}
        `;
    } catch (err) {
        el.innerHTML = `<div class="error-banner">⚠️ ${escapeHtml(err.message)}</div>`;
    }
});

// ---- 2. Onboard ----
document.getElementById('onboard-agent-btn').addEventListener('click', async () => {
    const el = document.getElementById('onboard-result');
    if (!currentAgent) { el.innerHTML = '<div class="error-banner">⚠️ Generate an agent identity first (step 1).</div>'; return; }
    const role = currentNetwork === 'vendor' ? 'CONTRACTOR' : 'AUDITOR';
    el.textContent = `HR proposing + ADMIN approving Role.${role} for this agent (two real on-chain writes, ~20-60s)...`;
    try {
        const result = await Playground.onboardAgent(currentAgent, role);
        el.innerHTML = result.ok
            ? `<div class="success-banner">✅ Onboarded as ${role}. callerKey ${escapeHtml(result.callerKey)}</div>${pre(result)}`
            : `<div class="error-banner">⚠️ Onboarding failed at step "${result.step}": ${escapeHtml(result.reason)}</div>${pre(result)}`;
    } catch (err) {
        el.innerHTML = `<div class="error-banner">⚠️ ${escapeHtml(err.message)}</div>`;
    }
});

// ---- 3. Invoke a capability ----
const CAPABILITY_HELP = {
    get_vendor_console_state: '{}',
    check_task_eligibility: '{"taskId": "playground-task-1"}',
    submit_task: '{\n  "taskId": "playground-task-1",\n  "segmentId": "PL-DEMO",\n  "status": "COMPLETED",\n  "reportHash": "demo-report-hash",\n  "measurements": "no anomalies detected",\n  "timestamp": ' + Math.floor(Date.now() / 1000) + '\n}',
    check_task_status: '{"taskId": "playground-task-1"}',
    get_auditor_console_state: '{}',
    compare_record: '{"kind": "task", "taskId": "playground-task-1"}',
    list_records: '{"proofTaskId": "playground-task-1"}',
};

async function populateCapabilitySelect() {
    const select = document.getElementById('capability-select');
    const data = await Playground.loadCapabilities();
    select.innerHTML = '';
    for (const agentEntry of data.agents || []) {
        const net = agentEntry.id; // 'vendor' | 'auditor'
        for (const cap of agentEntry.capabilities || []) {
            const opt = document.createElement('option');
            opt.value = `${net}.${cap.name}`;
            opt.textContent = `${agentEntry.agentName} → ${cap.name} (${cap.effect})`;
            opt.dataset.description = cap.description;
            select.appendChild(opt);
        }
    }
    updateCapabilityHelp();
}
populateCapabilitySelect().catch((err) => {
    document.getElementById('capability-description').textContent = `Could not load agent-capabilities.json: ${err.message}`;
});

function updateCapabilityHelp() {
    const select = document.getElementById('capability-select');
    const opt = select.selectedOptions[0];
    if (!opt) return;
    document.getElementById('capability-description').textContent = opt.dataset.description || '';
    const [, capName] = opt.value.split('.');
    const textarea = document.getElementById('capability-args');
    if (!textarea.value.trim()) textarea.value = CAPABILITY_HELP[capName] || '{}';
}
document.getElementById('capability-select').addEventListener('change', updateCapabilityHelp);

document.getElementById('invoke-btn').addEventListener('click', async () => {
    const el = document.getElementById('invoke-result');
    const select = document.getElementById('capability-select');
    const [network, capability] = (select.value || '').split('.');
    if (!network || !capability) { el.innerHTML = '<div class="error-banner">⚠️ No capability selected.</div>'; return; }

    let args;
    try {
        args = JSON.parse(document.getElementById('capability-args').value || '{}');
    } catch (err) {
        el.innerHTML = `<div class="error-banner">⚠️ Arguments aren't valid JSON: ${escapeHtml(err.message)}</div>`;
        return;
    }

    const needsAgent = capability === 'submit_task' || capability === 'compare_record' || capability === 'list_records';
    if (needsAgent && (!currentAgent || currentNetwork !== network)) {
        el.innerHTML = `<div class="error-banner">⚠️ Generate/onboard an agent for "${escapeHtml(network)}" first (steps 1-2) before invoking ${escapeHtml(capability)}.</div>`;
        return;
    }

    el.innerHTML = '⏳ Signing locally, then calling the real chain (~1-30s depending on capability)...';
    let result;
    try {
        result = await Playground.invoke(network, capability, args, currentAgent);
    } catch (err) {
        el.innerHTML = `<div class="error-banner">⚠️ ${escapeHtml(err.message)}</div>`;
        return;
    }

    const banner = result.ok
        ? `<div class="${result.settlementState === 'PENDING_SETTLEMENT' ? 'pending-banner' : 'success-banner'}">${result.settlementState === 'PENDING_SETTLEMENT' ? '⏳ PENDING' : '✅'} ${escapeHtml(capability)}</div>`
        : `<div class="error-banner">↩️ ${escapeHtml(result.reason || 'failed')}</div>`;
    el.innerHTML = banner + pre(result);

    // Reuse the optimistic pending->settled reconciliation pattern: a
    // submit_task call settles ~20-30s later -- poll and re-render in
    // place instead of leaving the panel stuck on "PENDING" forever.
    if (result.ok && capability === 'submit_task' && result.taskId) {
        Playground.watchTaskSettlement(result.taskId, (watchState) => {
            const watchBanner = watchState.settled
                ? '<div class="success-banner">✅ SETTLED — confirmed on-chain, read back through GET /api/tasks/:taskId.</div>'
                : `<div class="pending-banner">⏳ PENDING_SETTLEMENT — ${Math.round(watchState.elapsedMs / 1000)}s elapsed</div>`;
            el.innerHTML = banner + watchBanner + pre({ invokeResult: result, latestRead: watchState });
        });
    }
});

// ---- 4. BYOK panel (vendored byok.js, unchanged) ----
function renderByokStatus() {
    const el = document.getElementById('byok-result');
    const profile = getSelectedByokProfile();
    el.textContent = profile
        ? `Active profile: ${profile.router || '(no router)'} / ${profile.model || '(no model)'} — key ${profile.key ? '•'.repeat(Math.min(profile.key.length, 12)) : '(none)'}`
        : 'No BYOK profile saved yet.';
}
renderByokStatus();

document.getElementById('byok-save-btn').addEventListener('click', () => {
    const router = document.getElementById('byok-router').value.trim();
    const model = document.getElementById('byok-model').value.trim();
    const key = document.getElementById('byok-key').value;
    upsertByokProfile({ router, model, key }, { select: true });
    document.getElementById('byok-key').value = '';
    renderByokStatus();
});
document.getElementById('byok-clear-btn').addEventListener('click', () => {
    const profile = getSelectedByokProfile();
    if (profile?.id) deleteByokProfile(profile.id);
    renderByokStatus();
});
