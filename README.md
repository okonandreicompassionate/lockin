# Lockin PWA

## Supabase setup

1. Create a Supabase project.
2. In its SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql).
3. In Authentication settings, configure the site URL and allowed redirect URLs for your Vercel domain.
4. Copy the project URL and **publishable** key (or legacy `anon` key). Never use a `service_role` or secret key in this browser app.

The schema creates the account profiles, private user data, friend requests, and shared plans with row-level security enabled.

The app's **Account** tab provides its own sign-in and account-creation screens, backed by Supabase Auth. After signing in, tracker data syncs to the user's private `states` row; profile stats are stored in `profiles`, and shared routines in `plans`. Without an account, data stays in the current browser. Local account data is kept separately for each signed-in user on a shared device.

## Deploy to Vercel

1. Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` as Vercel environment variables for Preview and Production.
2. Import the app into Vercel. Set its Root Directory to this app's folder if it is in a monorepo.
3. Vercel runs `npm run build` and serves the generated `dist` folder. No framework preset or install-time dependencies are needed.
4. Deploy a Preview first, test sign-up, data sync, friend requests, and shared plans, then promote/merge to Production.

You can also deploy from this folder using the Vercel CLI: `npx vercel`, then `npx vercel --prod` after testing the Preview.

In this checkout, Git currently treats the parent `Downloads` directory as the repository root, and this app is not committed there. Don't connect that repository to Vercel expecting this app to deploy; first put the app in its intended Git repository, or use the Vercel CLI from this app folder.

The build requires the two Supabase environment variables and rejects non-HTTPS URLs and keys that are not publishable/legacy `anon` keys. The generated `dist/config.js` contains the public key by design; row-level security, not key secrecy, protects user data.

## Local build

In PowerShell, set the two environment variables for the current terminal session, then run `npm run build`:

```powershell
$env:SUPABASE_URL = "https://your-project.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."
npm run build
```

The generated site is in `dist`.
"# lockin" 
