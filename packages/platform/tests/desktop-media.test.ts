// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { distroFamily, GSTREAMER_INSTALL, linuxMediaHelp } from '../src/desktop-media'

const LINUX_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'
const WINDOWS_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0'

describe('Linux desktop media help (docs/spec/desktop.md, Linux media)', () => {
  it('names the install command for the distribution family', () => {
    expect(distroFamily(['ubuntu', 'debian'])).toBe('debian')
    expect(distroFamily(['linuxmint', 'ubuntu', 'debian'])).toBe('debian')
    expect(distroFamily(['fedora'])).toBe('fedora')
    expect(distroFamily(['endeavouros', 'arch'])).toBe('arch')
    expect(distroFamily(['opensuse-tumbleweed', 'opensuse', 'suse'])).toBe('suse')
    expect(distroFamily(['nixos'])).toBeNull()
    expect(distroFamily([])).toBeNull()
    expect(GSTREAMER_INSTALL.debian).toBe('sudo apt install gstreamer1.0-plugins-bad')
  })

  it('helps only in the Linux desktop app', async () => {
    const distro = async () => ['ubuntu', 'debian']
    expect(await linuxMediaHelp({ desktop: true, userAgent: LINUX_UA, distro })).toEqual({
      command: 'sudo apt install gstreamer1.0-plugins-bad',
    })
    // a browser on Linux, the Windows app: the notices keep their browser wording
    expect(await linuxMediaHelp({ desktop: false, userAgent: LINUX_UA, distro })).toBeNull()
    expect(await linuxMediaHelp({ desktop: true, userAgent: WINDOWS_UA, distro })).toBeNull()
  })

  it('gives the generic advice for an unknown distribution or an app without the command', async () => {
    expect(
      await linuxMediaHelp({ desktop: true, userAgent: LINUX_UA, distro: async () => ['nixos'] }),
    ).toEqual({ command: null })
    expect(
      await linuxMediaHelp({
        desktop: true,
        userAgent: LINUX_UA,
        distro: () => Promise.reject(new Error('unknown command')),
      }),
    ).toEqual({ command: null })
  })
})
