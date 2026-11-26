# Deployment: MongoDB Atlas + Vercel

Everything here uses free tiers. Free-tier limits and menu names change, so check the current Atlas and Vercel pages before presenting.

## 1. MongoDB Atlas (free M0 cluster)

1. Sign up at https://www.mongodb.com/cloud/atlas and create a project.
2. Create a cluster and choose the free **M0** tier. Pick a region near you.
3. **Database Access**: add a database user with a strong, unique password. Prefer a password with only letters and digits. If it contains characters such as `@`, `:`, `/` or `#`, URL-encode them in the connection string.
4. **Network Access**: add the IP address `0.0.0.0/0` (allow access from anywhere). Vercel functions use changing IP addresses, so a fixed allow-list does not work. This is acceptable for a demo only because the database password is strong. Do not store anything real here.
5. **Connect** > **Drivers** > Node.js: copy the connection string. It looks like:

   ```
   mongodb+srv://<user>:<password>@<cluster>.mongodb.net/?retryWrites=true&w=majority
   ```

6. Insert a database name before the `?`, and replace `<user>` and `<password>`:

   ```
   mongodb+srv://myuser:mypassword@cluster0.abcde.mongodb.net/voting?retryWrites=true&w=majority
   ```

   Without a database name MongoDB uses `test`. The app creates its collections and indexes by itself on first start.

## 2. Check it locally first

```
cp .env.example .env      # then fill in MONGODB_URI, ADMIN_PASSWORD, JWT_SECRET
npm install
npm run dev
```

The terminal should print `MongoDB connected, indexes ready`. If it prints `MongoDB connection failed`, fix that before deploying (see the troubleshooting table in the README).

Generate a `JWT_SECRET`:

```
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## 3. Push to GitHub

1. Check that `.env` is not tracked: `git status` must not list it. `.gitignore` already excludes it; only `.env.example` is committed.
2. Commit and push the project to a GitHub repository.

## 4. Deploy on Vercel

1. Sign in at https://vercel.com with GitHub and choose **Add New** > **Project**. Import the repository.
2. Leave the project root as the repository root. The framework preset should be detected as **Vite**. The build command (`npm run build`) and output folder (`dist`) are already set in `vercel.json`.
3. Under **Environment Variables**, add these for Production (and Preview if you use it):

   | Name | Value |
   |---|---|
   | `MONGODB_URI` | the connection string from step 1.6 |
   | `ADMIN_PASSWORD` | a strong password you will type to log in |
   | `JWT_SECRET` | the long random string from step 2 |
   | `DIFFICULTY` | `2` |
   | `DEMO_MODE` | `true` for the presentation, `false` otherwise |

4. Click **Deploy**.
5. After any later change to environment variables, redeploy (**Deployments** > the latest deployment > **Redeploy**). Running instances keep the old values until then.

How it fits together: `api/index.js` exports the Express app as one serverless function. The rewrite in `vercel.json` sends `/api/*` to it and sends every other path to `index.html`, so links such as `/admin` and `/elections/<id>` work when opened directly or refreshed.

## 5. Check the live site

Replace `YOUR-APP` with your Vercel domain.

1. API reachable and connected to the database:

   ```
   curl https://YOUR-APP.vercel.app/api/elections
   ```

   Expected: `{"elections":[],"demoMode":true}`. A `500` with `Internal server error` usually means a bad `MONGODB_URI` or Atlas network access; open **Logs** in the Vercel project for the real error.

2. Open `https://YOUR-APP.vercel.app/admin` directly. The login form should load, not a 404.
3. Log in with `ADMIN_PASSWORD`.
4. Run the full demo script (README section 17) on the live URL, in a normal and a private window.
5. Open an election page, refresh the browser, and confirm it still loads.

## 6. Before presenting

- The first request after a quiet period can be slower while the function and database connection wake up. Open the site a minute before you start.
- Use a strong `ADMIN_PASSWORD`. There is no login rate limit; this is a demo.
- Keep `DEMO_MODE=true` only for the demo, because it exposes the tamper control to the logged-in admin.
- Create the demo election ahead of time if you want a backup, and keep its voter codes in a text file.
- Say the limitations out loud: the ledger is centralized, the server sees each vote as it is cast, and live results are public (README section 18).
- After the presentation, delete the demo elections from the admin page, or delete the Atlas cluster and the Vercel project.
