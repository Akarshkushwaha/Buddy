# Contributing to Buddy

Bug reports, ideas and pull requests are welcome. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Set up

You need Windows 10 or 11, Node.js 24 and Git.

```bash
git clone https://github.com/Akarshkushwaha/Recon.git
cd Recon
npm install
npm run models
npm run dev
```

To work on the interface only, `npm run preview -- --port 5181` opens it in a browser with sample data, on any system.

## Before you open a pull request

```bash
npm run typecheck
npm test
npm run test:app
```

- Keep a pull request to one change, and say what was wrong or missing before it.
- Add a test for behaviour that could break. Add a screenshot when the interface changes.
- Never commit `.env.local` or a database file.

[CLAUDE.md](CLAUDE.md) describes the layout of the code and the rules that are easy to break. It is written for people as much as for coding agents.
