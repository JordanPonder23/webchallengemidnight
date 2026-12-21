// site-actions.js — registers auditor-gui's operations with the agent runtime.
// Wraps AuditorPage (page.js), the same functions this page's own compare form uses.
import { AuditorPage } from './page.js';

class SiteActions {
    static registerActions(actions) {
        actions.register(SiteActions.getStateAction());
        actions.register(SiteActions.compareRecordAction());
        actions.register(SiteActions.listRecordsAction());
    }

    static getStateAction() {
        return {
            name: 'get_auditor_console_state',
            description: 'Read the chain-connection banner, the names (parties) of the onboarded AUDITOR identities available on this page, which record kinds can be compared, and what this console cannot do. Call it before answering what a visitor can compare as, or before compare_record if you have not called it yet this turn.',
            effect: 'read',
            inputSchema: { type: 'object', properties: {}, additionalProperties: false },
            execute: () => AuditorPage.getState(),
        };
    }

    static compareRecordAction() {
        return {
            name: 'compare_record',
            description: 'Independently verify a record: recompute persistentCommit(value, salt) from the content store and compare it against the record\'s real on-chain commitment. Requires a real signed proof of Role.AUDITOR (a genuine on-chain call), but changes nothing in the content store -- it is a verification read, not a write. Returns MATCH/MISMATCH, the full version history, and whether background reconciliation has independently flagged this record. Never invents a verdict: only report what this tool returns.',
            effect: 'read',
            inputSchema: {
                type: 'object',
                additionalProperties: false,
                required: ['party', 'kind'],
                properties: {
                    party: {
                        type: 'string',
                        enum: AuditorPage.auditorParties(),
                        description: 'The onboarded auditor identity to sign as, from website_get_auditor_console_state.',
                    },
                    kind: {
                        type: 'string',
                        enum: ['task', 'member', 'project-info'],
                        description: '"task": a submitted task report, needs taskId. "member": an onboarded project member, needs identityHash and proofTaskId. "project-info": the project\'s own info record, needs proofTaskId.',
                    },
                    taskId: { type: 'string', description: 'Required when kind is "task": the task ID to compare.' },
                    identityHash: { type: 'string', description: 'Required when kind is "member": the member\'s identity hash.' },
                    proofTaskId: { type: 'string', description: 'Required when kind is "member" or "project-info": any existing task ID, used only as the on-chain proof anchor for this signed call (not the record being compared).' },
                },
            },
            execute: (args) => AuditorPage.compareRecord(args),
        };
    }

    static listRecordsAction() {
        // Decided 2026-12-21: this correctly has `effect: 'read'` and is NOT marked
        // `irreversible` (it never changes anything), but the official conformance checker
        // still warns on it (P4 page.asks) because the underlying HTTP call is a POST to
        // /api/audit/records -- every /api/audit/* route needs a signed-AUDITOR body, which
        // doesn't fit in a GET. That's a transport detail, not a write. Left as-is on purpose;
        // not a bug to fix.
        return {
            name: 'list_records',
            description: 'List every recordId the content store currently holds (task:<id>, members:<id>, or the singleton project:info), so the visitor can pick one to compare. Requires a real signed proof of Role.AUDITOR, using any existing task ID as the proof anchor. Changes nothing.',
            effect: 'read',
            inputSchema: {
                type: 'object',
                additionalProperties: false,
                required: ['party', 'proofTaskId'],
                properties: {
                    party: {
                        type: 'string',
                        enum: AuditorPage.auditorParties(),
                        description: 'The onboarded auditor identity to sign as, from website_get_auditor_console_state.',
                    },
                    proofTaskId: { type: 'string', description: 'Any existing task ID, used only as the proof anchor for this signed call.' },
                },
            },
            execute: (args) => AuditorPage.listRecords(args),
        };
    }
}

export const registerActions = SiteActions.registerActions;
