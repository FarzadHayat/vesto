# Vesto

Vesto is a wardrobe you host yourself. It keeps your clothes as clean cutout photos, suggests outfits, shows them on your own photo, lets you try things on before you buy them, and plans what to pack for a trip.

It runs on your own computer or server, for one person. Your photos and data stay in one folder you control.

There is no hosted version and no shared account. You run your own copy and connect your own AI, with an API key or a subscription you already have.

![Try on: a look on the demo person, with the wardrobe rails below](docs/screenshot-try-on.webp)

| Library | Trips | Phone |
| --- | --- | --- |
| ![Library with clothes on hangers](docs/screenshot-library.webp) | ![A suitcase with a packing list](docs/screenshot-trips.webp) | ![Try on on a phone](docs/screenshot-phone.webp) |

The screenshots show the demo wardrobe. The person and the clothes are made up and AI-made.

## Quick start

### With Docker

```sh
docker compose up -d --build
```

Open <http://localhost:4780>. The first screen lets you set up your wardrobe, or look around with a demo one.

The wardrobe lives in a Docker volume called `vesto-data`. The port is published on this computer only, on purpose: see [Privacy and security](#privacy-and-security). To use another port: `VESTO_PORT=4800 docker compose up -d --build`.

### With Node

You need Node 24 or newer and pnpm 12 (`corepack enable` gives you the right one).

```sh
pnpm install
pnpm build
pnpm start
```

Open <http://127.0.0.1:4780>. The data goes to `~/.local/share/vesto`, or to the folder in `VESTO_DATA`.

To keep it running in the background on Linux, see [`examples/vesto.service`](examples/vesto.service).

## Trying things on before you buy

Open **Shop** and add something you are thinking of buying:

- **A photo or screenshot.** On a computer you can also copy a picture and paste it on the page. This works for every shop.
- **A link.** Vesto reads the name, price and pictures from the shop's page. Many large shops refuse this, and then a screenshot does the job.
- **The share button on an Android phone.** Install Vesto from the browser menu first (this needs an `https://` address). Then share a picture or link from any app and choose Vesto.

"See it on me" shows it on your photo with clothes you own. What you try on stays out of the wardrobe, the trips and the clear-out until you press **I bought it**.

## Choosing an AI

Vesto works without one: you can add clothes (cut out on your own machine), build outfits, plan trips and clear out what you do not wear. An AI adds two things:

- **Describing clothes.** Drop a photo and it fills in the name, colour, fabric and so on.
- **"See it on me".** It makes a photo of you wearing a look.

**This can cost money.** With an API key, each picture and each described item is a request billed by the service you choose, not by Vesto. With a subscription, pictures count towards your plan's limits. Check its current prices. Keep an eye on your usage page the first time.

Open Settings (the gear), then **Your AI**:

| Service | What you need |
| --- | --- |
| Google Gemini | A key from <https://aistudio.google.com/apikey>. Describing works on the free tier, where Google may use what you send. Pictures need billing. |
| OpenAI | A key from <https://platform.openai.com/settings/organization/api-keys>. The account needs API credit. A ChatGPT plan does not include it. |
| Your ChatGPT subscription | The Codex CLI, signed in. Makes pictures only. See [Using a subscription](#using-a-subscription). |
| Another program on your computer | Set `imageCommand` in `config.json`. Makes pictures only. |

Paste the key. Vesto checks it with a free call first, then saves it. You can also set `GEMINI_API_KEY` or `OPENAI_API_KEY` in the environment; those win over a saved key.

You can pick a second service. It is tried only when the first one fails, and it gets the same photos and charges you too. With no choice made, Vesto uses a service only if exactly one is ready.

### Using a subscription

A ChatGPT plan can make the pictures through the [Codex CLI](https://github.com/openai/codex), without an API key:

1. Install Codex on the machine that runs Vesto, and run `codex login`.
2. Put this in `config.json` in the data folder (`~/.local/share/vesto`), with the real path to Vesto:

   ```json
   {
     "imageCommand": {
       "label": "Codex",
       "argv": ["/path/to/vesto/examples/codex-picture", "{prompt}", "{refs}", "{output}"],
       "timeoutSeconds": 420
     }
   }
   ```

3. Restart Vesto and choose Codex in Settings. A picture takes about a minute.

This makes pictures only. To have clothing details filled in too, add a Gemini or OpenAI key as the second service. It is also used for a picture when Codex fails.

A Gemini subscription, or any other tool that can save a picture from a prompt and reference images, connects the same way: copy [`examples/codex-picture`](examples/codex-picture) and change the command in it. Only Codex has been tried. The Docker image does not contain Codex, so run Vesto with Node for this.

### What is sent, and to whom

Photos and clothes go only to the service you chose (and the second one, if it was needed). They go to nobody while no AI is chosen.

| When | What leaves your machine |
| --- | --- |
| A photo is described | That one photo, shrunk to at most 1536 px, with the phone's location and other hidden details removed, plus the list of your occasions. |
| "See it on me" | Your cutout photo, the cutouts of the pieces in the look, their names, colours and tagged sizes, and your measurements if you entered any. |
| You look up a shop's link | The shop sees a visit to that page and its pictures from the machine that runs Vesto. No photo of you and no clothes. |
| A program is set as `imageCommand` | The same pictures, as files, to that program. It also gets the server's whole environment, so use only a program you trust. |

Vesto asks both online services not to keep the request (`store: false`). Check each service's own terms.

Cutouts are made on your machine. The first photo downloads a cutout model once (176 to 973 MB, checksum verified) from the `rembg` releases on GitHub. After that it works offline. ONNX Runtime, which runs the model, normally reports usage to Microsoft; Vesto turns that off.

## Privacy and security

**One person per install, and no login.** Anyone who can open the page can see and change everything, including photos of you.

- Keep it on `localhost` (the default) or on a private network such as Tailscale.
- Or put a login proxy in front, and use the `access` setting below so that Vesto only answers requests the proxy has approved.
- Do not forward the port to the internet.

What the server does for you:

- It answers only to `localhost`, IP addresses and the host names in `allowedHosts`. This stops a web page from pointing its own name at your machine.
- It refuses changes sent from another web page.
- Data files are readable by your user only. AI keys saved from the screen go to `keys.json` (mode 0600). They can be written but never read back through the API.
- In Docker it does not run as root.

Reaching it from your phone over a private network: add the name you use to `allowedHosts` (or set `VESTO_ALLOWED_HOSTS`), and make the network, not Vesto, decide who gets in.

Behind a login proxy: the proxy must set a header that says who is logged in, and must remove that header from incoming requests. Then:

```json
{
  "access": [{ "host": "wardrobe.example.com", "header": "x-forwarded-email", "value": "you@example.com" }]
}
```

Requests to that host without the header (and value) get 403. Hosts given as an IP address skip this check, so the Vesto port itself must be reachable only by the proxy.

## Settings and config.json

Everything you change in the app (size chart, occasions, AI choice, measurements) is saved in the wardrobe.

Server options live in `config.json` in the data folder. It is optional, you edit it by hand, and the app can never write to it. A wrong file stops the server with a message saying what is wrong, so a typo cannot quietly open it up. Restart after editing.

| Key | Default | Meaning |
| --- | --- | --- |
| `allowedHosts` | `[]` | Host names to answer to besides `localhost` and IP addresses. Bare names, no `https://` or port. |
| `access` | `[]` | List of `{ host, header, value }`: for that host, requests must carry that header with that value (case does not matter). |
| `inboxDir` | `<data>/inbox` | Folder `vesto import` copies photos into. `~` works. |
| `cutoutModel` | by memory | One of `birefnet-general-lite`, `birefnet-general`, `isnet-general-use`, `u2net`. |
| `imageCommand` | `null` | A local program that makes pictures, see below. |

`cutoutModel`: the default is `birefnet-general-lite` on a machine with 12 GB or more of memory (a container's own limit counts), else `u2net`. A photo needs about 7 GB with `birefnet-general-lite`, 8 GB with `birefnet-general`, 1.5 GB with `isnet-general-use` and 1 GB with `u2net`. Sizes are 224, 973, 179 and 176 MB.

`imageCommand`:

```json
{
  "imageCommand": {
    "label": "My painter",
    "argv": ["my-painter", "--prompt", "{prompt}", "--refs", "{refs}", "--out", "{output}"],
    "timeoutSeconds": 240
  }
}
```

`my-painter` stands for any program you have. There is no shell, `argv` is a list. `{prompt}` is the text, `{refs}` a folder with the numbered reference PNGs, `{output}` a path for the result. The picture is `{output}` if it exists when the program ends, else the first image path the program prints that is not one of the references.

Environment variables:

| Variable | Meaning |
| --- | --- |
| `VESTO_DATA` | The data folder. Default `~/.local/share/vesto`. |
| `VESTO_HOST`, `VESTO_PORT` | Where to listen. Default `127.0.0.1` and `4780`. The Docker image listens on `0.0.0.0` inside the container. |
| `VESTO_ALLOWED_HOSTS` | Comma separated, added to `allowedHosts`. |
| `VESTO_INBOX` | Overrides `inboxDir`. |
| `VESTO_MODELS` | A folder of cutout models to use instead of `<data>/models`. |
| `GEMINI_API_KEY`, `OPENAI_API_KEY` | AI keys, see above. |
| `VESTO_URL` | Where the CLI finds the server. Default `http://127.0.0.1:4780`. |

## Command line

The CLI talks to the running server. From the Vesto folder:

```sh
node bin/vesto list --category tops
node bin/vesto recommend --occasion casual --limit 3
node bin/vesto audit
node bin/vesto collection show
node bin/vesto import ~/Pictures/new-clothes
node bin/vesto help
```

It reads `VESTO_DATA` and `VESTO_URL` like the server does. `import` copies photos into the inbox folder and imports them. `sync-phone` pulls recent photos from an Android phone with `adb`.

With Docker: `docker compose exec vesto node bin/vesto list`.

## HTTP API and MCP

The server has a JSON API under `/api`, the same one the app uses. `GET /llms.txt` lists the endpoints and the trips and occasions of your wardrobe. It is written for AI agents to read.

```sh
curl -s http://127.0.0.1:4780/api/items?category=tops
curl -s http://127.0.0.1:4780/api/audit
```

Scripts and curl work. Browsers on other sites cannot make changes.

For agents there is an MCP server that speaks stdio:

```json
{
  "mcpServers": {
    "vesto": {
      "command": "node",
      "args": ["/path/to/vesto/server/mcp.ts"],
      "env": { "VESTO_DATA": "/path/to/your/data" }
    }
  }
}
```

It reads the data folder directly, so the web server does not have to run. Its tools: `vesto_list_items`, `vesto_recommend_outfits`, `vesto_get_collection`, `vesto_set_collection_items`, `vesto_audit`, `vesto_get_measurements`. An agent that connects can read your measurements and change packing lists.

## Your data and backups

Everything is in the data folder:

| Path | What |
| --- | --- |
| `vesto.sqlite` | Clothes, looks, trips, settings |
| `media/` | Cutouts, thumbnails, original photos, finished look photos, your photo (`media/body/front.webp`) |
| `config.json` | Your server options, if you made one |
| `keys.json` | AI keys saved from the app |
| `models/` | The downloaded cutout model. It can be downloaded again. |
| `inbox/` | Photos waiting to be imported |

**To back up:** stop Vesto, copy the folder, start it again. Leave out `models/` to save space. The backup holds photos of you and your AI keys, so keep it private.

```sh
docker compose stop
docker compose cp vesto:/data ./vesto-backup
docker compose start
```

**To restore:** stop Vesto, put the folder back, start it. With Docker, between `stop` and `start`: `docker compose cp ./vesto-backup/. vesto:/data`. Deleting a clothing item, photo or look also deletes its picture files, so back up before you clear out.

## Adding an AI provider

One file and one line.

1. Create `server/ai/yourservice.ts` that exports a `Provider` (the interface is in `server/ai/provider.ts`, and `gemini.ts` is a complete example): `id`, `label`, `keyEnv`, `keyUrl`, `imageModels` and `textModels` (the first is the default), `checkKey`, `makeImage`, and `describe` if it can read photos.
2. Add it to the `providers` list in `server/ai/index.ts`.
3. Add tests next to `server/ai/index.test.ts`. They pass a fake `fetch`, so no test calls the real service.

The settings screen lists it from there.

## Development

```sh
pnpm install
VESTO_DATA=./tmp/data pnpm dev
```

`pnpm dev` runs the server (port 4781) and Vite (port 5180, <http://127.0.0.1:5180>). Set `VESTO_DATA` so the dev server does not touch your real wardrobe. For another host name, set `VESTO_ALLOWED_HOSTS`. `scripts/t3-dev.sh` does the same and can also share the dev server on your tailnet, see the top of that file.

```sh
pnpm lint
pnpm test
pnpm build
pnpm check:ui
```

- `pnpm test` needs the `ps` command (the tests check that no cutout worker is left behind).
- `pnpm check:ui` walks through the whole app in Chromium at three widths. Run `pnpm exec playwright install chromium` once first. It uses a stand-in for the AI and the cutout model, and needs no network.
- CI runs install, lint, test and build on every push and pull request.

The code: `server/` (Hono and `node:sqlite`), `shared/` (types and the stylist, used by both sides), `src/` (React and zustand), `demo/` (the demo wardrobe, also the test data), `bin/vesto` (the CLI).

Node runs the TypeScript directly, so only erasable syntax is allowed: no `enum`, no constructor parameter properties, and relative imports end in `.ts` or `.tsx`.

## Credits and licences

Vesto is [MIT](LICENSE) licensed.

- **Fonts:** Alegreya Sans, Marcellus and Oleo Script through `@fontsource`, under the SIL Open Font License 1.1.
- **Textures:** CC0 scans from Poly Haven and ambientCG, listed in `src/assets/textures/README.md`.
- **Demo wardrobe:** pictures made with an AI image generator, with the data released under CC0. The person does not exist. See `demo/README.md`.
- **Cutout models:** BiRefNet (MIT), IS-Net and U2-Net (Apache 2.0), downloaded from the `rembg` releases. Run with ONNX Runtime.
- Built with Hono, React, zustand, Vite, sharp and heic-decode.
