// site-actions.js — registers vendor-console's operations with the agent runtime.
// agent-manifest.json's actions.module points here. Only the names in
// actions.agentTools become model tools, called website_<name> (runtime/runner.js).
//
// Every action below wraps VendorPage (page.js) -- the SAME functions this page's own
// submit form uses (app.js imports VendorPage too). No business logic is duplicated
// here; see agentify-website-skill/references/site_actions.md.
import { VendorPage } from './page.js';

class SiteActions {
    static registerActions(actions) {
        actions.register(SiteActions.getStateAction());
        actions.register(SiteActions.checkEligibilityAction());
        actions.register(SiteActions.submitTaskAction());
        actions.register(SiteActions.checkStatusAction());
    }

    static getStateAction() {
        return {
            name: 'get_vendor_console_state',
            description: 'Read the chain-connection banner, the names (parties) of the approved contractor identities available on this page, the current time, and what this console cannot do. Call it before answering what a visitor can submit as, or before submit_task if you have not called it yet this turn.',
            effect: 'read',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            execute: () => VendorPage.getState(),
        };
    }

    static checkEligibilityAction() {
        return {
            name: 'check_task_eligibility',
            description: 'Read-only check: would submit_task be accepted for this party and taskId right now (contractor role held, taskId not already used)? Changes nothing. Call it before submit_task when the visitor has not already seen a definite answer.',
            effect: 'read',
            inputSchema: {
                type: 'object',
                additionalProperties: false,
                required: ['party', 'taskId'],
                properties: {
                    party: {
                        type: 'string',
                        enum: VendorPage.contractorParties(),
                        description: 'The contractor identity to check, from website_get_vendor_console_state.',
                    },
                    taskId: {
                        type: 'string',
                        maxLength: 32,
                        description: 'The task ID the visitor wants to submit (up to 32 bytes UTF-8). Immutable once used.',
                    },
                },
            },
            execute: (args) => VendorPage.checkTaskEligibility(args),
        };
    }

    static submitTaskAction() {
        return {
            name: 'submit_task',
            description: 'Submit a signed, on-chain pipeline maintenance task report as the named contractor. This is a real blockchain write (~20-30 seconds to settle) and cannot be undone or edited afterward -- taskIds are permanent. Call website_check_task_eligibility first in the same turn and only call this once it returns ok:true. Ask the visitor for every field first; never invent a taskId, segmentId, reportHash or measurements.',
            effect: 'irreversible',
            inputSchema: {
                type: 'object',
                additionalProperties: false,
                required: ['party', 'taskId', 'segmentId', 'status', 'reportHash', 'timestamp'],
                properties: {
                    party: {
                        type: 'string',
                        enum: VendorPage.contractorParties(),
                        description: 'The contractor identity submitting this report, from website_get_vendor_console_state. This is the page\'s agent identity: it signs with the same Jubjub keypair and the same browser-side signing code a human picking this wallet from the dropdown would use -- not a separate agent credential.',
                    },
                    taskId: { type: 'string', maxLength: 32, description: 'Unique, permanent task ID (up to 32 bytes UTF-8).' },
                    segmentId: { type: 'string', maxLength: 32, description: 'Pipeline segment ID this task concerns (up to 32 bytes UTF-8).' },
                    status: { type: 'string', enum: ['PENDING', 'COMPLETED', 'FAILED'], description: 'The task\'s status.' },
                    reportHash: { type: 'string', maxLength: 32, description: 'A short tag/hash for the report (up to 32 bytes UTF-8) -- this is the public, on-chain-committed field.' },
                    measurements: { type: 'string', description: 'Free-text measurements or notes. Hashed before signing; never written to the chain in plain form.' },
                    timestamp: { type: 'integer', description: 'Unix seconds for this report. Use website_get_vendor_console_state\'s nowUnix unless the visitor gave a specific time.' },
                },
            },
            execute: (args) => VendorPage.submitTask(args),
        };
    }

    static checkStatusAction() {
        return {
            name: 'check_task_status',
            description: 'Read back a previously submitted task by its taskId, including whether it is still PENDING_SETTLEMENT or has SETTLED on-chain. Changes nothing.',
            effect: 'read',
            inputSchema: {
                type: 'object',
                additionalProperties: false,
                required: ['taskId'],
                properties: {
                    taskId: { type: 'string', description: 'The task ID to look up.' },
                },
            },
            execute: (args) => VendorPage.checkTaskStatus(args),
        };
    }
}

export const registerActions = SiteActions.registerActions;
