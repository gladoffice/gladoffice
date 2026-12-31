// SPDX-License-Identifier: Apache-2.0
/** Cameras, tape and disc machines, computers and what is plugged into them. */
import { hit, tone } from '../dsp'
import type { Sfx1Module } from '../sfx1/types'
import { line, type Curve, type Mode } from './kit'
import { arc, board, device, plastic, steel, type Desk } from './devices-kit'
import { unit } from './machines-kit'

/** the head's stepping motor: one step shakes the drive's frame */
const STEP: Mode[] = [
  [235, 0.9, 0.012],
  [610, 0.8, 0.009],
  [1340, 0.6, 0.006],
  [2700, 0.35, 0.004],
]

/** small cogs: teeth meeting `rate(t)` times a second */
const cogs = (
  d: Desk,
  at: number,
  seconds: number,
  gain: number,
  rate: Curve,
  f: number,
  envelope = arc(seconds, 0.02, 0.02),
) =>
  d.slip(
    at,
    seconds,
    gain,
    rate,
    0.18,
    [
      [f, 4, 1],
      [f * 2.3, 4, 0.9],
      [f * 4.7, 3, 0.45],
    ],
    envelope,
  )

// one line per layer of a sound; the formatter would give every number triple its own
// prettier-ignore
export const screens: Sfx1Module[] = [
  device('film-camera', 'objects', 'Film camera', 'filmcam', 1.7, 'photo, shutter, wind on, analog, picture', (d) => {
    // mirror up, first curtain, second curtain, mirror down
    d.knock(0.01, 0.9, steel(760, 0.012), 2300, 0.8, 0.003)
    d.ring(0.01, 0.8, board(210, 0.02))
    d.knock(0.036, 0.6, steel(1650, 0.006), 4200, 1, 0.002)
    d.knock(0.07, 0.8, steel(1420, 0.008), 3900, 1, 0.0025)
    d.knock(0.092, 1.1, steel(690, 0.015), 2000, 0.8, 0.004)
    d.ring(0.092, 0.8, board(185, 0.022))
    // the lever winds the film on through its ratchet, meets its stop and springs back
    const wind: Curve = (t) => 26 + 34 * Math.sin((Math.PI * t) / 0.56)
    for (let t = 0; t < 0.55; t += 1 / wind(t))
      d.knock(0.6 + t, d.rand(0.4, 0.55), steel(1900 + 300 * t, 0.005), 3600, 0.8, 0.0018)
    cogs(d, 0.6, 0.56, 0.16, (t) => 5 * wind(t), 820)
    d.rub(0.6, 0.56, 0.09, [[2600, 0.7, 1]], arc(0.56, 0.08, 0.05))
    d.knock(1.17, 0.95, steel(880, 0.014), 2500, 0.8, 0.003)
    d.rub(1.3, 0.12, 0.13, [[1900, 1, 1]], arc(0.12, 0.03, 0.02))
    d.knock(1.425, 0.8, plastic(760, 0.016), 2700, 0.8, 0.003)
    return d.done(3, 0.2, 0.25, 0.2)
  }),
  device('instant-camera', 'objects', 'Instant camera', 'instcam', 2.6, 'photo, picture, print, eject, retro', (d) => {
    d.knock(0.01, 1.1, plastic(640, 0.016), 2600, 0.9, 0.003)
    d.knock(0.05, 0.9, steel(1300, 0.009), 3600, 0.8)
    // the motor starts, is slowed while the rollers press the picture through, and runs free
    const turn = line([0, 40], [0.12, 128], [0.45, 134], [0.55, 104], [1.55, 100], [1.68, 138], [1.95, 140], [2.1, 60])
    d.run(0.2, 2.1, 0.3, turn, [11, 0.75, 0.3], arc(2.1, 0.04, 0.15))
    cogs(d, 0.2, 2.1, 0.38, (t) => 1.7 * turn(t), 1050)
    d.rub(0.74, 1.05, 0.4,[[3600, 0.8, 1], [6500, 1, 0.5]], arc(1.05, 0.1, 0.15))
    d.knock(0.75, 0.6, plastic(900, 0.01), 2800, 0.8)
    d.knock(1.79, 0.8, plastic(720, 0.013), 3200, 0.9)
    d.knock(2.3, 1, plastic(560, 0.018), 2200, 0.8, 0.003)
    return d.done(2, 0.18, 0.25, 0.3)
  }),
  device('slide-projector', 'machines', 'Slide projector', 'slidepro', 1.9, 'slide, change, presentation, retro, picture', (d) => {
    d.under(d.hiss('band', 420, 0.5), 0.035)
    d.under(d.tone(118, [1, 0.5, 0.3]), 0.02)
    // solenoid; the old slide is lifted out; the tray turns one place; the next one drops in
    d.knock(0.02, 1.3, steel(420, 0.024), 1600, 0.8, 0.005)
    d.ring(0.02, 1.1, board(150, 0.035))
    cogs(d, 0.07, 0.16, 0.32, () => 85, 900)
    d.knock(0.25, 0.7, plastic(1050, 0.01), 3000, 0.8)
    cogs(d, 0.4, 0.2, 0.26, () => 60, 700)
    d.knock(0.61, 1.2, plastic(480, 0.024), 1900, 0.8, 0.004)
    d.ring(0.61, 0.6, board(210, 0.025))
    d.rub(0.8, 0.09, 0.16, [[3000, 1, 1]], arc(0.09, 0.02, 0.01))
    d.knock(0.895, 0.9, plastic(1250, 0.01), 3400, 0.9)
    d.knock(0.93, 0.35, plastic(1400, 0.008), 3800, 0.8)
    d.knock(1.04, 1.1, steel(560, 0.02), 1900, 0.7, 0.004)
    return d.done(2.8, 0.25, 0.4, 0.45)
  }),
  device('cassette-in', 'machines', 'Cassette put in', 'cassin', 1.7, 'tape, music, player, retro, play', (d) => {
    // the shell taps the slot and slides down, the door shuts, the key goes in
    const shell = plastic(1150, 0.009)
    d.knock(0.01, 0.7, shell, 3300, 0.8)
    d.knock(0.06, 0.4, shell, 3600, 0.8)
    d.rub(0.07, 0.16, 0.15, [[2300, 1, 1], [4600, 1, 0.5]], arc(0.16, 0.03, 0.02))
    d.scatter(0.07, 0.23, () => 60, (t) => d.knock(t, 0.18, shell, 3500, 0.8, 0.0012))
    d.knock(0.24, 1, plastic(700, 0.014), 2500, 0.8, 0.003)
    d.rub(0.46, 0.13, 0.1, [[1100, 0.9, 1]], arc(0.13, 0.05, 0.02))
    d.knock(0.6, 1.2, plastic(370, 0.028), 1700, 0.8, 0.004)
    d.knock(0.625, 0.7, plastic(1400, 0.009), 3500, 0.7)
    d.knock(1.02, 0.7, plastic(560, 0.015), 2200, 0.7)
    d.knock(1.065, 1.3, steel(480, 0.022), 1900, 0.8, 0.004)
    d.ring(1.065, 0.9, board(180, 0.028))
    d.run(1.1, 0.55, 0.05, line([0, 20], [0.2, 40]), [9, 0.5, 0.6], arc(0.55, 0.1, 0.3))
    return d.done(5, 0.2, 0.25, 0.25)
  }),
  device('cassette-out', 'machines', 'Cassette taken out', 'cassout', 1.5, 'tape, eject, player, retro, music', (d) => {
    d.knock(0.01, 1.2, steel(520, 0.02), 1900, 0.8, 0.004)
    d.ring(0.01, 0.8, board(190, 0.026))
    // the door turns against a small toothed damper, slower and slower
    cogs(d, 0.04, 0.46, 0.42, (t) => 230 * Math.exp(-t / 0.3), 1250, hit(0.02, 0.35))
    d.knock(0.51, 0.7, plastic(430, 0.024), 1800, 0.7, 0.003)
    // out it comes, its two loose reels rattling
    d.rub(0.78, 0.14, 0.13, [[2500, 1, 1]], arc(0.14, 0.03, 0.03))
    d.knock(0.8, 0.5, plastic(1150, 0.009), 3300, 0.8)
    for (const [at, g] of [[0.93, 0.9], [0.965, 0.55], [1.04, 0.7], [1.07, 0.4], [1.16, 0.5], [1.185, 0.3]] as const)
      d.knock(at, g, plastic(d.rand(1350, 1900), 0.008), 4000, 0.8, 0.0015)
    return d.done(3, 0.2, 0.25, 0.2)
  }),
  device('floppy-drive', 'machines', 'Floppy disk drive', 'floppy', 3, 'computer, disk, retro, load, read', (d) => {
    d.rub(0.01, 0.13, 0.16, [[2400, 1, 1], [4800, 1, 0.5]], arc(0.13, 0.03, 0.01))
    d.knock(0.145, 1.2, plastic(410, 0.022), 2000, 0.8, 0.004)
    d.knock(0.17, 0.8, steel(900, 0.014), 2800, 0.8)
    d.run(0.3, 2.6, 0.12, line([0, 20], [0.25, 60]), [6, 0.25, 0.25], arc(2.6, 0.2, 0.3))
    // the head goes home in one long run, then from track to track, and reads round by round
    const steps = (at: number, count: number, gap: number, gain = 1) => {
      for (let k = 0; k < count; k++) {
        d.ring(at + k * gap, gain * (k % 2 ? 0.75 : 0.9), STEP)
        d.snap(at + k * gap, gain * 0.35, 2600, 1, 0.0015)
      }
    }
    steps(0.55, 46, 0.006, 0.55)
    steps(0.98, 4, 0.006)
    for (const at of [1.19, 1.39, 1.59]) steps(at, 2, 0.011, 1.1)
    steps(1.79, 18, 0.0075, 0.7)
    for (const at of [2.05, 2.25, 2.45]) steps(at, 2, 0.011, 1.1)
    return d.done(2.2, 0.16, 0.2, 0.2)
  }),
  device('hard-disk-loop', 'machines', 'Hard disk working', 'harddisk', 6, 'computer, drive, read, seek, storage', (d) => {
    d.under(unit(d.tone(120, [1, 0.5, 0.3, 0.12, 0.2, 0.1])), 0.03)
    d.under(d.tone(1920, [1, 0.3]), 0.012)
    d.under(d.hiss('band', 900, 0.5), 0.04)
    // the arm flies from track to track: runs of dry ticks, some close together, some alone
    // (the loop is joined at half a second, so the arm rests there)
    let at = 0.64
    while (at < 6.2) {
      const count = Math.floor(d.rand(2, 15))
      const gap = d.rand(0.011, 0.034)
      const far = d.rand(0.5, 1)
      for (let k = 0; k < count && at < 6.32; k++) {
        const g = far * d.rand(0.55, 1)
        d.ring(at % 6, g, steel(d.rand(700, 780), 0.007))
        d.snap(at % 6, 0.6 * g, 3600, 1.2, 0.0016)
        d.ring(at % 6, 0.45 * g, board(265, 0.01))
        at += gap * d.rand(0.8, 1.3)
      }
      at += d.rand(0.12, 0.7)
    }
    return d.done(2.6, 0.12, 0.2)
  }),
  device('fan-start', 'machines', 'Computer fan starting', 'fanstart', 3.4, 'computer, cooling, air, power on, spin', (d) => {
    const speed: Curve = (t) => 1 - Math.exp(-(t ** 1.4) / 0.85)
    const blades: Curve = (t) => 8 + 285 * speed(t)
    const end = line([0, 1], [2.8, 1], [3.4, 0])
    d.knock(0.01, 0.55, plastic(900, 0.012), 2700, 0.8)
    // blades past the struts, the bearing, and the air, whose noise grows fastest
    d.under(d.tone(blades, [1, 0.7, 0.4, 0.25, 0.12], (t) => 0.3 * speed(t) * end(t)), 1)
    d.under(d.tone((t) => 4.4 * blades(t), [1, 0.4], (t) => 0.07 * speed(t) * end(t)), 1)
    d.sweep(0, 3.4, 0.5, (t) => 260 + 900 * speed(t), 0.55, (t) => speed(t) ** 2.4 * end(t))
    for (let t = 0.05; t < 0.9; t += 7 / blades(t)) d.knock(t, 0.16 * (1 - t), plastic(620, 0.008), 1800, 0.6)
    return d.done(1.2, 0.12, 0.3, 0.1)
  }),
  device('tube-tv-off', 'home', 'Old television off', 'tvoff', 1.4, 'television, switch off, retro, static, screen', (d) => {
    // the push switch in a hollow cabinet; the scan runs down; the charged glass crackles
    d.knock(0.01, 1, plastic(520, 0.02), 2300, 0.8, 0.004)
    d.ring(0.01, 1.1, board(135, 0.05))
    d.knock(0.055, 0.6, plastic(760, 0.013), 2600, 0.7)
    d.add(d.part(0.5).tone((t) => 180 + 8200 * Math.exp(-t / 0.075), [1, 0.25], line([0, 0], [0.01, 0.4], [0.2, 0.3], [0.5, 0])), 0.045, 0.65)
    d.add(tone(Math.round(0.35 * d.sr), d.sr, (t) => 62 + 70 * Math.exp(-t / 0.03), hit(0.004, 0.07), [1, 0.5, 0.25]), 0.05, 0.8)
    d.rub(0.05, 0.6, 0.2, [[5200, 0.7, 1]], hit(0.01, 0.13))
    d.scatter(0.08, 1.35,(t) => 190 * Math.exp(-t / 0.42) + 3, (t) =>
      d.snap(t, d.rand(0.15, 0.75) * Math.exp(-t / 1.3), d.rand(2800, 7000), 1.6, d.rand(0.0006, 0.002), 0.0002))
    return d.done(2.4, 0.18, 0.3, 0.2)
  }),
  device('usb-plug', 'objects', 'USB plug pushed in', 'usbplug', 0.5, 'computer, cable, connect, stick, port', (d) => {
    // tin shell on tin shell, the contacts' springs, the stop
    d.knock(0.01, 0.55, steel(2100, 0.008), 4800, 0.8, 0.0015)
    d.knock(0.055, 0.35, steel(2350, 0.007), 5200, 0.8, 0.0015)
    d.slip(0.1, 0.15, 0.3, line([0, 260], [0.15, 520]), 0.6, [[2300, 3, 1], [4700, 2.5, 0.9], [7400, 2, 0.4]], arc(0.15, 0.02, 0.01))
    d.knock(0.255, 1.2, steel(1450, 0.012), 3400, 0.8, 0.003)
    d.ring(0.255, 0.9, plastic(480, 0.02))
    d.ring(0.255, 0.6, board(220, 0.02))
    return d.done(4, 0.16, 0.2, 0.15)
  }),
  device('mains-plug', 'objects', 'Mains plug pushed in', 'mainplug', 0.7, 'electric, socket, power, wall, plug', (d) => {
    d.knock(0.01, 0.7, plastic(560, 0.016), 2200, 0.8, 0.003)
    d.knock(0.1, 0.45, plastic(640, 0.014), 2500, 0.7)
    // two thick pins part the sprung contacts, one a little before the other
    d.knock(0.2, 0.6, steel(1150, 0.01), 2900, 0.8)
    d.knock(0.225, 0.5, steel(1320, 0.009), 3200, 0.8)
    d.slip(0.215, 0.13, 0.32, () => 210, 0.6, [[1250, 3, 1], [2800, 2.5, 0.7]], arc(0.13, 0.02, 0.01))
    d.knock(0.35, 1.4, plastic(310, 0.03), 1300, 0.8, 0.005)
    d.ring(0.35, 1.4, board(128, 0.045))
    return d.done(3.6, 0.22, 0.3, 0.2)
  }),
  device('laptop-close', 'objects', 'Laptop closed', 'lapclose', 0.55, 'computer, lid, shut, done, office', (d) => {
    // the air under the lid is pressed out, magnets take over, the lid lands on its rubber feet
    d.sweep(0, 0.13, 0.14, line([0, 500], [0.13, 1100]), 0.9, line([0, 0], [0.11, 1], [0.13, 0]))
    d.knock(0.125, 1.2, plastic(330, 0.024), 1500, 0.7, 0.004)
    d.ring(0.125, 1.5, board(142, 0.04))
    d.knock(0.14, 0.6, plastic(1080, 0.01), 3200, 0.8)
    // the keys rattle
    for (let k = 0; k < 6; k++) d.knock(0.142 + k * 0.006, d.rand(0.12, 0.25), plastic(d.rand(1700, 2600), 0.005), 4200, 0.6, 0.001)
    d.knock(0.205, 0.28, plastic(390, 0.018), 1600, 0.6)
    return d.done(3.6, 0.2, 0.3, 0.25)
  }),
  device('disc-tray', 'machines', 'Disc tray opening', 'disctray', 1.6, 'computer, player, disc, eject, open', (d) => {
    d.knock(0.01, 0.6, plastic(1050, 0.01), 3000, 0.8)
    d.knock(0.15, 0.9, plastic(520, 0.018), 2000, 0.8, 0.003)
    const turn = line([0, 50], [0.1, 150], [0.85, 165], [1.05, 90])
    d.run(0.17, 1.05, 0.34, turn, [7, 0.8, 0.25], arc(1.05, 0.04, 0.04))
    cogs(d, 0.17, 1.05, 0.3, (t) => 2.6 * turn(t), 1500)
    d.rub(0.17, 1.05, 0.14, [[900, 0.8, 1], [2600, 0.9, 0.6]], arc(1.05, 0.1, 0.05))
    d.knock(1.225, 1.3, plastic(360, 0.03), 1500, 0.8, 0.005)
    d.knock(1.262, 0.45, plastic(610, 0.018), 2200, 0.7)
    d.knock(1.31, 0.22, plastic(640, 0.015), 2200, 0.7)
    return d.done(2.5, 0.2, 0.3, 0.35)
  }),
  device('calculator', 'machines', 'Desk calculator', 'calculat', 1.6, 'numbers, keys, office, sum, accounts', (d) => {
    // wide keys on springs over a thin case: a dull bottom, a lighter return; 0 is a pause
    let at = 0.01
    for (const force of [0.8, 0.7, 0.85, 0.75, 0, 0.9, 0.7, 0.8, 0, 1.15]) {
      if (force) {
        d.knock(at, force, plastic(d.rand(500, 640), 0.014), 2100, 0.55, 0.0025)
        d.ring(at, 0.8 * force, board(245, 0.017))
        d.knock(at + 0.07, 0.4 * force, plastic(d.rand(980, 1200), 0.008), 3000, 0.6)
      }
      at += force ? d.rand(0.125, 0.17) : 0.13
    }
    return d.done(4.5, 0.18, 0.22, 0.2)
  }),
]
