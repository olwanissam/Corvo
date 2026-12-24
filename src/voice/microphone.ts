/**
 * Called just before the speech recogniser is started. A phone gives its
 * microphone to one listener at a time, so whatever else holds it, or would
 * keep the page from being given it, lets go here.
 */
export const beforeListening = new Set<() => void>();
