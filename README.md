# Lockin PWA

## Database and custom accounts

Lockin uses its own username-and-password authentication on Vercel Functions. Passwords are hashed on the server, sessions use random `HttpOnly` cookies, and user data is accessed only through authenticated API routes. Supabase is used only as the PostgreSQL database; the app does not use Supabase Auth or expose database credentials in the browser.

The Account tab includes five appearance themes (Sage, Ocean, Lavender, Rose, and Midnight). Your selection is saved locally on the device.

1. In Supabase SQL Editor, run [`supabase/schema.sql`](./supabase/schema.sql) if the app tables do not exist yet.
2. Run [`supabase/custom-auth-migration.sql`](./supabase/custom-auth-migration.sql). It creates the custom account/session tables, updates the app table references, disables the old Supabase Auth profile trigger, and copies existing UUIDs and bcrypt password hashes where available. Existing bcrypt accounts can sign in with their existing username and password; their password hash is upgraded to scrypt after successful sign-in. Accounts without a supported hash (or with legacy passwords longer than 72 bytes) need manual account recovery.
3. In Vercel **Project → Settings → Environment Variables**, set `DATABASE_URL` for Preview and Production to the Supabase PostgreSQL connection string. Keep it server-only as a Secret; never add a `NEXT_PUBLIC_` prefix. Use the Supabase connection pooler URL for Vercel Functions.
4. Redeploy. The static build does not need database credentials; Vercel Functions need `DATABASE_URL` at runtime.

There is no email address, email verification, or self-service password reset. Users sign in with their unique username and password. Lost passwords require an administrator to reset the account securely.

## Deploy to Vercel

1. Import the app into Vercel. Set its Root Directory to this app's folder if it is in a monorepo.
2. Vercel runs `npm run build`, serves the generated `dist` folder, and deploys the Node.js functions in `api/`.
3. Add `DATABASE_URL` as a server-side Secret in Preview and Production, then deploy a Preview and test registration, sign-in, save/sync, friends, and sharing before promoting to Production.

You can also deploy from this folder using the Vercel CLI: `npx vercel`, then `npx vercel --prod` after testing the Preview.

## Local development

Set `DATABASE_URL` in the current PowerShell session, then run `npx vercel dev` so the static app and API functions run together:

```powershell
$env:DATABASE_URL = "postgresql://..."
npx vercel dev
```

Keep the connection string private. The Vercel Functions never send it to the browser.
