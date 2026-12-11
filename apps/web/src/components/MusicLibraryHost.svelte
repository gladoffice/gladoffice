<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  // Loaded on first open: the music library's view and data never weigh on the shell's
  // initial bundle (docs/spec/music-library.md, Shell).
  import { MusicLibrary } from '@gladoffice/music-library/view'
  import { currentLang } from '../i18n/runtime.svelte'
  import { MUSIC_LIBRARY_ROUTE } from '../file-kind'
  import {
    musicLibrary,
    musicLibraryClosed,
    musicLibraryViewChanged,
    downloadLibraryFile,
    openLibraryPiece,
  } from '../lib/music-library.svelte'

  // the ticket of this opening (the host mounts with each): a piece downloading when the user
  // leaves it does nothing (libraries.md, 3)
  const ticket = musicLibrary.session
</script>

<MusicLibrary
  lang={currentLang()}
  onOpen={(piece) => openLibraryPiece(piece, ticket)}
  onDownload={downloadLibraryFile}
  onClose={musicLibraryClosed}
  params={musicLibrary.params}
  onParamsChange={musicLibraryViewChanged}
  base={MUSIC_LIBRARY_ROUTE}
/>
