# Оюунбатын төрсөн өдрийн карт

A signable 3D pop-up birthday card (Mongolian). Static page + one Vercel function (`api/card.js`) that stores notes in Upstash Redis.

## Deploy on Vercel
1. Import this repo in Vercel (Framework preset: Other, no build command).
2. Project → Storage → connect a Redis database (free). It adds `REDIS_URL` (Upstash REST vars `KV_REST_API_URL`/`KV_REST_API_TOKEN` also work).
3. Project → Settings → Environment Variables → add `OWNER_KEY` = a long secret of your own.
4. Redeploy.

Share the plain link with signers. Open `https://<your-site>/?key=<OWNER_KEY>` once yourself to get owner rights (delete any note, change the design).
