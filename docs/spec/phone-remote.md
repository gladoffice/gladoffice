<!-- SPDX-License-Identifier: Apache-2.0 -->

# Phone remote for a slide show

In the desktop app, a phone on the same network drives a slide show from its browser, with no app
and no account (decision 2026-12-31). The desktop app serves the phone's page itself; nothing goes
to any outside server. A browser cannot listen for a phone, so the web app has no such button. The
CLI and MCP have no part in it either: they run no show.

Size budget of the first version: about 750 source lines without tests, no new dependency; the
pictures, the list, the laser, Present and the port (2026-12-31) add 550.

## What the user does

- Presenter view's toolbar (editors/presentation.md) has a **Phone remote** button, in the desktop
  app only. It opens a panel in the presenter window, not modal, so the show goes on under it.
- The panel shows a QR code and the same address written out. The phone's camera or browser opens
  it. The first phone that opens it becomes the remote: the code goes away and the panel says
  "Phone connected".
- The phone shows the number of the slide, the time the talk has taken, the time of day and the
  speaker notes (a timed slide's notes with their times too), a picture of the slide, and the
  buttons Previous, Black screen, Slides and Next. Previous, Black screen and Next do what the presenter window's buttons do; after a black or white screen,
  Previous and Next first bring the slide back, as a key or the wheel does. The page is in the app's language
  and follows the phone's light or dark theme.
- **The picture** shows the slide as it is with its animations over. A finger held on it is the
  laser pointer on the slides, in presenter view and in a recorded talk too; lifted, the tool in
  hand comes back.
- **Slides** lists every slide with its number and picture, a hidden one paler; a tap shows that
  slide, also from a black screen.
- **Pictures are drawn when the phone needs them**, one at a time: the slide on show, the next one
  ahead, and the rows of the list in view. Each is drawn once a code, at most 800 px long, and not
  in the first second of a slide, so that its transition stays smooth. One that cannot be drawn
  stays empty.
- **In Present**, without presenter view, the show's toolbar has the same button. Its panel lies on
  the audience's screen, so it goes out of sight as soon as a phone is connected and the remote goes
  on; the button brings it back and puts it away. Its Close button, Esc in it and the end of the
  show end the remote. The time is counted from the start of the show. On the
  black screen after the last slide the phone says "End of slides"; Next then ends the show, as a key
  does.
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

- "The phone that connects, and anyone who can watch this network, can see every slide, hidden ones
  too, and read your notes. Use a network you trust." In Present also: "The audience sees this code
  too: the first phone that scans it becomes the remote." The connection is plain HTTP: no certificate can be had for a local address that a phone would accept.
- "If the phone cannot connect, allow GladOffice when the system's firewall asks, or in its
  settings." Windows asks at the first start ("Allow public and private networks to access this
  app?"), and Cancel there keeps blocking until it is changed in Windows Security; macOS asks only
  when its firewall is on; Linux firewalls (ufw, firewalld) ask nothing and block: they must be
  told the port, TCP 28417 (`sudo ufw allow 28417/tcp`). When another program has that port, the
  system chooses one; the address shows it. Some guest networks keep their devices apart: then a phone's own hotspot
  works.
- With Work fully offline on, "Work fully offline is on in Settings. Turn it off to use a phone as
  the remote."; with no network, "This computer is on no network that a phone can reach."

## Security

What is protected: the show, the speaker notes, and the computer behind them. Who may attack:
anyone on the same network, and any web page open on this computer or on the phone.

1. **It listens only while the panel is open.** The server lives in Electron's main process
   (`electron/phone-remote.ts`, Node's `http`, no Electron import). It starts only within five
   seconds of a press (click, tap, Enter or Space) in the open presenter window or, for Present, in
   the app's own window.
   It stops with the panel; a page load, the end of the page's process and the closing of the
   presenter or main window stop it in the main process too, whatever the page does.
2. **One address, one port.** It listens on the one IPv4 address the panel shows, never on every
   interface, on port 28417 or, when that is taken, one the system chooses. A known port gives nothing away:
   the token, the Host and the Origin are what guard it. Loopback and link-local addresses are not offered.
3. **A token for each start.** 26 characters from 32 (130 bits, `crypto.randomBytes`), the first
   part of every path: `http://<address>:<port>/<token>`. It is in the path and not in the
   fragment, so that the page itself is refused without it. Every request without it gets the same
   short 403. The comparison takes constant time (`timingSafeEqual` over SHA-256 digests).
4. **Wrong tokens are limited**: after ten in a minute an address is refused (429) for the rest of
   that minute, the right token included. The list of addresses is bounded.
5. **One phone.** The first `join` with the token gets a key of its own (256 bits) in a cookie
   (`HttpOnly`, `SameSite=Strict`, only for the token's path); from then on the token alone opens
   nothing but the empty page, so a photo of the code on the projector is of no use once the
   presenter's phone is in. In Present the audience sees the code before that: whoever is quicker
   becomes the remote, the presenter's phone says so, and New code ends it. Another browser is told that another phone is the remote. Tabs of the
   same browser share the key.
6. **Host and Origin.** `Host` must be exactly the address and port (DNS rebinding); `Origin`, when
   sent, must be the server's own, and every POST must send it (other sites, other ports of this
   computer). No CORS header is ever sent.
7. **Fixed requests.** `GET /<token>` (the page), `GET /<token>/events` (the show, as server-sent
   events), `GET /<token>/picture/<slide>`, `POST /<token>/join`, `/next`, `/back`, `/black`,
   `/go/<slide>`, `/point/<x>/<y>` (thousandths of the slide) and `/point` (lifted). No request has a body: one that
   announces a body is refused unread. Anything else is 404 or 405. Nothing a phone sends reaches
   the page but one of three words, the number of a slide that exists, or a place on it.
8. **What a phone can read**: the slide's number, the notes of the slide on show, the two times,
   whether the screen is black, the page's own words, and of every slide its shape, whether it is
   hidden and its picture. Never the file, its name or another slide's notes.
9. **The page** is one static file of ours, the same for everyone (`electron/phone-remote-page.ts`),
   with no words in it: words, notes and times arrive as JSON and are put in as text
   (`textContent`), never as markup. Its CSP allows its own script and style by hash,
   connections to and pictures from the server itself and an empty icon, and nothing else; it cannot be framed, is
   never stored, and makes no request but to the server.
10. **Slow and many clients**: headers must arrive within five seconds and 8 KB, at most 32
    connections, at most four event streams (the oldest goes), and a stream whose client stops
    reading is cut at 1 MB. At most eight requests wait for a picture, 20 seconds each. An attacker on the network can still keep the phone from connecting;
    the show itself goes on from the keyboard.
11. **Work fully offline** (desktop.md) refuses it: that switch promises that nothing of the app is
    on a network.

Known limit: whoever can read the network's traffic (an open Wi-Fi) can read the notes and the
cookie, and so could also turn slides. The panel's sentence says to use a trusted network.

## Between the show and the server

The page calls four commands over the IPC gate (desktop-electron.md): `phone_remote_start`
`{ words, slides, state, address? }`, which answers `{ url, address, addresses }`; `phone_remote_show`
`{ state }`; `phone_remote_picture` `{ slide }` with the JPEG as its body, empty when it could not be
drawn; `phone_remote_stop`. The state is `{ index, slide, notes, elapsed, clock, black }`, finished
texts in the app's language, sent when one changes (the time once a second); the server passes on
only what changed. The `phone-remote` event brings `next`, `back`, `black`,
`{ go }`, `{ point }` and `{ picture }` (one the phone waits for) from the phone, and `on` and `away` as its connection comes and goes. Notes longer than 100,000 characters are cut.
`@gladoffice/platform/phone-remote` wraps these for the editor;
`packages/artboard/src/components/show/PhoneRemote.svelte` is the panel, loaded at the first press,
and its life is the server's: it starts the server when it appears and stops it when it goes.
Present wraps it in `PresentPhonePanel.svelte`; `present-phone.svelte.ts` says when it shows.

Nothing is stored, in the document or in the settings.

## Not in the first version

- The words of the phone's page following a change of the app's language during the show: they are
  those of the start, and New code brings the new ones.
- A pen from the phone, and a phone remote for shows of websites and videos.

## Acceptance (test names)

`apps/desktop/electron/phone-remote.test.ts` (on 127.0.0.1, a port the system chooses):

- `the phone opens the page, joins, reads the slide and its commands reach the show`
- `the phone goes to a slide and points at one`
- `a picture is drawn once, when the phone asks for it, and only for the phone`
- `it asks for its own port first, and takes another when that one is in use`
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
- `the page asks for one picture at a time, the slide on show first`
- `a picture nobody waits for any more is not asked for`
- `a slide chosen in the list, and a finger on the picture, reach the show`
- `the page says when it is lost, taken or over`

`apps/desktop/electron/presenter-window.test.ts`:

- `a press in the presenter window counts for five seconds, and its closing is told`

`packages/artboard/src/components/show/PhoneRemote.test.ts`:

- `a browser has no Phone remote button`
- `the panel shows the code and the address, and the phone's commands drive the show`
- `the phone goes to a slide, points at it and gets its picture`
- `a slide that comes in while a picture waits plays first too`
- `the panel's end stops the server: closed, with Esc, or with the show`
- `New code and another network start again`
- `a refused start says why`

`packages/artboard/src/components/show/PresentPhone.test.ts`:

- `a browser has no Phone remote button in Present`
- `in Present the panel goes out of sight once the phone is in, and the remote goes on`
- `in Present, Esc in the panel ends the remote and not the show, and the end of the show ends both`

`packages/artboard/src/components/show/tools.test.ts`: `the phone’s laser gives the tool in hand back
when it is lifted`.

E2E (`e2e/desktop/presenter.spec.ts`): `a phone's requests drive the show, and closing the panel
ends the server`, `in Present a phone connects and the panel leaves the audience's screen`.

To check by hand: a real iPhone and Android phone (the picture, the list and the laser in both
orientations too), and the firewall's question on Windows and macOS.
