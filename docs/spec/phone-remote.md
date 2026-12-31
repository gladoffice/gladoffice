<!-- SPDX-License-Identifier: Apache-2.0 -->

# Phone remote for a slide show

In the desktop app, a phone on the same network drives a slide show from its browser, with no app
and no account (decision 2026-12-31). The desktop app serves the phone's page itself; nothing goes
to any outside server. A browser cannot listen for a phone, so the web app has no such button. The
CLI and MCP have no part in it either: they run no show.

Size budget of the first version: about 750 source lines without tests, no new dependency.

## What the user does

- Presenter view's toolbar (editors/presentation.md) has a **Phone remote** button, in the desktop
  app only. It opens a panel in the presenter window, not modal, so the show goes on under it.
- The panel shows a QR code and the same address written out. The phone's camera or browser opens
  it. The first phone that opens it becomes the remote: the code goes away and the panel says
  "Phone connected".
- The phone shows the number of the slide, the time the talk has taken, the time of day and the
  speaker notes (a timed slide's notes with their times too), and three buttons: Previous, Black
  screen and Next. They do what the presenter window's buttons do; after a black or white screen,
  Previous and Next first bring the slide back, as a key or the wheel does. The page is in the app's language
  and follows the phone's light or dark theme.
- **New code** ends the present remote and shows another code: for another phone, or when the
  phone's browser lost its place. With several networks (Wi-Fi and cable, a virtual machine's) the
  panel lists this computer's addresses; choosing one makes a new code for it.
- **The end.** Closing the panel, the presenter window or the show, reloading or closing the app's
  window: each stops the server at once, and the phone says that the remote has ended. Esc with the
  focus in the panel closes the panel, not the show.
- A phone that sleeps or loses the network says so and comes back by itself; its buttons wait until
  it shows the present slide again. The browser gives a
  plain HTTP page no wake lock, so the phone's own screen timeout applies.

What the panel says besides:

- "Anyone who can watch this network can read your notes, so use one you trust." The connection is
  plain HTTP: no certificate can be had for a local address that a phone would accept.
- "If the phone cannot connect, allow GladOffice when the system's firewall asks, or in its
  settings." Windows asks at the first start ("Allow public and private networks to access this
  app?"), and Cancel there keeps blocking until it is changed in Windows Security; macOS asks only
  when its firewall is on; Linux firewalls (ufw, firewalld) ask nothing and block, and the port is
  another one each time. Some guest networks keep their devices apart: then a phone's own hotspot
  works.
- With Work fully offline on, "Work fully offline is on in Settings. Turn it off to use a phone as
  the remote."; with no network, "This computer is on no network that a phone can reach."

## Security

What is protected: the show, the speaker notes, and the computer behind them. Who may attack:
anyone on the same network, and any web page open on this computer or on the phone.

