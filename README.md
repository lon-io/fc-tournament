# FC Tournament

A league and knockout app for FC game nights. Static frontend on GitHub Pages, Supabase for accounts, data and live updates.

## What it does

- **1v1 league:** everyone plays everyone, 1–4 times (round robin).
- **Rotating 2v2 league:** each round gets random new pairs. Players with the fewest games play first, so sit-outs rotate when the player count is not a multiple of 4. The app avoids repeat partners, then repeat opponents. The table ranks players, not pairs.
- **Live table:** points, wins, draws, losses, goals and goal difference. Win/draw/loss points are configurable. Ties break on goal difference, then goals scored, then wins.
- **End of league:** the owner chooses **Start knockout** with the top 2/4/8/16 players, or **Finish without knockout**.
  - 1v1 knockout: seed 1 plays the lowest seed, and so on.
  - 2v2 knockout: balanced fixed teams (1st + last qualifier, 2nd + second-last, …).
  - A knockout draw needs a penalty score. Winners advance to the next round on their own.
- **Sharing:** anyone with the tournament link can view it live, with no login. People who open the invite link and log in can add players and enter results. Only the owner can change rules, end the league or delete the tournament.
- **Score PIN:** the owner can set a PIN in **Settings**. Anyone with the tournament link and the PIN can enter scores with no account. PIN users cannot add players, create rounds or change the tournament. 10 wrong PINs in 10 minutes lock PIN entry for 10 minutes. Changing or turning off the PIN locks every device that used the old one.
- You can switch between 1v1 and 2v2 in **Settings** until the league starts.

## Set up Supabase (once)

1. Create a free project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run each file in [`supabase/migrations`](supabase/migrations) in order (`0001_…`, then `0002_…`). Run only the files you have not run before.
3. **Authentication → URL Configuration:** set **Site URL** to your Pages URL, e.g. `https://<user>.github.io/<repo>/`. Add `http://localhost:5173/` to **Redirect URLs** for local work.
4. Optional, for a friends-only app: **Authentication → Providers → Email → Confirm email** off, so sign-up logs people in at once. Supabase's built-in email sender is rate-limited.
5. **Project Settings → API:** copy the **Project URL** and the **anon public** key.

## Run locally

```bash
cp .env.example .env.local   # then paste the URL and anon key
npm install
npm run dev                  # http://localhost:5173
npm test                     # fixture, table and knockout logic
npm run check:access         # database access rules; local Supabase only, Node 22+
```

To work with no cloud project, run a local Supabase in Docker. It applies the migration for you:

```bash
npx supabase start           # prints API_URL and ANON_KEY for .env.local
npx supabase stop
```

## Deploy to GitHub Pages

1. Push this folder to a GitHub repository (branch `main`).
2. **Settings → Pages → Build and deployment → Source:** GitHub Actions.
3. **Settings → Secrets and variables → Actions → Variables:** add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
4. Push to `main` (or run the workflow by hand). The site appears at `https://<user>.github.io/<repo>/`.

The app uses hash routes (`/#/t/<id>`) because GitHub Pages cannot rewrite paths to `index.html`.

## Code map

| Path | Purpose |
| --- | --- |
| `src/lib/league.ts` | 1v1 round robin and the league table |
| `src/lib/pairing.ts` | Next round for rotating 2v2 |
| `src/lib/knockout.ts` | Seeding, bracket progress, champion |
| `src/lib/api.ts` | Supabase reads and writes |
| `src/pages/TournamentPage.tsx` | Table, matches, knockout, players and settings tabs |
| `supabase/migrations/0001_init.sql` | Tables, row level security, invite RPC, realtime |
