// Maps a contract-info.json argument type to a JSON Schema fragment for the
// model-facing inputSchema, following the keyword subset
// agentify-website-skill/references/site_actions.md documents as allowed
// (type, properties, required, additionalProperties: false, items, enum, minimum,
// maximum, minLength, maxLength, minItems, maxItems, format, title, description,
// default, x-*). `pattern` is not supported there, so Bytes/Field values that need a
// shape check are described in words instead, matching the hand-written
// vendor-console/auditor-gui site-actions.js convention (e.g. taskId's description).

// NOTE: both this literal and every maxval read out of a parsed contract-info.json
// round to the same imprecise double (JS numbers cannot hold u64::MAX exactly) -- so
// comparing them as plain Numbers below is consistent, even though neither value is
// the real 18446744073709551615. Do NOT "fix" this by converting to BigInt: BigInt(x)
// on an already-rounded float just re-wraps the same wrong value with false precision.
const UINT64_MAX = 18446744073709551615;

/**
 * :param type: One entry of contract-info.json's circuits[].arguments[].type.
 * :param argName: The argument's own name, used only for description text.
 * :return: { schema, warning } -- warning is set when the mapping is a best-effort
 *   fallback a human should double check (e.g. an unrecognized type-name).
 */
export function argTypeToJsonSchema(type, argName) {
    const typeName = type?.['type-name'];
    switch (typeName) {
        case 'Boolean':
            return { schema: { type: 'boolean', description: `${argName} (Boolean).` }, warning: null };
        case 'Uint': {
            const maxval = type.maxval ?? 0;
            const schema = { type: 'integer', description: `${argName} (Uint, max ${type.maxval}).` };
            // JSON Schema `maximum` must stay inside a double's safe integer range, or it
            // would silently misstate the real on-chain bound. Only add it when safe.
            if (maxval <= Number.MAX_SAFE_INTEGER) {
                schema.minimum = 0;
                schema.maximum = maxval;
            } else if (maxval !== UINT64_MAX) {
                // A maxval other than the common u64 ceiling, but still too big for
                // `maximum` -- flag it so a human picks the right representation.
                return {
                    schema,
                    warning: `${argName}: Uint maxval ${type.maxval} exceeds Number.MAX_SAFE_INTEGER; left unbounded in the schema, describe the real limit by hand.`,
                };
            }
            return { schema, warning: null };
        }
        case 'Bytes':
            return {
                schema: {
                    type: 'string',
                    maxLength: type.length,
                    description: `${argName} (up to ${type.length} bytes UTF-8).`,
                },
                warning: null,
            };
        case 'Field':
            return {
                schema: {
                    type: 'string',
                    description: `${argName} (Field element, decimal string).`,
                },
                warning: `${argName}: raw Field argument exposed to the model -- confirm this really is not an identity/signature value before shipping (see identity-args.mjs).`,
            };
        case 'Enum':
            return {
                schema: {
                    type: 'string',
                    enum: Array.isArray(type.elements) ? [...type.elements] : [],
                    description: `${argName} (${type.name ?? 'Enum'}).`,
                },
                warning: null,
            };
        case 'Struct':
            return {
                schema: {
                    type: 'object',
                    description: `${argName} (${type.name ?? 'Struct'} -- generated as a generic object; review field-by-field before shipping).`,
                },
                warning: `${argName}: Struct argument mapped to a generic object schema; the generator does not expand nested fields -- review by hand.`,
            };
        default:
            return {
                schema: { type: 'string', description: `${argName} (unrecognized type "${typeName}" -- reviewed manually, mapped to string).` },
                warning: `${argName}: unrecognized type-name "${typeName}" in contract-info.json; defaulted to a string schema. Review by hand.`,
            };
    }
}
