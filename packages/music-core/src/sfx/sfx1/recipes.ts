// SPDX-License-Identifier: Apache-2.0
/**
 * The 79 SFX1 recipe modules by id (docs/spec/sound-effects.md, SFX1). Only `index.ts`
 * imports this, so the recipes load with `@gladoffice/music-core/sfx`, never with the list.
 */
import * as clickSoft from './click-soft'
import * as buttonPress from './button-press'
import * as toggleOn from './toggle-on'
import * as toggleOff from './toggle-off'
import * as notification from './notification'
import * as message from './message'
import * as alert from './alert'
import * as confirm from './confirm'
import * as error from './error'
import * as warning from './warning'
import * as typing from './typing'
import * as keyPress from './key-press'
import * as swipe from './swipe'
import * as hover from './hover'
import * as levelUp from './level-up'
import * as deleteSound from './delete'
import * as send from './send'
import * as whooshShort from './whoosh-short'
import * as whooshLong from './whoosh-long'
import * as whooshDeep from './whoosh-deep'
import * as swoosh from './swoosh'
import * as swish from './swish'
import * as rise from './rise'
import * as riser from './riser'
import * as drop from './drop'
import * as downlifter from './downlifter'
import * as impact from './impact'
import * as hit from './hit'
import * as reverseSwell from './reverse-swell'
import * as glitch from './glitch'
import * as jingleSuccess from './jingle-success'
import * as failSting from './fail-sting'
import * as taDa from './ta-da'
import * as win from './win'
import * as suspenseSting from './suspense-sting'
import * as harpGliss from './harp-gliss'
import * as gong from './gong'
import * as rimshot from './rimshot'
import * as slideWhistleUp from './slide-whistle-up'
import * as slideWhistleDown from './slide-whistle-down'
import * as bonk from './bonk'
import * as zipAway from './zip-away'
import * as wobble from './wobble'
import * as paperCrumple from './paper-crumple'
import * as paperRustle from './paper-rustle'
import * as pageFlip from './page-flip'
import * as penClick from './pen-click'
import * as scribble from './scribble'
import * as bubble from './bubble'
import * as bubbles from './bubbles'
import * as corkPop from './cork-pop'
import * as coinDrop from './coin-drop'
import * as coins from './coins'
import * as deskBell from './desk-bell'
import * as doorbell from './doorbell'
import * as doorKnock from './door-knock'
import * as doorClose from './door-close'
import * as footsteps from './footsteps'
import * as clockTickLoop from './clock-tick-loop'
import * as phoneVibrate from './phone-vibrate'
import * as zipper from './zipper'
import * as glassClink from './glass-clink'
import * as rainLoop from './rain-loop'
import * as windLoop from './wind-loop'
import * as wavesLoop from './waves-loop'
import * as waveCrash from './wave-crash'
import * as streamLoop from './stream-loop'
import * as birdsong from './birdsong'
import * as birdChirp from './bird-chirp'
import * as cricketsLoop from './crickets-loop'
import * as thunder from './thunder'
import * as thunderDistant from './thunder-distant'
import * as fireLoop from './fire-loop'
import * as heartbeat from './heartbeat'
import * as roomToneLoop from './room-tone-loop'
import * as crowdLoop from './crowd-loop'
import * as cafeLoop from './cafe-loop'
import * as officeLoop from './office-loop'
import * as cityLoop from './city-loop'
import type { Sfx1Id } from './ids'
import type { Sfx1Module } from './types'

export const SFX1_MODULES: Record<Sfx1Id, Sfx1Module> = {
  'click-soft': clickSoft,
  'button-press': buttonPress,
  'toggle-on': toggleOn,
  'toggle-off': toggleOff,
  notification: notification,
  message: message,
  alert: alert,
  confirm: confirm,
  error: error,
  warning: warning,
  typing: typing,
  'key-press': keyPress,
  swipe: swipe,
  hover: hover,
  'level-up': levelUp,
  delete: deleteSound,
  send: send,
  'whoosh-short': whooshShort,
  'whoosh-long': whooshLong,
  'whoosh-deep': whooshDeep,
  swoosh: swoosh,
  swish: swish,
  rise: rise,
  riser: riser,
  drop: drop,
  downlifter: downlifter,
  impact: impact,
  hit: hit,
  'reverse-swell': reverseSwell,
  glitch: glitch,
  'jingle-success': jingleSuccess,
  'fail-sting': failSting,
  'ta-da': taDa,
  win: win,
  'suspense-sting': suspenseSting,
  'harp-gliss': harpGliss,
  gong: gong,
  rimshot: rimshot,
  'slide-whistle-up': slideWhistleUp,
  'slide-whistle-down': slideWhistleDown,
  bonk: bonk,
  'zip-away': zipAway,
  wobble: wobble,
  'paper-crumple': paperCrumple,
  'paper-rustle': paperRustle,
  'page-flip': pageFlip,
  'pen-click': penClick,
  scribble: scribble,
  bubble: bubble,
  bubbles: bubbles,
  'cork-pop': corkPop,
  'coin-drop': coinDrop,
  coins: coins,
  'desk-bell': deskBell,
  doorbell: doorbell,
  'door-knock': doorKnock,
  'door-close': doorClose,
  footsteps: footsteps,
  'clock-tick-loop': clockTickLoop,
  'phone-vibrate': phoneVibrate,
  zipper: zipper,
  'glass-clink': glassClink,
  'rain-loop': rainLoop,
  'wind-loop': windLoop,
  'waves-loop': wavesLoop,
  'wave-crash': waveCrash,
  'stream-loop': streamLoop,
  birdsong: birdsong,
  'bird-chirp': birdChirp,
  'crickets-loop': cricketsLoop,
  thunder: thunder,
  'thunder-distant': thunderDistant,
  'fire-loop': fireLoop,
  heartbeat: heartbeat,
  'room-tone-loop': roomToneLoop,
  'crowd-loop': crowdLoop,
  'cafe-loop': cafeLoop,
  'office-loop': officeLoop,
  'city-loop': cityLoop,
}
