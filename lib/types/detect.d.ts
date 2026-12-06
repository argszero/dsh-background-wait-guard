/**
 * Whether a finished assistant message claims the turn is waiting on
 * background work.
 *
 * The judgement is deliberately narrow: a sentence must carry both a wait verb
 * and a background-work noun, and must not carry a negation. "I am waiting for
 * your confirmation" has the verb and no work noun; "nothing is waiting on a
 * background job" has both and a negation. Neither fires.
 *
 * Fenced code is removed first, because a model that quotes a shell command or
 * a log line containing "background job" is not claiming a wait.
 *
 * @module
 */
/** One sentence that claims a background wait. */
export interface WaitClaim {
    /** The sentence that carried both a wait verb and a background-work noun. */
    readonly sentence: string;
}
/**
 * Split visible assistant text into sentences.
 * @param text - the message's visible text.
 * @returns sentences in reading order, with fenced code removed.
 */
export declare function sentences(text: string): readonly string[];
/**
 * Find the last sentence that claims a background wait.
 *
 * Scanning backwards picks the closing claim over an earlier mention: the
 * sentence that ends the turn is the one that matters.
 * @param text - the message's visible text.
 * @returns the claim, or undefined when no sentence makes one.
 */
export declare function detectWaitClaim(text: string): WaitClaim | undefined;
/**
 * Visible text of one assembled assistant message.
 * @param content - the message's content blocks.
 * @returns the joined text blocks, or undefined when the message has no text.
 */
export declare function assistantText(content: readonly {
    readonly type?: string;
    readonly text?: string;
}[]): string | undefined;
