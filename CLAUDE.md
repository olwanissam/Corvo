# Working on Corvo

- **Release notes.** Every change that someone using Corvo would notice (a feature, an improvement, a bug fix) gets an entry at the top of `RELEASES` in `src/core/releases.ts`, in the same commit. Write it in the user's words, not the code's, and mark each line `new`, `improved` or `fixed`. Changes made together share one entry. Refactors and other changes nobody would notice get none.
- **README.** `README.md` describes the architecture and how the project came to be. Keep both up to date when a change alters either.
- **Secrets.** Never read `.env`. The names of the settings are in `.env.example`.
- **Data.** `data/` holds the user's own data and is not in git. Test against a copy of the app with an empty `data/` folder, not against the live one.
- **Cost.** The model is sent the whole conversation every time and re-reads what it saw in the last hour from a cache, so three things must hold in `server/mind.ts`: nothing already sent is ever edited (the system prompt, the tool list, earlier messages), the model and the effort level stay fixed for the life of a conversation, and anything bulky (a résumé, a long file, web pages) is handled in a request of its own or a stretch at a time rather than added to the conversation. Every request is logged through `spent()` in `server/usage.ts`; a new kind of request must call it. See "What it costs" in the README.
- **Checks.** `npm run build` type-checks and builds the page. The server runs its TypeScript directly with Node 22, so server code must avoid enums and parameter properties.
