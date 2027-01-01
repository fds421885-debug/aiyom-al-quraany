/**
 * Robust copy-to-clipboard («نسخ الرابط») — never a dead end.
 *
 * Why: copying a login/registration link happens AFTER an async fetch
 * (invite creation / token repair), so the click's user-activation is
 * often gone and `navigator.clipboard.writeText` rejects with
 * NotAllowedError (also inside iframes without clipboard permission,
 * or when the document is not focused). The old code surfaced that as
 * «تعذر النسخ إلى الحافظة» every time and the user got no link at all.
 *
 * Strategy, in order:
 *   1. `navigator.clipboard.writeText` when available.
 *   2. Hidden-textarea + `document.execCommand('copy')` fallback.
 *   3. `{ ok:false, method:'manual' }` — the caller MUST then show the
 *      themed manual-copy dialog (ManualCopyDialog) with the text
 *      selectable, so the user can always copy by hand and is never
 *      blocked.
 *
 * The environment is injectable so unit tests can fake a rejecting
 * clipboard / a working or failing execCommand without a browser.
 */

export type CopyTextResult =
  | { ok: true; method: 'clipboard' | 'execCommand' }
  | { ok: false; method: 'manual'; text: string };

interface CopyTextareaLike {
  value: string;
  readOnly: boolean;
  style: Record<string, string>;
  setAttribute(name: string, value: string): void;
  focus(options?: { preventScroll?: boolean }): void;
  select(): void;
  setSelectionRange?(start: number, end: number): void;
  remove?(): void;
}

interface CopyDocumentLike {
  createElement(tag: 'textarea'): CopyTextareaLike;
  body: {
    appendChild(node: CopyTextareaLike): void;
    removeChild(node: CopyTextareaLike): void;
  } | null;
  execCommand?(command: string): boolean;
  activeElement?: { focus?: () => void } | null;
}

export interface CopyTextEnv {
  clipboard?: { writeText(text: string): Promise<void> } | null;
  document?: CopyDocumentLike | null;
}

function defaultEnv(): CopyTextEnv {
  return {
    clipboard:
      typeof navigator !== 'undefined' && navigator.clipboard
        ? navigator.clipboard
        : null,
    document:
      typeof document !== 'undefined'
        ? (document as unknown as CopyDocumentLike)
        : null,
  };
}

/** Step 2: hidden textarea + execCommand('copy'). True only on success. */
function copyViaExecCommand(text: string, doc: CopyDocumentLike): boolean {
  if (!doc.body || typeof doc.execCommand !== 'function') return false;
  const previouslyFocused = doc.activeElement ?? null;
  const textarea = doc.createElement('textarea');
  textarea.value = text;
  textarea.readOnly = true;
  textarea.setAttribute('aria-hidden', 'true');
  // Off-screen but still selectable (display:none breaks select() on
  // some mobile browsers); fixed so the page never scrolls to it.
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.width = '1px';
  textarea.style.height = '1px';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  doc.body.appendChild(textarea);
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange?.(0, text.length);
    return doc.execCommand('copy') === true;
  } catch {
    return false;
  } finally {
    if (typeof textarea.remove === 'function') textarea.remove();
    else doc.body.removeChild(textarea);
    // Give focus back to whatever the user was on (the copy button).
    try {
      previouslyFocused?.focus?.();
    } catch {
      /* focus restore is best-effort */
    }
  }
}

/**
 * Copy `text`, trying the async clipboard first and the legacy
 * execCommand path second. Never throws: on total failure it returns
 * the manual result so the caller can show the selectable-text dialog.
 */
export async function copyTextRobust(
  text: string,
  env: CopyTextEnv = defaultEnv(),
): Promise<CopyTextResult> {
  if (!text) return { ok: false, method: 'manual', text };
  if (env.clipboard && typeof env.clipboard.writeText === 'function') {
    try {
      await env.clipboard.writeText(text);
      return { ok: true, method: 'clipboard' };
    } catch {
      /* fall through to execCommand, then to the manual dialog */
    }
  }
  if (env.document && copyViaExecCommand(text, env.document)) {
    return { ok: true, method: 'execCommand' };
  }
  return { ok: false, method: 'manual', text };
}