1. **It listens only while the panel is open.** The server lives in Electron's main process
   (`electron/phone-remote.ts`, Node's `http`, no Electron import). It starts only while the
   presenter window is open and within five seconds of a press in it (click, tap, Enter or Space).
   It stops with the panel; a page load, the end of the page's process and the closing of the
   presenter or main window stop it in the main process too, whatever the page does.
2. **One address, one port.** It listens on the one IPv4 address the panel shows, never on every
   interface, on a port the system chooses. Loopback and link-local addresses are not offered.
3. **A token for each start.** 26 characters from 32 (130 bits, `crypto.randomBytes`), the first
   part of every path: `http://<address>:<port>/<token>`. It is in the path and not in the
   fragment, so that the page itself is refused without it. Every request without it gets the same
   short 403. The comparison takes constant time (`timingSafeEqual` over SHA-256 digests).
4. **Wrong tokens are limited**: after ten in a minute an address is refused (429) for the rest of
   that minute, the right token included. The list of addresses is bounded.
5. **One phone.** The first `join` with the token gets a key of its own (256 bits) in a cookie
   (`HttpOnly`, `SameSite=Strict`, only for the token's path); from then on the token alone opens
   nothing but the empty page, so a photo of the code on the projector is of no use once the
   presenter's phone is in. Another browser is told that another phone is the remote. Tabs of the
   same browser share the key.
6. **Host and Origin.** `Host` must be exactly the address and port (DNS rebinding); `Origin`, when
   sent, must be the server's own, and every POST must send it (other sites, other ports of this
   computer). No CORS header is ever sent.
7. **Fixed requests.** `GET /<token>` (the page), `GET /<token>/events` (the show, as server-sent
   events), `POST /<token>/join`, `/next`, `/back` and `/black`. No request has a body: one that
   announces a body is refused unread. Anything else is 404 or 405. Nothing a phone sends reaches
   the page but one of three words.
8. **What a phone can read**: the slide's number as a line of text, the notes of the slide on show,
   the two times, whether the screen is black, and the page's own words. Never the file, its name,
   its pictures or another slide.
9. **The page** is one static file of ours, the same for everyone (`electron/phone-remote-page.ts`),
   with no words in it: words, notes and times arrive as JSON and are put in as text
   (`textContent`), never as markup. Its CSP allows its own script and style by hash,
   connections to the server itself and an empty icon, and nothing else; it cannot be framed, is
   never stored, and makes no request but to the server.
10. **Slow and many clients**: headers must arrive within five seconds and 8 KB, at most 32
    connections, at most four event streams (the oldest goes), and a stream whose client stops
    reading is cut at 1 MB. An attacker on the network can still keep the phone from connecting;
    the show itself goes on from the keyboard.
11. **Work fully offline** (desktop.md) refuses it: that switch promises that nothing of the app is
    on a network.

Known limit: whoever can read the network's traffic (an open Wi-Fi) can read the notes and the
cookie, and so could also turn slides. The panel's sentence says to use a trusted network.

## Between the show and the server

The page calls three commands over the IPC gate (desktop-electron.md): `phone_remote_start`
`{ words, state, address? }`, which answers `{ url, address, addresses }`; `phone_remote_show`
`{ state }`; `phone_remote_stop`. The state is `{ slide, notes, elapsed, clock, black }`, finished
texts in the app's language, sent when one changes (the time once a second); the server passes on
only what changed. The `phone-remote` event brings `next`, `back` and `black` from the phone, and
`on` and `away` as its connection comes and goes. Notes longer than 100,000 characters are cut.
`@gladoffice/platform/phone-remote` wraps these for the editor;
`packages/artboard/src/components/show/PhoneRemote.svelte` is the panel, loaded at the first press,
and its life is the server's: it starts the server when it appears and stops it when it goes.

Nothing is stored, in the document or in the settings.

## Not in the first version

- The words of the phone's page following a change of the app's language during the show: they are
  those of the start, and New code brings the new ones.
- Pictures of the slides on the phone, a laser pointer or a pen from the phone, a list of slides.
- A phone remote for Present without presenter view, and for shows of websites and videos.
- A fixed port, for firewalls that must be told one.

## Acceptance (test names)

`apps/desktop/electron/phone-remote.test.ts` (on 127.0.0.1, a port the system chooses):

- `the phone opens the page, joins, reads the slide and its commands reach the show`
- `only what changed is sent, and a phone that comes back gets the whole state`
- `without the token every request is refused, the page included`
- `ten wrong tokens in a minute shut an address out, the right token too`
- `a foreign Host is refused`
- `a foreign Origin is refused, and a POST without one`
- `one phone: another browser is refused until a new code, and the token alone reads nothing`
- `a request with a body is refused unread`
- `an unknown path, method or command does nothing`
- `a client that never finishes its request is cut off`
- `a client that stops reading is cut off`
- `stopping ends the page's stream, closes the port and forgets the token`
- `a stop while it starts leaves no server`
- `only addresses a phone can reach are offered, home networks first`

`apps/desktop/electron/phone-remote-page.test.ts`:

- `the page has a strict policy, names no other site and holds no text of the show`
- `the page shows notes as text, never as markup`
- `the page says when it is lost, taken or over`

`apps/desktop/electron/presenter-window.test.ts`:

- `a press in the presenter window counts for five seconds, and its closing is told`

`packages/artboard/src/components/show/PhoneRemote.test.ts`:

- `a browser has no Phone remote button`
- `the panel shows the code and the address, and the phone's commands drive the show`
- `the panel's end stops the server: closed, with Esc, or with the show`
- `New code and another network start again`
- `a refused start says why`

E2E (`e2e/desktop/presenter.spec.ts`): `a phone's requests drive the show, and closing the panel
ends the server`.

To check by hand: a real iPhone and Android phone, and the firewall's question on Windows and macOS.
