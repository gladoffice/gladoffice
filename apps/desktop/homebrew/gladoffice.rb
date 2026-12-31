# SPDX-License-Identifier: Apache-2.0
cask "gladoffice" do
  version "{{version}}"
  sha256 "{{sha256}}"

  url "https://github.com/gladoffice/gladoffice/releases/download/v#{version}/GladOffice-linux-x86_64.AppImage"
  name "GladOffice"
  desc "Office suite for documents, spreadsheets, slides, PDF, design and media"
  homepage "https://gladoffice.com/"

  livecheck do
    skip "Written by GladOffice's own release"
  end

  auto_updates true
  depends_on arch: :x86_64
  depends_on :linux

  app_image "GladOffice-linux-x86_64.AppImage", target: "GladOffice.AppImage"

  zap trash: [
    "~/.cache/gladoffice-updater",
    "~/.config/GladOffice",
  ]
end
