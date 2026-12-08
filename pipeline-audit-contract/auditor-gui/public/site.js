// site.js — mounts the agent runtime in this page's #assistant section.
// Adapted from agentify-website-skill/templates/site.js. No action here is
// "irreversible" (every tool in site-actions.js is a signed proof-of-role READ, not a
// content-store write), so DIALOGS is empty and every action falls through to the
// runtime's own default confirmation/consent handling.
export class AssistantMount {
    static GREETING = 'I can list the records on file and independently verify one against its real on-chain commitment, as an onboarded auditor. There is no decryption involved -- a match means the content store\'s own value and salt recompute to the chain\'s commitment.';

    static DIALOGS = {};

    static async start() {
        const status = document.querySelector('#assistant-status');
        const siteBase = new URL('./', import.meta.url).href;
        try {
            const { boot } = await import('./runtime/index.js');
            const booted = await boot('#agent-app', {
                originUrl: siteBase,
                sandboxWorkerUrl: new URL('runtime/sandbox-worker.js', siteBase).href,
            });
            AssistantMount.engine = booted.engine;
            AssistantMount.defaultReview = booted.engine.onActionConfirm;
            booted.engine.onActionConfirm = AssistantMount.review;
            AssistantMount.defaultConsent = booted.engine.onConsent;
            booted.engine.onConsent = AssistantMount.consent;
            const needsKey = !booted.engine.mockLLM
                && (!booted.engine.byokKey || booted.engine.byokKey === 'demo');
            status.textContent = needsKey
                ? 'Assistant needs your AI provider key. Add it in AI model settings below.'
                : 'Assistant connected to this page.';
            if (!needsKey) {
                AssistantMount.greet();
            }
            return booted.engine;
        } catch (error) {
            status.textContent = 'The assistant could not load. You can still use the page directly.';
            console.error('Assistant startup failed', error);
            return null;
        }
    }

    static greet() {
        const first = document.querySelector('#ns-msgs .ns-msg.bot');
        if (first) {
            first.textContent = AssistantMount.GREETING;
        }
    }

    static async review(items) {
        const confirmed = await AssistantMount.defaultReview(items);
        AssistantMount.keepFocusInChat();
        return confirmed;
    }

    static async consent(info) {
        const answer = AssistantMount.defaultConsent(info);
        AssistantMount.focusConsentCard();
        const decision = await answer;
        AssistantMount.keepFocusInChat();
        return decision;
    }

    static focusConsentCard() {
        const cards = document.querySelectorAll('#ns-msgs .ns-consent');
        const card = cards[cards.length - 1];
        const title = card ? card.querySelector('.ns-consent-title') : null;
        if (!title) {
            return;
        }
        card.setAttribute('role', 'group');
        card.setAttribute('aria-label', title.textContent);
        const active = document.activeElement;
        if (active && active !== document.body && !active.closest('#agent-app')) {
            return;
        }
        title.tabIndex = -1;
        title.focus();
    }

    static keepFocusInChat() {
        if (document.activeElement === document.body || document.activeElement === null) {
            document.querySelector('#ns-input')?.focus();
        }
    }
}

if (typeof window !== 'undefined') {
    await AssistantMount.start();
}
