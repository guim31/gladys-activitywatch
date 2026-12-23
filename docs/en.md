# ActivityWatch

Your computers in Gladys, from [ActivityWatch](https://activitywatch.net),
the free and open-source time tracker that runs on your computer: whether
someone is at the keyboard, the application in the foreground, the active
time of the day and the time spent in one of your categories. With scene
triggers when you leave or come back to a computer, a scene action and a
dashboard widget.

## What you get

One device per computer the ActivityWatch server knows (named after its host
name, `desk-pc`), with these features:

- **At the keyboard**: 1 while the computer is in use, 0 when nobody touched
  the keyboard or the mouse for a while (3 minutes by default in
  ActivityWatch), or when the computer is off or asleep (no recent data);
- **Foreground application** (`firefox`, `Code`…, `None` when the computer
  is off);
- **Active time today** (minutes at the keyboard, since midnight in the time
  zone of Gladys);
- **Window title**: only if you turn on **Publish the window title** (off by
  default: a title can show a document, a web page or a message);
- **Time in Work today** (for a category named `Work`): only if you choose a
  **Category to follow**; it counts the category and its subcategories.

The figures come from the ActivityWatch watchers (`aw-watcher-afk` and
`aw-watcher-window`, or their Wayland equivalents): the integration only
reads them.

## Before you start

ActivityWatch only listens on the computer itself (`127.0.0.1`). To let
Gladys read it, on each computer:

1. Quit ActivityWatch.
2. Open the configuration file of its server, `config.toml` (create it if it
   does not exist):
   - Linux: `~/.config/activitywatch/aw-server-rust/config.toml`;
   - Windows: `%LOCALAPPDATA%\activitywatch\aw-server-rust\config.toml`;
   - macOS: `~/Library/Application Support/activitywatch/aw-server-rust/config.toml`.
3. Add these lines, then start ActivityWatch again:

   ```toml
   address = "0.0.0.0"
   port = 5600

   [auth]
   api_key = "choose-a-long-random-key"
   ```

4. Allow the TCP port 5600 in the firewall of the computer, ideally from the
   address of Gladys only.

The `[auth]` part is optional (ActivityWatch 0.14 or later), but recommended:
without it, anyone on your network can read your activity. Give the same key
to every computer. The older Python server (`aw-server`) uses
`aw-server/aw-server.toml` with `host = "0.0.0.0"` under `[server]`, without
a key.

## Configuration

1. Open the **Configuration** tab of the integration.
2. **Server addresses**: the address of each computer running ActivityWatch,
   separated by commas (`192.168.1.30, 192.168.1.31`). The port is 5600 by
   default; `http://192.168.1.30:5600` works as well.
3. **API key (optional)**: the `api_key` of the `[auth]` part, if you set
   one.
4. Options: the **category to follow** (as named in the ActivityWatch web UI,
   `Work` or `Work > Programming`), **Publish the window title**, the
   **refresh interval** (30 seconds by default, 10 seconds to 1 minute), the
   **language of the texts** (feature names, set when the device is added,
   and messages).
5. Save, then add the computers from the **Discovery** tab.

The **Test the connection** action reads the servers at once and lists the
computers found. The categories are those saved in the ActivityWatch web UI
(**Settings → Categories**): if they were never saved, save them once there.

## Scenes

Triggers, in the **Integrations** category of the scene editor (Gladys 5.1
or later), for one computer or all of them:

- **Back at the computer**: a computer is used again after a break, or
  turned on. Variables: computer, minutes away, application.
- **Away from the computer**: a computer has had no input for a while, or is
  off. Variables: computer, minutes of the session, active minutes today,
  turned off.

Action:

- **Read the computer activity**: whether a computer (or any of them) is in
  use, its application and its active time today, as a sentence for a message
  or a voice announcement ("desk-pc in use (firefox), 2 h 10 active today"),
  with the figures as variables for the next actions.

A threshold ("more than 3 hours of screen today") is a scene condition on the
**Active time today** feature.

## Dashboard

The **Computers** widget shows the active time today, the time in the chosen
category, a bar chart of the last 7 days and one line per computer (in use
with its application, away, off). It shows all the computers or the one you
choose, and the category, the chart and the application can be hidden in the
widget settings.

## Limits

- Read-only: the integration never writes to ActivityWatch.
- "Today" starts at midnight in the time zone of Gladys, not at the "start
  of day" offset of the ActivityWatch web UI (4 a.m. by default): the times
  can differ from the web UI early in the morning.
- The active time is the time at the keyboard (AFK watcher); the category
  time counts the windows during that time, as the web UI does.
- An ActivityWatch server usually runs on the computer it watches: when it
  stops answering after it answered once, its computers are shown away, not
  in error. A server that never answered is an error.
- Each reading is one request per server, one per watcher of a computer in
  use, and today's totals once a minute at most: light for the server.
- Tested against a real ActivityWatch server (aw-server-rust 0.14.5) with
  events written as the watchers do, not yet on many desktops: **feedback
  welcome**.

## Troubleshooting

- **No answer**: ActivityWatch listens on `127.0.0.1` only (see "Before you
  start"), the firewall blocks the port 5600, or the computer is off.
- **API key refused**: copy the `api_key` of the `[auth]` part again; it must
  be the same on every server.
- **This address does not answer like ActivityWatch**: check the address and
  the port.
- **No computer found**: the watchers are not running on that computer (the
  ActivityWatch tray icon starts them).
- The logs of the integration (Integrations → ActivityWatch → Logs) say more;
  `LOG_LEVEL=debug` shows every reading.

## Feedback

Feedback welcome: open an issue on
<https://github.com/guim31/gladys-activitywatch/issues> or write on the Gladys
forum.
