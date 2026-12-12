// SPDX-License-Identifier: Apache-2.0
// The language files the app serves (`apps/pdf/assets/tessdata`), pinned for the command line,
// which downloads them from our own site and checks each one before use (docs/spec/pdf-agent.md,
// OCR without the app). `apps/pdf/tests/engine/tessdata-pins.test.ts` keeps them equal to the
// shipped files; the folder is named as `tessdataFolder()` in apps/pdf/vite.gladoffice.ts names it.

export const TESSDATA_FOLDER = 'pdf/tessdata/ace960cf33df/'

export const TESSDATA_SHA256: Readonly<Record<string, string>> = {
  ara: '588433010757ee22481757818f3cbf610cda08357b9f1376498b819a70a1701b',
  ces: '164546aa48732cc07a7bd1ec6c9a27d4f0ff81b468467a176d6ca46562687e93',
  chi_sim: '9f98e06ec77da375022f6cb1935189461f15f2ad7034f0efe1a32aabd159a184',
  chi_tra: '3caead371dcd4702d141b8f7354eeb7815cbbe1cfc18607a9471f1bad34e04c3',
  deu: '32394d894594dad5510e335a5feb4f57198b90165218f0b7e6ef16ef5eda825b',
  eng: 'a2c2d1cbab82a9197f71a934fa2655c9f92e027405141b96135daddab0b93095',
  fra: 'e326558d598ca84ca3b8816ffe19676b2d957b25d090ca0f5dbb93ffa3943bfc',
  heb: '9ad5579afd280f8bde0608051cff18ee9bbe06dca20692328ab58e3533bd367c',
  hin: '2e8e4516ac16abcdbca15377cca8ba90da8931f5b54510bb758931965baf61c2',
  ind: '5afb14e5ba2b1e0ca1184bb40ea1b99832b7e7cf3c17d2489af5d1d6adda6e68',
  ita: '8e4e747b4df81dca50606f276e190cefa4afab006f65de0b4c4a397e9dba76c8',
  jpn: '3080f8b703c63c30014fa5cab85c0f82b9405fcf58804a7eb6046ab10acbe791',
  kor: 'cb81fa060b81451ec0f9c547bbc38cd16b7567b4635856054d941e7695d68e7e',
  msa: 'fc6a7a3a22872375666549b8cf137e1fc1ca0042ee1e23164bc223675adecf5d',
  nld: 'a9a21c8995b7bd4e7ec348aeb880b3eb7178f50a60b638de7deedaf682ace65c',
  pol: '4879b79fbbf9b774660f973b5f5ab39ec1f536b3f86146c961ddc76550d5569b',
  por: '8b875b5cedb7fc753eb01173df3b469c694c8bcb649180a351a13ebd18ab1832',
  rus: 'a1e768fac7e00a4b0626f76dc809682730fd1fce85b0901d91d0108738618a31',
  spa: 'bd6a522423eea13e0b4b58d38c3e62af1c6304f19f8059d4477a3fff8e2ff5cb',
  tha: 'fbdc01db105163a9c9d047b998083a1fb55a6d1251d88fd3149a986f78896720',
  vie: '00b7923a39095ddebf8e871e73a07b93c74a808bf9b0879c5e0da3ce66d01d1f',
}
