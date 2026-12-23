# ActivityWatch for Gladys Assistant

An external integration for [Gladys Assistant](https://gladysassistant.com)
that brings [ActivityWatch](https://activitywatch.net), the free and
open-source time tracker, into your home automation: who is at which
computer, what runs in the foreground, how long each computer was used today.

## Features

- One device per computer an ActivityWatch server reports, with:
  - **At the keyboard** (presence sensor): in use, or away after a while
    without input (3 minutes by default in ActivityWatch), or off;
  - **Foreground application**;
  - **Active time today**, in minutes, from midnight in the time zone of
    Gladys;
  - optional: the **window title** (off by default, privacy) and the **time in
    a category** of the ActivityWatch web UI, with its subcategories.
- Several servers in one installation (ActivityWatch usually runs one per
  computer), with the optional API key of ActivityWatch 0.14.
- Scene triggers **Back at the computer** and **Away from the computer**, for
  one computer or all; scene action **Read the computer activity**.
- Dashboard widget **Computers**: active time today, the chosen category, the
  last 7 days, one line per computer.
- English, French, German and Spanish.

## Requirements

- Gladys Assistant 5.1 or later (scene triggers, scene actions and widgets).
- ActivityWatch on each computer, its server (`aw-server-rust`) listening on
  the network: `address = "0.0.0.0"` in its `config.toml`, port 5600 open to
  Gladys. An `api_key` under `[auth]` is recommended. See
  [`docs/en.md`](docs/en.md).

## Installation

1. In Gladys, open **Integrations** → **Install from GitHub** and enter the
   address of this repository: `https://github.com/guim31/gladys-activitywatch`
   (or install **ActivityWatch** from the catalog once it is listed).
2. In **Configuration**, enter the address of each ActivityWatch server
   (`192.168.1.30, 192.168.1.31`) and the API key if you set one. Save, then
   click **Test the connection**.
3. Open the **Discover** tab and add the computers.

The user guide is in [`docs/en.md`](docs/en.md) (also in
[French](docs/fr.md), [German](docs/de.md) and [Spanish](docs/es.md)); Gladys
links it from the Configuration screen.

## How it works

The integration reads the REST API of each server (`/api/0`) every 10 to 60
seconds: the bucket list (`buckets/`, the host and the end of the last event
of each watcher), the last event of the AFK and window watchers of a computer
in use (`buckets/<id>/events?limit=1`), and once a minute at most today's
totals through the query API (`query/`, the same query language as the web
UI: time not AFK, and window time during it per category). The categories
come from the settings of the web UI (`settings/classes`). It publishes only
the values that changed, remembers the last presence of each computer under
`/data` (a restart neither repeats nor misses a scene event) and never writes
to ActivityWatch.

A server that stops answering after it answered once is a computer turned
off: its computers turn away, without an error in Gladys.

## Checked on a real ActivityWatch, and what was not

- Checked: the client, the error cases (closed port, wrong path, API key
  refused and accepted) and the whole integration through the SDK's fake
  Gladys, in the locked-down container of the Gladys sandbox, against the
  official `aw-server-rust` 0.14.5 binary (from the ActivityWatch release) in
  Docker, fed with events written as the watchers write them (bucket
  creation, heartbeats, past events across midnight). `scripts/live-check.mjs`
  replays it; the test fixtures are those answers.
- Not checked: real watchers on a desktop, the older Python `aw-server`, and a
  real Gladys instance. Feedback welcome.

## Limitations

- Read-only. The day starts at midnight in the time zone of Gladys, not at
  the "start of day" offset of the web UI.
- One category followed; the same API key for every server.
- ActivityWatch serves plain HTTP: keep it on the local network.

## Development

```bash
npm ci
npm run format:check && npm run lint && npm test
npx -y github:GladysAssistant/integration-store --skip-image-check .
AW_URL=http://<throwaway aw-server>:5600 TZ=Europe/Paris node scripts/live-check.mjs
```

See [`CLAUDE.md`](CLAUDE.md) for the architecture and the rules of the
repository.

## Credits

- [ActivityWatch](https://github.com/ActivityWatch/activitywatch) by Erik
  Bjäreholt, Johan Bjäreholt and contributors (MPL-2.0): the server, its API
  and its query language. No ActivityWatch code is included here.
- Built on the Gladys
  [integration SDK](https://github.com/GladysAssistant/integration-sdk-js) and
  [template](https://github.com/GladysAssistant/integration-template-js).

## Disclaimer

Not affiliated with ActivityWatch. The ActivityWatch name and logo belong to
their authors; the cover uses the official logo
([ActivityWatch/media](https://github.com/ActivityWatch/media), MPL-2.0) to
name the service.

## License

[Apache-2.0](LICENSE).
