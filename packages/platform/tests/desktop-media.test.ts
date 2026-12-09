// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  distroFamily,
  GSTREAMER_INSTALL,
  linuxMediaHelp,
  mediaHelpFor,
  type LinuxDistro,
} from '../src/desktop-media'

const linux = (over: Partial<LinuxDistro> = {}): LinuxDistro => ({
  linux: true,
  ids: ['ubuntu', 'debian'],
  ...over,
})

describe('Linux desktop media help (docs/spec/desktop.md, Linux media)', () => {
  it('names the install command for the distribution family', () => {
    expect(distroFamily({ ids: ['ubuntu', 'debian'] })).toBe('debian')
    expect(distroFamily({ ids: ['linuxmint', 'ubuntu', 'debian'] })).toBe('debian')
    expect(distroFamily({ ids: ['fedora'] })).toBe('fedora')
    expect(distroFamily({ ids: ['endeavouros', 'arch'] })).toBe('arch')
    expect(distroFamily({ ids: ['nixos'] })).toBeNull()
    expect(distroFamily({ ids: [] })).toBeNull()
    expect(GSTREAMER_INSTALL.debian).toBe('sudo apt install gstreamer1.0-plugins-bad')
  })

  it('RHEL, CentOS, image-based Fedora and SteamOS get the generic advice', () => {
    // RHEL: ID=rhel, ID_LIKE=fedora; CentOS Stream: ID=centos, ID_LIKE="rhel fedora"; Rocky
    // and Alma: ID_LIKE="rhel centos fedora"
    expect(distroFamily({ ids: ['rhel', 'fedora'] })).toBeNull()
    expect(distroFamily({ ids: ['centos', 'rhel', 'fedora'] })).toBeNull()
    expect(distroFamily({ ids: ['rocky', 'rhel', 'centos', 'fedora'] })).toBeNull()
    for (const variant of ['silverblue', 'kinoite', 'sericea', 'onyx'])
      expect(distroFamily({ ids: ['fedora'], variant })).toBeNull()
    expect(distroFamily({ ids: ['fedora'], variant: 'workstation' })).toBe('fedora')
    expect(distroFamily({ ids: ['fedora'], ostree: true })).toBeNull()
    // SteamOS says it is like Arch, but its system is read-only
    expect(distroFamily({ ids: ['steamos', 'arch'] })).toBeNull()
  })

  it('an AppImage gets no install advice', () => {
    // it loads only its own GStreamer plugins: installing the system's changes nothing
    expect(mediaHelpFor(linux({ appimage: true }))).toEqual({
      command: null,
      aac: true,
      appimage: true,
    })
  })

  it('Fedora gets no AAC promise', () => {
    expect(mediaHelpFor(linux({ ids: ['fedora'] }))).toEqual({
      command: GSTREAMER_INSTALL.fedora,
      aac: false,
    })
    expect(mediaHelpFor(linux())?.aac).toBe(true)
    // the generic advice on a Fedora system promises no AAC either: Silverblue
    expect(mediaHelpFor(linux({ ids: ['fedora'], variant: 'silverblue' }))).toEqual({
      command: null,
      aac: false,
    })
  })

  it('openSUSE gets the generic advice: no command known to install cleanly', () => {
    // Tumbleweed's separate OpenH264 plugin wants another libopenh264 ABI than its
    // repository has, and plugins-bad obsoletes it (Codex review, 2026-12-03)
    for (const ids of [['opensuse-tumbleweed', 'opensuse', 'suse'], ['opensuse-leap'], ['sles']])
      expect(mediaHelpFor(linux({ ids }))).toEqual({ command: null, aac: true })
    expect(Object.keys(GSTREAMER_INSTALL)).toEqual(['debian', 'fedora', 'arch'])
  })

  it('helps only in the Linux desktop app, told by the app', async () => {
    const distro = async () => linux()
    expect(await linuxMediaHelp({ desktop: true, distro })).toEqual({
      command: 'sudo apt install gstreamer1.0-plugins-bad',
      aac: true,
    })
    // a browser on Linux: the notices keep their browser wording
    expect(await linuxMediaHelp({ desktop: false, distro })).toBeNull()
    // the Windows app: the command answers it is not Linux
    expect(
      await linuxMediaHelp({ desktop: true, distro: async () => ({ linux: false, ids: [] }) }),
    ).toBeNull()
    // an app too old for the command, or an answer of another shape
    expect(
      await linuxMediaHelp({
        desktop: true,
        distro: () => Promise.reject(new Error('unknown command')),
      }),
    ).toBeNull()
    expect(
      await linuxMediaHelp({ desktop: true, distro: async () => ['ubuntu'] as never }),
    ).toBeNull()
  })

  it('gives the generic advice for an unknown distribution', async () => {
    expect(
      await linuxMediaHelp({ desktop: true, distro: async () => linux({ ids: ['nixos'] }) }),
    ).toEqual({ command: null, aac: true })
  })
})
