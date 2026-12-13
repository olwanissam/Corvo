/**
 * Which model does what. Everyday turns are short and frequent, so they run
 * on the cheaper model; work where judgement shows (thinking something
 * through, writing a résumé, the nightly review, weighing jobs) runs on the
 * stronger one. Both can be changed in .env without touching the code.
 */

/** Everyday conversation: quick requests, tracking, small talk. */
export const everydayModel = () => process.env.MODEL_EVERYDAY || 'claude-sonnet-5-5';

/** Discussion mode and the work done outside the conversation. */
export const carefulModel = () => process.env.MODEL_CAREFUL || 'claude-opus-5-5';
