# Google session worker

The worker runs on Cloudflare Workers with a D1 database. It renews read-only YouTube access on behalf of one Google account, verified by email. MyTube stays on its existing GitHub Pages URL.

## Set up the Worker

1. In Cloudflare, create a Worker and a D1 database. Run [schema.sql](schema.sql) in the D1 console.
2. Deploy [index.js](index.js) as the Worker script. In the Worker's **Bindings**, add the D1 database with variable name `DB`.
3. In the Worker's **Variables and Secrets**, add the following settings.

| Name | Type | Value |
| --- | --- | --- |
| `APP_URL` | Text | `https://maksimshchetininhr-png.github.io/MyTube/` |
| `GOOGLE_CLIENT_ID` | Text | The existing MyTube Google OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Secret | The secret from that OAuth client |
| `GOOGLE_ALLOWED_EMAIL` | Secret | The Google account email that may use MyTube |

After deploying the settings, open the Worker's `/health` URL and confirm it returns `MyTube Google connection ready`.

## Connect Google and deploy MyTube

1. In Google Auth Platform, add the Worker URL followed by `/auth/callback` to the MyTube OAuth client's **Authorized redirect URIs**. Keep the existing JavaScript origin for the GitHub Pages build. In **Data Access**, allow `openid`, `https://www.googleapis.com/auth/userinfo.email`, and YouTube read-only access.
2. Deploy MyTube to GitHub Pages. The workflow checks the configured Worker before enabling automatic renewal. To use a different worker, set the MyTube GitHub Actions repository variable `VITE_GOOGLE_AUTH_URL` to its public URL, then deploy again.
3. Connect the allowed account on the deployed site. Reopen MyTube in the same browser and confirm the signed-in Home feed returns. Try an account outside the allowlist to verify the Worker refuses it.
4. When ready for ongoing renewal, move the Google OAuth app from **Testing** to **In production**. Testing refresh tokens for YouTube access expire after seven days. Disconnect and connect again to get a new refresh token. The Worker enforces `GOOGLE_ALLOWED_EMAIL` in both modes.

The browser stores the MyTube session on the device. Disconnect Google to remove that session and revoke Google's access grant. MyTube sessions expire after 90 days of inactivity.

On iPhone, start sign-in from the MyTube home-screen icon. If Google opens in Safari and asks you to return to MyTube, use the same icon to finish the connection.
