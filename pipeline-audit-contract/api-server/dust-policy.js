// api-server/dust-policy.js
//
// Task 29c (PRIVACY-ARCHITECTURE.md Section 6): the DUST-aware decision
// rule for the pending-commitment queue (api-server/commit-queue.js). Pure,
// synchronous, zero I/O -- every input (requiredFee/currentBalance/cap/
// ratePerSecond) is a bigint the caller already fetched (currentBalance
// from the wallet SDK's real balance -- ground truth per Section 6 --
// cap/rate from the genesis DustParameters formula, see
// `deriveCapAndRateFromStars` below). Kept pure and dependency-free
// specifically so it's cheaply unit-testable with synthetic inputs
// (tests/commit-queue.mjs) without ever touching a live wallet or the
// chain -- the task brief's own "a simulated DUST-insufficient condition
// computes a retry delay instead of failing outright" regression item.
//
// Decision rule, verbatim from Section 6 (not re-derived, not guessed):
//   required_fee > cap                                -> PERMANENT_FAIL
//     (this identity will NEVER be able to pay this fee as-is -- it needs
//      more NIGHT registered for dust generation, not a retry)
//   required_fee <= cap && current_balance < required_fee -> RETRY
//     (retryDelaySeconds = ceil((required_fee - current_balance) / rate_per_sec),
//      an exact number, not a guess)
//   otherwise                                           -> FLUSH

// Confirmed 2026-11-29 (PRIVACY-ARCHITECTURE.md Section 6, source-verified
// against the live `midnight-ledger` branch `ledger-9`): 1 DUST = 10^15
// Specks, NOT 10^18 as `pipeline-audit-contract/cost-model.md` originally
// (wrongly) assumed -- see that doc's own correction banner, added this
// same task, for the full 1000x-error writeup.
export const SPECKS_PER_DUST = 10n ** 15n;

export function specksToDustString(specks) {
    const whole = specks / SPECKS_PER_DUST;
    const frac = specks % SPECKS_PER_DUST;
    return `${whole}.${frac.toString().padStart(15, '0')}`.replace(/0+$/, '').replace(/\.$/, '.0');
}

function ceilDiv(numerator, denominator) {
    // Both bigints, both expected non-negative here (a negative deficit
    // never reaches this function -- see decideDustAction's own balance
    // check below).
    return (numerator + denominator - 1n) / denominator;
}

// The one function this module exists for. Every argument is a bigint
// (raw Specks, except ratePerSecond which is Specks/sec). Returns one of:
//   { action: 'FLUSH' }
//   { action: 'RETRY', retryDelaySeconds: number, reason: string }
//   { action: 'PERMANENT_FAIL', reason: string }
export function decideDustAction({ requiredFee, currentBalance, cap, ratePerSecond }) {
    if (typeof requiredFee !== 'bigint' || typeof currentBalance !== 'bigint' ||
        typeof cap !== 'bigint' || typeof ratePerSecond !== 'bigint') {
        throw new Error('decideDustAction: requiredFee/currentBalance/cap/ratePerSecond must all be bigints');
    }

    if (requiredFee > cap) {
        return {
            action: 'PERMANENT_FAIL',
            reason: `required fee (${requiredFee} Specks / ${specksToDustString(requiredFee)} DUST) exceeds ` +
                `this identity's DUST generation cap (${cap} Specks / ${specksToDustString(cap)} DUST) -- ` +
                `this will NEVER succeed with the NIGHT currently registered; register more NIGHT for dust ` +
                `generation, do not requeue blindly`,
        };
    }

    if (currentBalance < requiredFee) {
        const deficit = requiredFee - currentBalance;
        if (ratePerSecond <= 0n) {
            // Zero generation rate (no NIGHT registered at all) can never
            // close a positive deficit -- Section 6: "No NIGHT registered
            // for DUST => zero generation, full stop." Distinct from the
            // cap check above (a nonzero-but-tiny registration could still
            // have cap >= requiredFee, just take a long time) -- this is
            // specifically "will never accrue at all."
            return {
                action: 'PERMANENT_FAIL',
                reason: 'DUST generation rate is zero (no NIGHT registered for dust generation on this identity) ' +
                    '-- the required fee can never accrue; register NIGHT, do not requeue blindly',
            };
        }
        const retryDelaySeconds = Number(ceilDiv(deficit, ratePerSecond));
        return {
            action: 'RETRY',
            retryDelaySeconds,
            reason: `insufficient balance: need ${deficit} more Specks (${specksToDustString(deficit)} DUST), ` +
                `accruing at ${ratePerSecond} Specks/sec -> retry in ${retryDelaySeconds}s`,
        };
    }

    return { action: 'FLUSH' };
}

