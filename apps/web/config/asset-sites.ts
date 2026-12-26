// SPDX-License-Identifier: Apache-2.0
// The files a build serves from the asset sites beside dist (templates, pictures, fonts,
// the music library) or, without them, from dist itself; with the heavy files (Remove
// Background, the onnxruntime-web runtime, speech) and the office converter's files (docs/spec/architecture.md, Templates, Pictures site, Fonts site).
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  musicLibraryOut,
  writeMusicLibrary,
  writeSvgLibrary,
  writeSvgSamples,
} from './music-library'
import {
  allowSiteFetch,
  allowTemplateImages,
  writeTemplateFiles,
  writeTemplateSite,
} from './template-site'
import { allowFontSite, writeFontFiles, writeFontSites } from './font-site'
import { shelfTemplates, writeCardPictures } from './card-pictures'
import { allowPictureSite, writePictureSites } from './picture-site'
import { writeStylepickData } from './stylepick-data'
import { writeConverterFiles } from './convert-files'
import { cutoutFiles, modelDownloads, ortFiles, speechFiles } from './heavy-files'
import {
  cardPictures,
  fontSiteDirs,
  fontsUrls,
  hostedFonts,
  imagesUrls,
  musicLibrary,
  musicUrl,
  outDir,
  ownFonts,
  ownTemplates,
  pictureSiteDirs,
  repoRoot,
  sparse,
  styleData,
  svgLibrary,
  svgSamples,
  templatePictures,
  templateSiteDir,
  templatesUrl,
  writeModelLibrary,
  writeGeoFiles,
  writeSpellDictionaries,
} from './build-env'

/** The asset sites a build has, beside dist, with dist/_headers allowing them. */
export function writeAssetSites(): void {
  if (templatesUrl) {
    // the template site's pictures (when no picture site serves them), the model
    // library's and the SVG samples' thumbnails, and the samples themselves
    const headers = resolve(outDir, '_headers')
    let main = allowSiteFetch(readFileSync(headers, 'utf8'), templatesUrl)
    if (musicUrl) main = allowSiteFetch(main, musicUrl)
    main = allowTemplateImages(main, templatesUrl)
    // the video cards' clips (architecture.md, Templates, Motion previews)
    main = allowTemplateImages(main, templatesUrl, 'media-src')
    writeFileSync(headers, main)
    const count = writeTemplateSite(resolve(repoRoot, 'packages/templates'), templateSiteDir, {
      pictures: !imagesUrls && !sparse,
    })
    const styles = writeStylepickData(styleData.data(), templateSiteDir)
    // the music library beside the templates, or on its own origin (music-library.md)
    const music = writeMusicLibrary(
      musicLibrary,
      musicLibraryOut(repoRoot, templateSiteDir, musicUrl),
    )
    const models =
      writeModelLibrary(resolve(templateSiteDir, 'models')) +
      writeGeoFiles(resolve(templateSiteDir, 'geo'))
    const samples = writeSvgSamples(svgSamples, resolve(templateSiteDir, 'svg'))
    const svgAssets = writeSvgLibrary(svgLibrary, resolve(templateSiteDir, 'svg', 'library'))
    console.log(
      `\nTemplate site for ${templatesUrl}: ${count + styles + music + models + samples + svgAssets} files in ${templateSiteDir}`,
    )
  }
  if (imagesUrls) {
    const headers = resolve(outDir, '_headers')
    let next = readFileSync(headers, 'utf8')
    for (const url of imagesUrls) next = allowPictureSite(next, url)
    writeFileSync(headers, next)
    const counts = sparse ? [] : writePictureSites(templatePictures, pictureSiteDirs)
    counts.forEach((count, n) =>
      console.log(`\nPicture site for ${imagesUrls![n]}: ${count} files in ${pictureSiteDirs[n]}`),
    )
  }
  if (fontsUrls) {
    const sites = fontsUrls
    const headers = resolve(outDir, '_headers')
    let next = readFileSync(headers, 'utf8')
    for (const url of sites) next = allowFontSite(next, url)
    writeFileSync(headers, next)
    writeFontSites(hostedFonts, fontSiteDirs, sites).forEach((count, n) =>
      console.log(`\nFont site for ${sites[n]}: ${count} files in ${fontSiteDirs[n]}`),
    )
    const dict = resolve(fontSiteDirs[0]!, 'dict')
    console.log(`Spelling dictionaries: ${writeSpellDictionaries(dict)} files in ${dict}`)
  }
}

