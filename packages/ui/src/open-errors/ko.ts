// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword:
    '이 파일은 암호로 보호되어 있습니다. 먼저 Office에서 암호 없이 저장한 다음 여기에서 여세요.',
  converterOffline:
    '이 형식에는 문서 변환기가 필요한데 아직 이 기기에 없습니다. 인터넷에 한 번 연결해 다운로드한 다음 다시 시도하세요.',
  encryptionUnsupported:
    '이 파일은 GladOffice에서 열 수 없는 암호화 방식을 사용합니다. 먼저 Office에서 암호 없이 저장하세요.',
  encryptedDamaged: '암호로 보호된 이 파일은 손상되었습니다.',
  savedWithoutPassword:
    '{format} 파일은 암호 없이 저장되었습니다. Word, Excel, PowerPoint 파일만 암호를 유지할 수 있습니다.',
  textInPdfPicture:
    '이 텍스트는 페이지 이미지의 일부이므로 PDF에서 검색하거나 복사할 수 없습니다: {texts}',
} satisfies Record<keyof typeof en, string>
