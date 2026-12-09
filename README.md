# MyTube

A responsive viewer for full-length videos. The guest catalog includes a locally playable copy of *Big Buck Bunny*. Watch later and recently opened videos are stored in the browser.

## Development

Use Node.js 24 and run these commands from the MyTube checkout:

```sh
npm ci
npm test
npm run dev -- --port 3000
```

Open the development server and choose **Watch now** to check local playback. Run `npm run build` for the production bundle in `dist/`.

## GitHub Pages

In the repository, open **Settings → Pages** and choose **GitHub Actions** as the source. Push to `main` or run **Deploy MyTube to GitHub Pages** from **Actions**. Open the published URL shown in the workflow summary. On iPhone, use Safari’s **Share → Add to Home Screen**. On Android, use Chrome’s **Add to home screen**.

The Pages workflow uses the [Google session worker](worker/README.md) to sign in and renew access. Set `VITE_GOOGLE_AUTH_URL` under **Settings → Secrets and variables → Actions → Variables** to deploy against a different worker.

## Open YouTube links

Paste a YouTube video link into MyTube’s search bar and submit it. Eligible videos open in MyTube’s player.

On iPhone, a Share Sheet shortcut can open the same video in the browser. In **Shortcuts**, create **Open in MyTube**, enable **Show in Share Sheet**, and accept **URLs** and **Safari Web Pages**. Add **Get URLs from Input**, **Get Item from List** set to **First Item**, then **URL Encode**. Add an **Open URLs** action with `https://maksimshchetininhr-png.github.io/MyTube/?url=` followed by the URL Encode result as a variable. Use **Share → Open in MyTube** on a YouTube link, or copy and paste it into the home-screen app to use your saved session there.

## Browser-only sign-in for local development

1. Enable **YouTube Data API v3** in a Google Cloud project.
2. Configure the OAuth consent screen and create a **Web application** OAuth client. If the consent screen is in testing mode, add your Google account under **Test users**.
3. Add the exact origin used to open MyTube under **Authorized JavaScript origins**. For local development, this can be `http://localhost:3000`.
4. Set `VITE_GOOGLE_CLIENT_ID` in the cloud environment or copy `.env.example` to `.env.local` and set it there. Restart the dev server or rebuild the production bundle after setting it.
5. In MyTube, select **Sign in**, then **Continue with Google**.

The client ID is public. Google prompts for the read-only YouTube scope. Home shows up to 24 recent eligible uploads from your subscriptions, ordered by publication date. MyTube displays embeddable, non-live videos longer than three minutes. It has no Shorts route, feed, or tab. External videos use YouTube's official player and depend on YouTube allowing playback on the app's origin.

On GitHub Pages, the browser remembers an opaque MyTube session so it can restore the connection on reopen. The Worker keeps Google's refresh token in its database and renews access automatically.

## Media

*Big Buck Bunny* © 2008 Blender Foundation, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The bundled MP4 is a re-encode of the [reference copy](https://github.com/bannsec/BigBuckBunny_Dash/blob/4bf596ef19a98b0b2bf1b4e640ecdfc83a5512da/BigBuckBunny_320x180.mp4). Its poster is a frame from the film.
