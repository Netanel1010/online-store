/** Why an answer did not help. The API accepts only these. */
export const FEEDBACK_REASONS = ['wrong', 'unanswered', 'unsuitable'] as const
export type FeedbackReason = (typeof FEEDBACK_REASONS)[number]
