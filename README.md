<h1 align="center">
  <img src="apps/desktop/resources/icon.png" alt="Gauge mascot" width="64" valign="middle">
  Gauge
</h1>

<p align="center">A floating chameleon that shows how much of your Claude Code, Codex and Antigravity limits you have used, on your PC and on your phone.</p>

## Use the widget

- **Color:** green below 50% of your fullest limit, yellow from 50%, red from 80%.
- **Camouflage:** after 3 seconds alone it fades to 15% and lets clicks through. Move the mouse to it to bring it back.
- **Click** for the overview, **drag** to move it. Each card shows its limits; **Usage & models** opens today's and the last 7 days' tokens and estimated cost, with a per-model table.
- **Tray icon:** refresh, lock position, camouflage on/off, refresh interval, start with Windows, pair phone, quit.
- **Starts by itself:** the installed app starts with Windows, hidden in the tray, so your phone stays current without opening Gauge. Click the tray icon to show the chameleon. To stop this, untick tray → **Start with Windows**.

### How fresh the numbers are

You should not need **Refresh**. Each source updates on its own:

| What | Updates |
| --- | --- |
| Claude Code and Codex tokens, Codex limits | about 1 second after the tool writes to its log |
| Claude Code limits | every minute while you use Claude Code, every 3 minutes otherwise |
| Antigravity quota | every 15 seconds while Antigravity is running |
| Everything else | on the tray's refresh interval (60 seconds by default) |
| Phone | within about 5–10 seconds of a change on the PC |

If Anthropic answers "too many requests", Gauge waits as long as it asks, and at least 5 minutes, doubling each time up to 30 minutes, and says so on the card. **Refresh** does not skip that wait, since asking again early only makes it longer.

```powershell
npm run dev
```

Build the installer (output in `apps/desktop/dist`):

```powershell
npm run build
```

## Phone app

The PC uploads summary numbers to a small relay on Vercel, and the phone reads them. No prompts, file paths or logins are uploaded. The PC has to be on, awake and signed in to Windows; otherwise the phone shows the last copy and its age.

One-time setup, from the project folder:

```powershell
npm i -g vercel@latest
```

```powershell
vercel login
```

```powershell
vercel link
```

When asked for the root directory, use `apps/web`. Then add the database (free tier) and accept its terms:

```powershell
vercel integration add upstash/upstash-kv
```

```powershell
vercel deploy --prod
```

