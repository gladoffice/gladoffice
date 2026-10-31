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
    openLibraryPiece,
  } from '../lib/music-library.svelte'
</script>

<MusicLibrary
  lang={currentLang()}
  onOpen={openLibraryPiece}
  onClose={musicLibraryClosed}
  params={musicLibrary.params}
  focusSearch={musicLibrary.search}
  onParamsChange={musicLibraryViewChanged}
  base={MUSIC_LIBRARY_ROUTE}
/>
