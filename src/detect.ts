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
  readonly sentence: string
}

const FENCED = /```[\s\S]*?```/g

const WAIT = /\b(?:waiting|waits?|awaits?|awaiting|pending|still\s+(?:running|going|in\s+progress)|in\s+progress|check(?:ing)?\s+back|report(?:ing)?\s+back|let\s+you\s+know|follow(?:ing)?\s+up|watch(?:ing)?\s+for|will\s+(?:be\s+)?notif(?:y|ied)|notify\s+me\s+when|(?:once|when)\s+it\s+(?:finishes|ends|completes|returns))\b/i

const WORK = /\b(?:background\s+(?:job|task|process|command|work|run|agent)|job_output|the\s+job|that\s+job|this\s+job|sub-?agent|child\s+agent|workflow(?:\s+run)?|scheduled\s+(?:task|job))\b/i

const NEGATION = /\b(?:not\s+waiting|no\s+longer\s+waiting|nothing\s+(?:is\s+)?(?:waiting|running|pending)|none\s+(?:is\s+)?(?:running|pending)|(?:is|are)\s+not\s+running|isn'?t\s+running|aren'?t\s+running|already\s+(?:finished|completed|done|returned|arrived|settled)|(?:has|have)\s+(?:finished|completed|returned|settled)|(?:was|were)\s+never\s+started)\b/i

/**
 * Split visible assistant text into sentences.
 * @param text - the message's visible text.
 * @returns sentences in reading order, with fenced code removed.
 */
export function sentences(text: string): readonly string[] {
  return text
    .replace(FENCED, ' ')
    .split(/(?<=[.!?])\s+|\n+/)
    .map(sentence => sentence.trim())
    .filter(sentence => sentence.length > 0)
}

/**
 * Find the last sentence that claims a background wait.
 *
 * Scanning backwards picks the closing claim over an earlier mention: the
 * sentence that ends the turn is the one that matters.
 * @param text - the message's visible text.
 * @returns the claim, or undefined when no sentence makes one.
 */
export function detectWaitClaim(text: string): WaitClaim | undefined {
  const parts = sentences(text)
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const sentence = parts[index] as string
    if (NEGATION.test(sentence)) continue
    if (!WAIT.test(sentence)) continue
    if (!WORK.test(sentence)) continue
    return { sentence }
  }
  return undefined
}

/**
 * Visible text of one assembled assistant message.
 * @param content - the message's content blocks.
 * @returns the joined text blocks, or undefined when the message has no text.
 */
export function assistantText(content: readonly { readonly type?: string; readonly text?: string }[]): string | undefined {
  const text = content
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text as string)
    .join('\n')
    .trim()
  return text.length === 0 ? undefined : text
}