// Confirmed 2026-11-29 via /midnight-verify:verify (source-investigator,
// against the installed @midnight-ntwrk/ledger-v8 AND the live
// midnightntwrk/midnight-ledger `ledger-9` source, `ledger/src/dust.rs`):
// value(t) = min(stars * nightDustRatio * t, stars * ... ) is the WRONG
// framing -- the genesis `DustParameters` fields ARE the two Section-6
// constants directly, verbatim, not derived values to reconstruct:
//   nightDustRatio      = 5_000_000_000n  (Specks per star -- the CAP)
//   generationDecayRate = 8_267n          (Specks/sec per star -- the RATE)
// (live-read from `ledger.LedgerParameters.initialParameters().dust` on
// the installed package: nightDustRatio=5000000000n,
// generationDecayRate=8267n, dustGracePeriodSeconds=10800n (3h, matches
// Section 6's genesis default), timeToCapSeconds=604815n (~7.0 days,
// matches Section 6's "~1 week regardless of NIGHT amount" claim).
// `timeToCapSeconds = nightDustRatio.div_ceil(generationDecayRate)` is a
// DERIVED field with its own ceiling-division rounding -- deriving
// `ratePerSecond` from `cap / timeToCapSeconds` would reintroduce that
// rounding error, so this function takes `nightDustRatio`/
// `generationDecayRate` directly rather than `cap`/`timeToCapSeconds`.
//
// Also per Section 6: "live network values are governance-adjustable,
// always read live params, don't hardcode these" -- `params` is the
// caller's responsibility to fetch live (api-server/midnight-client.js's
// getDustCapAndRate() reads `ledger.LedgerParameters.initialParameters()
// .dust`, the SAME object this codebase already uses to construct the
// DustWallet at startup), never a literal baked into this module.
//
// `stars` is a registered-NIGHT amount already in star units -- confirmed
// 1:1 with NIGHT's own raw atomic balance unit (no scaling: `coin-
// structure::coin::NIGHT`'s backing `DustGenerationInfo.value: u128` is
// literally the same raw UTXO value the wallet SDK reports, and
// `STARS_PER_NIGHT = 1_000_000` in `ledger/src/structure.rs` establishes
// NIGHT's atomic unit IS the star, not a further subdivision) -- so the
// caller can pass `state.unshielded.balances[nativeToken.raw]` straight
// through with no conversion.
export function deriveCapAndRateFromStars(stars, params) {
    if (typeof stars !== 'bigint') {
        throw new Error('deriveCapAndRateFromStars: stars must be a bigint');
    }
    const { nightDustRatio, generationDecayRate } = params ?? {};
    if (typeof nightDustRatio !== 'bigint' || typeof generationDecayRate !== 'bigint') {
        throw new Error('deriveCapAndRateFromStars: params.nightDustRatio and params.generationDecayRate must both be bigints (read live, e.g. from ledger.LedgerParameters.initialParameters().dust)');
    }
    return {
        cap: stars * nightDustRatio,
        ratePerSecond: stars * generationDecayRate,
    };
}
