# Lijstjes

A small offline-first lists and tasks app (Dutch UI): lists with items, and todo lists with tasks planned per day. It runs as a PWA and as an Android app, and syncs through Supabase.

**Stack:** Vue 3 (Composition API), TypeScript (strict), Vite, Tailwind, Supabase, Capacitor (Android), Vitest.

```bash
npm ci          # install exactly what the lockfile says
npm run dev     # dev server
npm test        # unit tests (vitest)
npm run build   # typecheck + production build
```

Working rules, architecture and the project layout are in [AGENTS.md](AGENTS.md) (Dutch). Release notes are in [CHANGELOG.md](CHANGELOG.md).