/**
 * The template and font files when there is no site for them, Remove Background's files and
 * the office converter: written after the build version is hashed and its report measured.
 */
export async function writeLastFiles(): Promise<void> {
  if (cardPictures) {
    const templates = shelfTemplates(resolve(repoRoot, 'packages/templates'))
    const count = await writeCardPictures(
      templates,
      templatePictures,
      resolve(outDir, cardPictures),
    )
    console.log(`Home's card pictures: ${count} files in ${cardPictures}`)
  }
  // The template files, when there is no template site: written last, like the
  // converter below, so they are neither precached nor hashed into the version nor
  // measured; the service worker keeps them in its template cache once fetched.
  if (!templatesUrl) {
    const count = writeTemplateFiles(
      resolve(repoRoot, 'packages/templates'),
      resolve(outDir, ownTemplates),
      { pictures: !imagesUrls && !sparse },
    )
    const styles = writeStylepickData(styleData.data(), resolve(outDir, ownTemplates))
    const music = writeMusicLibrary(
      musicLibrary,
      musicLibraryOut(repoRoot, resolve(outDir, ownTemplates), musicUrl),
    )
    const models =
      writeModelLibrary(resolve(outDir, ownTemplates, 'models')) +
      writeGeoFiles(resolve(outDir, ownTemplates, 'geo'))
    const samples = writeSvgSamples(svgSamples, resolve(outDir, ownTemplates, 'svg'))
    const svgAssets = writeSvgLibrary(svgLibrary, resolve(outDir, ownTemplates, 'svg', 'library'))
    console.log(
      `Templates: ${count + styles} files, the music library's ${music}, the model library's and the maps' ${models}, the SVG samples' ${samples} and the SVG library's ${svgAssets} in ${resolve(outDir, ownTemplates)}`,
    )
  }
  // The font files, when there is no font site: written last for the same reasons.
  if (!fontsUrls) {
    const count = writeFontFiles(hostedFonts, resolve(outDir, ownFonts))
    console.log(`Fonts: ${count} files in ${resolve(outDir, ownFonts)}`)
  }
  // Remove Background's model, the onnxruntime-web runtime and speech's files, loaded on
  // first use: written last for the same reasons (config/heavy-files.ts; docs/spec/
  // architecture.md, Heavy files on use). Speech's are absent when packages/tts/files/ is.
  for (const files of [cutoutFiles, ortFiles, speechFiles])
    console.log(`Heavy files: ${files.write(outDir)} in ${files.folder() || `no ${files.path}/`}`)
  // the models downloaded on their own: on the site, never in the desktop and mobile apps'
  // build (GLADOFFICE_MODELS_URL), which downloads them from it (docs/spec/desktop.md)
  if (!process.env.GLADOFFICE_MODELS_URL)
    console.log(`Models on their own: ${modelDownloads.write(outDir)} pieces in models/`)
  // The office-format converter (tools/lo-wasm/package.mjs output), when given: written
  // last, in packed pieces under the host's file limit (config/convert-files.ts), so
  // it is not precached, not hashed into the build version and not measured (hundreds
  // of MB, loaded only when a legacy file is opened; the worker keeps it once used).
  // Without one, a manifest that lists no modules.
  const modules = writeConverterFiles(
    process.env.GLADOFFICE_CONVERT_DIR,
    resolve(outDir, 'convert'),
    resolve(repoRoot, 'tools/lo-wasm/runtime'),
  )
  console.log(`Converter: ${modules.join(', ') || 'none'}`)
}
