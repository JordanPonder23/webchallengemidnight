// GENERATED DRAFT -- do not hand-edit, regenerate instead.
// Produced by site-actions-generator/generate.mjs from contract "pipeline2"'s
// contract-info.json plus a human-authored allowlist config. Review every tool below
// before adding its name to a real agent-manifest.json actions.agentTools -- this file
// alone wiring nothing into a running agentTools list is what keeps it a draft
// (BACKLOG.md: "build-time only -- the one rule that makes the other four meaningful").
//
// What this file deliberately does NOT do:
// - It never exposes identity/signature arguments (pubKeyX/Y, sigRx/Ry/sigS, nonce) as
//   literal tool arguments -- those are stripped unconditionally; signed calls take a
//   `party` argument instead, resolved through the site's real identity boundary.
// - It never classifies a circuit's effect (read/write/irreversible) -- every effect
//   below was typed into the generator config by a human, verbatim.
// - It never calls a generic "call any circuit" tool -- every tool here is a finite,
//   named, build-time-generated entry, exactly like the hand-written vendor-console/
//   auditor-gui site-actions.js files this generator was validated against.
//
// Execution is NOT wired: see circuit-bridge.generated.js in this same output
// directory. Every execute() below calls a stub that throws until a human implements
// the real signing + API call, following the pattern in page.js on the hand-written
// sites this was modeled on.
import { CircuitBridge } from './circuit-bridge.generated.js';

class SiteActions {
    static registerActions(actions) {
        actions.register(SiteActions.getTaskStatusAction());
        actions.register(SiteActions.submitTaskAction());
        actions.register(SiteActions.discloseTaskDetailsAction());
    }

    static getTaskStatusAction() {
        return {
            name: 'get_task_status',
            description: "Read a submitted task's on-chain status commitment by taskId. Changes nothing. Used as the pre-check for submitTask and discloseTaskDetails below.",
            effect: 'read',
            inputSchema: {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "taskId"
                ],
                "properties": {
                    "taskId": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "taskId (up to 32 bytes UTF-8)."
                    }
                }
            },
            execute: (args) => CircuitBridge.getTaskStatus(args),
        };
    }

    static submitTaskAction() {
        return {
            name: 'submit_task',
            description: "Submit a signed, on-chain pipeline maintenance task report. This is a real blockchain write and cannot be undone or edited afterward -- taskIds are permanent. Call the \"getTaskStatus\" pre-check tool first in the same turn (guardrail 4: this tool would not exist in generated output without one).",
            effect: 'irreversible',
            inputSchema: {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "party",
                    "taskId",
                    "segmentId",
                    "timestamp",
                    "status",
                    "reportHash",
                    "measurementsHash",
                    "rand"
                ],
                "properties": {
                    "party": {
                        "type": "string",
                        "description": "The wallet identity to act as, resolved through this site's existing identity/signing boundary (page.js resolving a known wallet party) -- never a literal key or signature. A human must populate this property's `enum` from the site's real wallet list before shipping; the generator cannot know it."
                    },
                    "taskId": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "taskId (up to 32 bytes UTF-8)."
                    },
                    "segmentId": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "segmentId (up to 32 bytes UTF-8)."
                    },
                    "timestamp": {
                        "type": "integer",
                        "description": "timestamp (Uint, max 18446744073709552000)."
                    },
                    "status": {
                        "type": "string",
                        "enum": [
                            "PENDING",
                            "COMPLETED",
                            "FAILED"
                        ],
                        "description": "status (Status)."
                    },
                    "reportHash": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "reportHash (up to 32 bytes UTF-8)."
                    },
                    "measurementsHash": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "measurementsHash (up to 32 bytes UTF-8)."
                    },
                    "rand": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "rand (up to 32 bytes UTF-8)."
                    }
                }
            },
            execute: (args) => CircuitBridge.submitTask(args),
        };
    }

    static discloseTaskDetailsAction() {
        return {
            name: 'disclose_task_details',
            description: "Disclose a specific field of a previously submitted task to an authorized auditor, recording the disclosure on-chain. Requires a signed proof of auditor authority and cannot be undone. Call the \"getTaskStatus\" pre-check tool first in the same turn (guardrail 4: this tool would not exist in generated output without one).",
            effect: 'irreversible',
            inputSchema: {
                "type": "object",
                "additionalProperties": false,
                "required": [
                    "party",
                    "taskId",
                    "field"
                ],
                "properties": {
                    "party": {
                        "type": "string",
                        "description": "The wallet identity to act as, resolved through this site's existing identity/signing boundary (page.js resolving a known wallet party) -- never a literal key or signature. A human must populate this property's `enum` from the site's real wallet list before shipping; the generator cannot know it."
                    },
                    "taskId": {
                        "type": "string",
                        "maxLength": 32,
                        "description": "taskId (up to 32 bytes UTF-8)."
                    },
                    "field": {
                        "type": "string",
                        "enum": [
                            "REPORT_HASH",
                            "MEASUREMENTS",
                            "ALL"
                        ],
                        "description": "field (DisclosureField)."
                    }
                }
            },
            execute: (args) => CircuitBridge.discloseTaskDetails(args),
        };
    }
}

export const registerActions = SiteActions.registerActions;
