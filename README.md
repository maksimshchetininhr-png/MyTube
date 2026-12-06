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

The Pages workflow includes MyTube’s public Google OAuth client ID. To use a different client, set `VITE_GOOGLE_CLIENT_ID` under **Settings → Secrets and variables → Actions → Variables**, then rerun the deployment. For a URL such as `https://maksimshchetininhr-png.github.io/MyTube/`, register `https://maksimshchetininhr-png.github.io` as the authorized JavaScript origin in Google Cloud.

## Google and YouTube

1. Enable **YouTube Data API v3** in a Google Cloud project.
2. Configure the OAuth consent screen and create a **Web application** OAuth client. If the consent screen is in testing mode, add your Google account under **Test users**.
3. Add the exact origin used to open MyTube under **Authorized JavaScript origins**. For local development, this can be `http://localhost:3000`.
4. Set `VITE_GOOGLE_CLIENT_ID` in the cloud environment or copy `.env.example` to `.env.local` and set it there. Restart the dev server or rebuild the production bundle after setting it.
5. In MyTube, select **Sign in**, then **Continue with Google**.

The client ID is public. Google prompts for the read-only YouTube scope. Home shows up to 24 recent eligible uploads from your subscriptions, ordered by publication date. MyTube displays embeddable, non-live videos longer than three minutes. It has no Shorts route, feed, or tab. External videos use YouTube's official player and depend on YouTube allowing playback on the app's origin.

The GitHub Pages app remembers a valid Google connection across reloads in the same browser tab. Deploy the [Google session worker](worker/README.md) to restore the connection on reopen and renew access automatically. The browser remembers an opaque MyTube session and the worker keeps Google's refresh token in its database.

## Media

*Big Buck Bunny* © 2008 Blender Foundation, licensed under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/). The bundled MP4 is a re-encode of the [reference copy](https://github.com/bannsec/BigBuckBunny_Dash/blob/4bf596ef19a98b0b2bf1b4e640ecdfc83a5512da/BigBuckBunny_320x180.mp4). Its poster is a frame from the film.
