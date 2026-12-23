# Setting it up

You need a computer with [Node.js](https://nodejs.org) 22 or later, and accounts with Google, Cloudflare and the [Claude Console](https://platform.claude.com). Website menus change, so a button may have a slightly different name.

## 1. Make it yours

```
git clone <this repo's address>
cd wall-screen
npm install
```

Open `public/config.js` and set your city and time zone, the hours it should go dark, and your categories. Nothing secret goes in this file.

## 2. Put it on Cloudflare

```
npx wrangler login
npm run deploy
```

The first deploy creates the storage and prints your address, such as `https://wall-screen.yourname.workers.dev`. Open it and you'll see a list of what is still to set. That's expected.

The deploy also writes a storage id into `wrangler.jsonc`. It isn't a secret, but leave it out if you share your copy.

## 3. Let it reach your calendar

In the [Google Cloud console](https://console.cloud.google.com):

1. Create a project, then find **Google Calendar API** and turn it on.
2. Open **Google Auth Platform** and fill in the app name and your email. Choose **External**.
3. Under **Audience**, press **Publish app**. If you leave it in Testing, Google signs you out every seven days.
4. Under **Clients**, create a client of type **Web application**. Add this redirect address, with your own address in front:
   `https://wall-screen.yourname.workers.dev/auth/callback`
5. Keep the page open. You need the client ID and client secret next.

## 4. Get a Claude key

In the [Claude Console](https://platform.claude.com), add a little credit, set a monthly spend limit, and create an API key.

## 5. Store the secrets

Each command asks for a value. Paste it there, never into a file.

```
npx wrangler secret put OWNER_EMAIL
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
npx wrangler secret put CLAUDE_KEY
```

`OWNER_EMAIL` is the Google address that may sign in. Everyone else is turned away.

The last one signs your cookies and encrypts your Google token. This makes a random one and stores it without showing it:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))" | npx wrangler secret put SESSION_KEY
```

## 6. Open it on the tablet

1. Open your address in Safari, press **Share**, then **Add to Home Screen**.
2. Open it from the Home Screen and sign in. Google warns that the app isn't verified, because it's your own. Choose **Advanced**, then continue, and tick the calendar box.
3. Allow the microphone.
4. In the iPad's settings, set **Display & Brightness > Auto-Lock** to **Never**, and keep it plugged in.

Say "Hey Claude, what's left today?"

To choose another voice, go to `/voices` on your address.

## If something goes wrong

| You see | Try |
|---|---|
| "Nearly ready. Still to set: ..." | That secret is missing, or `SESSION_KEY` is under 32 characters |
| Google says `redirect_uri_mismatch` | The redirect address must match yours exactly, ending in `/auth/callback` |
| "This screen belongs to someone else" | You signed in with an address other than `OWNER_EMAIL` |
| "Google Calendar needs you to sign in again" every week | Publish the Google app (step 3.3) |
| "Claude didn't answer" | Check the key and the credit in the Claude Console |
| It stops talking or hearing late in the day | Cloudflare's free daily AI allowance has run out. It resets at midnight UTC |

**Lost the tablet?** Store a new `SESSION_KEY` with the command in step 5. Every signed-in device is locked out at once. Then remove the app's access in your [Google account](https://myaccount.google.com/connections).

**To remove everything:** run `npx wrangler delete`, delete the storage in the Cloudflare dashboard, remove the app in your Google account, and delete the Claude key.
