# Buddy

A small 3D character on the Windows desktop of one busy developer. He listens and talks, plans the day, tracks projects, takes
dictation, keeps notes, and can work in other apps. Electron, React 19, three.js, TypeScript, Tailwind 4, SQLite.

## Commands

| Command | What it does |
| --- | --- |
| `npm run models` | Downloads his voice and ears into `models/`, once |
| `npm run dev` | Runs the app with hot reload |
| `npm test` | Unit tests. One file: `npm test -- tests/planner.test.ts` |
| `npm run typecheck` | Type check |
| `npm run test:app` | Builds the app and drives the real windows, hidden, on a temporary database |
| `npm run preview -- --port 5181` | The interface in a browser, on sample data. No Electron needed |
| `npm run dist` | Builds the Windows installer into `dist/` |

Start tests through `npm test`, not `npx vitest`: VS Code's lower-case drive letter breaks Vitest (see `scripts/test.mjs`).

## Where things are

- `src/shared` holds the types, the typed list of calls between windows and main process (`api.ts`), and date helpers.
- `src/main/db` is the only code that touches SQLite. Column names equal the field names in `types.ts`.
  Change the schema by appending to `migrations` in `db/index.ts`; never edit an old step.
- `src/main/handlers.ts` answers every call that needs only data. `src/main/index.ts` adds the ones that need Electron.
- `src/main/planner.ts` decides order and times. The AI may choose the order; `pack()` always works out the times.
- `src/main/today.ts` builds everything the Today screen shows, including the one thing to do now.
- `src/main/ai` has the providers, the assistant and its tools, capture, and speech. `sarvam.ts` has Sarvam's ears, dictation and voice.
- `src/main/computer.ts` lists what the assistant may do outside Buddy. It only opens and plays things. Anything that
  sends, changes or deletes must ask the user first.
- `src/main/voice` owns what Buddy is doing (`BuddyState`): it hears, asks, answers and stops. Speech runs in a process of its own.
- `src/main/hands` lets him use other apps. The AI proposes steps; `rules.ts` alone decides which are done, asked about or refused.
- `src/main/desktop` has windows, shortcuts, dictation, activity tracking and notifications. `legs.ts` decides where he walks and climbs,
  `companion.ts` moves his window. `update.ts` updates the installed app: raise the version in
  `package.json` and push the tag `v<version>`, and `release.yml` builds and publishes it. Repeating work goes through `every.ts`, so that it ends when Buddy quits.
- `src/renderer` has two pages: `buddy.html` (him and his bubble, in `companion/`) and `index.html` (the town with sheets over it).
  His body is in `buddy/`, the town in `town/`, his microphone and speaker in `voice/`. Shared pieces are in `components/ui.tsx`,
  colours and type in `styles.css`. The light of every hour comes from `src/shared/grade.ts`.
- `src/renderer/src/buddy/model.ts` is made by `node scripts/model/buddy.mjs`. Change the script, not the file.

## Rules that are easy to break

- Days are local `YYYY-MM-DD` strings and times are `HH:MM`. Use `src/shared/time.ts`; never `toISOString()` for a day.
- Every write calls `changed(topic)`. Windows re-read by topic, so a missing topic means a stale screen.
- Everything must work without AI: planning falls back to rules, capture to `parse.ts`.
- Text can be in any Indian language. Match letters with `\p{L}\p{M}\p{N}`: without `\p{M}` vowel signs are lost, and `\b` knows only English.
- API keys stay in the main process. Window titles are stored locally and are never sent to an AI provider.
- Groq's free tier allows about 8,000 tokens a minute, so prompts must stay small.
- The yellow highlighter means "happening now" and is used for nothing else.
- `BUDDY_TEST=1` hides windows and turns off shortcuts, notifications, tracking and pasting. Always set it in automated runs,
  together with `BUDDY_DATA_DIR`, so tests never touch the real database or the user's desktop.
