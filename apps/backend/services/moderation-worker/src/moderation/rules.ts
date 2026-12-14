export type FlagReason = 'blocked_word' | 'too_many_links' | 'shouting' | 'repeated_characters';

/**
 * Deliberately simple, explainable rules: the point of this service is the
 * event flow, not machine learning. Extra words can be added with the
 * MODERATION_BLOCKED_WORDS environment variable (comma-separated).
 */
const defaultBlocked = ['buy now', 'free money', 'click here', 'viagra', 'casino'];

export function blockedWords(env = process.env.MODERATION_BLOCKED_WORDS) {
  const extra = (env ?? '').split(',').map((word) => word.trim().toLowerCase()).filter(Boolean);
  return [...defaultBlocked, ...extra];
}

export function checkText(text: string, blocked = blockedWords()): FlagReason[] {
  const reasons: FlagReason[] = [];
  const lower = text.toLowerCase();
  if (blocked.some((word) => lower.includes(word))) reasons.push('blocked_word');
  if ((text.match(/https?:\/\//gi) ?? []).length > 2) reasons.push('too_many_links');
  const letters = text.replace(/[^a-z]/gi, '');
  if (letters.length >= 20 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.7) reasons.push('shouting');
  if (/(.)\1{9,}/.test(text)) reasons.push('repeated_characters');
  return reasons;
}