To deploy automatically on every push to `main`, connect the repository once (Vercel's GitHub app must have access to it):

```powershell
vercel git connect
```

In the widget: **Phone**, paste the `https://…vercel.app` address, **Save**, then scan the code with your phone.

- Android (Chrome): menu, **Add to Home screen**.
- iPhone (Safari): after scanning, tap Share, then **Add to Home Screen**. The app opens already paired; nothing to paste. (If it ever asks, tap **Copy pairing code** in Safari and paste it in the app.)

Anyone who has the pairing code can see your usage numbers. **Disconnect all phones** issues a new one. In the browser the code sits after `#` in the address, which browsers never send to the server; that is how **Add to Home Screen** carries it into the installed app.

The phone app's icon is drawn in `apps/web/public/logo.svg`, and the splash screen repeats it in `apps/web/app/Splash.tsx`. After changing it, render the icons and iPhone startup images again:

```powershell
node apps/web/scripts/icons.mjs
```

iPhone keeps the startup image from the moment the app was added: remove the app from the home screen and add it again to see a new one. A new deployment shows up the second time the phone app is opened, because it opens from its saved copy first.

## Providers

Open the overview and choose **Providers** (or tray → **Providers…**). Each provider has an on/off switch and a status: Connected, Needs setup, Error, Off or Not found. Click a name for its settings. Tools found on this PC start switched on; API-key accounts and add-ons start off.

| Provider | Setup | Shows | Source |
| --- | --- | --- | --- |
| Claude Code | none | 5-hour and weekly limits, tokens, cost | `~/.claude/projects` logs; limits via the login Claude Code stored (undocumented), kept fresh as described below |
| Codex | none | 5-hour and weekly limits, tokens, cost | `~/.codex/sessions` logs, as of your last Codex turn |
| Antigravity | none | weekly quota per model group | the running Antigravity app (undocumented), read every 15 seconds; last reading when closed |
| Cursor | be signed in to Cursor | included usage, on-demand spend | Cursor's stored login and its dashboard endpoint (undocumented) |
| GitHub Copilot | pick your plan; `gh auth refresh -s user` **or** a fine-grained token with **Plan: read** | premium requests this month | GitHub billing API. Only plans you pay for yourself, not through an organization |
| Ollama | none (optional server address) | installed and loaded models | local Ollama server; it has no limits |
| OpenRouter | API key | credits used and left | `/api/v1/credits` |
| OpenAI API | admin key, optional monthly budget | spend this month | organization costs API |
| Anthropic API | admin key, optional monthly budget | spend this month | Admin cost report API |

Keys and tokens are encrypted with your Windows login and never shown again, sent to the phone, or written in plain text. The undocumented sources can change without notice; the card then shows an error and the rest of Gauge keeps working.

Claude Code's login on this PC lasts about 8 hours, and only Claude Code can renew it, the next time it runs. So that the limits stay live while you are not using Claude Code, Gauge sends Claude Code a one-word message on Haiku shortly before the login runs out. That is about once every 8 hours and costs a few tokens. The message is not saved in Claude Code's history and does not count in Gauge's totals. Gauge only reads the login; it never edits or renews it itself, Claude Code does that. To turn it off: **Providers → Claude Code → Keep limits live → Off**, or untick tray → **Renew Claude login automatically**. When it is off, the limits stop updating once the login runs out, until you use Claude Code again.

## Accounts

Claude Code, Codex and Antigravity can be used with more than one account. Gauge recognises whichever one is signed in and keeps each apart. It never holds its own logins.

- To add an account, sign in to it in the tool. It appears by itself under **Providers → the tool → Accounts**, where you can name, rename or hide it.
- The card shows the signed-in account. Other accounts are chips below it, with the **last limits seen** for them (not live).
- While Gauge has seen only one account for a tool, all usage counts under it. Once it sees a second, usage is counted per account, and what happened before Gauge started watching is shown as "Earlier, account unknown".
- Usage while signed out (for example with an API key in the environment) counts under the last account.
- Gauge can only notice a switch while it can see it. If you switch while Gauge is closed, the time of a Claude Code switch is an estimate.
- Your phone gets account names, or a masked email such as `y***@gmail.com` for unnamed ones. Full emails, logins and tokens stay on the PC, in `%APPDATA%\Gauge\accounts.json`.

## Writing an add-on

Any `.mjs` file in the add-ons folder (tray → **Open add-ons folder**, which is `%APPDATA%\Gauge\providers`) becomes a provider. Start from `example-provider.mjs` there:

```js
export default {
  name: 'My tool',
  settings: [{ key: 'apiKey', label: 'API key', secret: true }],
  async collect({ settings, previous }) {
    return {
      limits: [{ label: 'Monthly', usedPercent: 42, resetsAt: Date.now() + 86400000 }],
      items: [{ label: 'Requests used', value: '42 of 100' }]
    }
  }
}
```

- A new file is **off**, and Gauge does not run it, even to read its name, until you switch it on. Only switch on files you wrote or trust: an add-on can do anything a program on your PC can.
- Each refresh runs it in a separate process, stopped after 15 seconds. A crash, hang or wrong-shaped result only shows an error on its own card.
- Return `{ status: 'needs-setup', note: '…' }` to ask for setup. Optional fields: `plan`, `note`, `limits`, `items` (up to 12).
- Changes to the folder are picked up within about 10 seconds.

Costs are estimates at API list prices (`apps/desktop/src/main/pricing.json`), not what your plan charges. A `+` means some tokens came from a model with no listed price.

## Check the data without the widget

```powershell
npm run snapshot
```
