// SPDX-License-Identifier: Apache-2.0
import type { AiPanelStrings } from './en'

export default {
  settingsSummary: 'ผู้ให้บริการ AI และการตั้งค่าคีย์ในเครื่อง',
  byokTitle: 'ใช้คีย์ของคุณเอง',
  byokNote:
    'GladOffice ไม่มีเซิร์ฟเวอร์ AI บัญชี หรือเครดิต มีเพียง “ส่ง” และ “ทดสอบการเชื่อมต่อ” เท่านั้นที่ติดต่อผู้ให้บริการที่คุณเลือก ซึ่งผู้ให้บริการอาจคิดค่าใช้จ่ายในการใช้งาน',
  provider: 'ผู้ให้บริการ',
  customProvider: 'กำหนดเองที่เข้ากันได้กับ OpenAI',
  customBaseUrl: 'URL หลักของ API ที่กำหนดเอง',
  hostsLabel: 'โฮสต์อื่นที่แอปเชื่อมต่อได้ (หนึ่งรายการต่อบรรทัด)',
  hostsNote: 'โฮสต์ที่เพิ่มจะมีผลหลังจากโหลดหน้านี้ใหม่',
  hostNotAllowed:
    'หน้านี้ไม่ได้รับอนุญาตให้เชื่อมต่อกับ {host} ให้เพิ่มไว้ใน “โฮสต์อื่นที่แอปเชื่อมต่อได้” แล้วโหลดหน้านี้ใหม่',
  modelId: 'รหัสโมเดล',
  modelPlaceholder: 'ใช้รหัสโมเดลจากผู้ให้บริการของคุณ',
  apiKey: 'คีย์ API',
  remember: 'จดจำคีย์ของฉันในเบราว์เซอร์นี้',
  rememberNote:
    'ไม่เลือก: เก็บในหน่วยความจำเท่านั้น และจะถูกล้างเมื่อปิดหรือโหลดหน้านี้ใหม่ เลือก: เก็บแบบไม่เข้ารหัสในโปรไฟล์เบราว์เซอร์นี้จนกว่าคุณจะลบคีย์ที่จดจำไว้หรือล้างข้อมูลเว็บไซต์ สคริปต์จากต้นทางนี้และส่วนขยายเบราว์เซอร์อาจเข้าถึงได้ ห้ามใช้คีย์ที่ใช้ร่วมกัน',
  useSettings: 'ใช้การตั้งค่านี้',
  forgetKey: 'ลบคีย์ที่จดจำไว้',
  askTitle: 'ถาม AI',
  storageUnavailable:
    'ใช้พื้นที่จัดเก็บของเบราว์เซอร์ไม่ได้ แต่ยังใช้คีย์ในหน่วยความจำได้หากได้รับอนุญาต',
  savedRemembered:
    'บันทึกในเบราว์เซอร์นี้แล้ว จะไม่มีการส่งอะไรจนกว่าคุณจะกด “ส่ง” หรือ “ทดสอบการเชื่อมต่อ”',
  savedSession:
    'พร้อมใช้งาน คีย์จะอยู่จนกว่าจะปิดหรือโหลดหน้านี้ใหม่ จะไม่มีการส่งอะไรจนกว่าคุณจะกด “ส่ง” หรือ “ทดสอบการเชื่อมต่อ”',
  sessionNotStored:
    'พร้อมใช้สำหรับเซสชันนี้ ไม่ได้จัดเก็บคีย์ใหม่ แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่ในพื้นที่จัดเก็บของเบราว์เซอร์และกลับมาหลังโหลดใหม่ ล้างข้อมูลของเว็บไซต์นี้ในการตั้งค่าเบราว์เซอร์เพื่อลบออก',
  saveFailed: 'บันทึกการตั้งค่าไม่ได้',
  forgotten: 'ล้างคีย์แล้ว',
  forgetPartial:
    'ปิดใช้คีย์สำหรับหน้านี้แล้ว แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่ในพื้นที่จัดเก็บของเบราว์เซอร์ ล้างข้อมูลของเว็บไซต์นี้ในการตั้งค่าเบราว์เซอร์เพื่อลบออก',
  forgetFailed:
    'ล้างพื้นที่จัดเก็บของเบราว์เซอร์ไม่ได้ โปรดล้างข้อมูลของเว็บไซต์นี้ในการตั้งค่าเบราว์เซอร์',
  help_anthropic:
    'คำขอจะส่งตรงไปที่ api.anthropic.com คีย์ของคุณและข้อความที่คุณส่งจะไปที่นั่นเท่านั้น',
  help_openai:
    'คำขอจะส่งตรงไปที่ api.openai.com คีย์จะอยู่ในเบราว์เซอร์นี้ ซึ่งสคริปต์และส่วนขยายอื่นในเว็บไซต์นี้อาจอ่านได้ ดังนั้นควรใช้คีย์ที่คุณเพิกถอนได้',
  help_gemini:
    'คำขอจะส่งตรงไปที่ generativelanguage.googleapis.com คีย์จะส่งไปในส่วนหัว ไม่เคยอยู่ในที่อยู่',
  help_custom:
    'สำหรับบริการใดก็ตามที่ทำงานเหมือน API แชตของ OpenAI ป้อน URL หลักของบริการ ซึ่งมักลงท้ายด้วย /v1 บริการต้องรับคำขอจากหน้าเว็บได้ หากรับไม่ได้ “ทดสอบการเชื่อมต่อ” จะแจ้งให้ทราบ http:// แบบธรรมดาใช้ได้เฉพาะ localhost',
  error_provider: 'โปรดเลือกผู้ให้บริการ AI ที่รองรับ',
  error_key: 'โปรดป้อนคีย์ API ของคุณเอง',
  error_model: 'โปรดป้อนรหัสโมเดลจากผู้ให้บริการของคุณ',
  error_modelSpaces: 'รหัสโมเดลต้องไม่มีช่องว่าง',
  error_baseUrl: 'โปรดป้อน URL หลักของบริการแบบเต็ม เช่น https://api.example.com/v1',
  error_ipv6:
    'สำหรับปลายทาง HTTP ในเครื่อง ให้ใช้ http://localhost หรือ http://127.0.0.1 นโยบายความปลอดภัยของเบราว์เซอร์บล็อก HTTP ผ่าน IPv6',
  error_https: 'ปลายทางที่กำหนดเองต้องใช้ HTTPS (หรือ HTTP บน localhost)',
  error_endpointParts: 'ปลายทางต้องไม่มีข้อมูลรับรอง พารามิเตอร์คิวรี หรือแฟรกเมนต์',
  instructionsTitle: 'คำสั่ง',
  instructionsNote:
    'คำสั่งถาวรที่ AI ปฏิบัติตามในตัวแก้ไขหนึ่ง เช่น รูปแบบตัวเลขหรือกฎของแบรนด์ คำสั่งจะเก็บไว้ในเบราว์เซอร์นี้และส่งไปพร้อมทุกคำขอจากตัวแก้ไขนั้น',
  instructionsEditor: 'ตัวแก้ไข',
  instructionsText: 'คำสั่งสำหรับตัวแก้ไขนี้',
  instructionsPlaceholder: 'ตัวอย่าง: ใช้วันที่แบบ ISO และทศนิยมสองตำแหน่ง',
  saveInstructions: 'บันทึกคำสั่ง',
  instructionsSaved: 'บันทึกในเบราว์เซอร์นี้แล้ว',
  instructionsFailed: 'ไม่สามารถบันทึกคำสั่งได้',
  editor_docs: 'เอกสาร',
  editor_sheets: 'สเปรดชีต',
  editor_slides: 'งานนำเสนอ',
  editor_pdf: 'PDF',
  editor_design: 'ดีไซน์ เว็บไซต์ และแอป',
  editor_code: 'โค้ดและข้อความ',
  editor_music: 'ดนตรี',
  editor_svg: 'SVG',
  editor_scene3d: '3D',
  rememberDesktop: 'จดจำคีย์ของฉันในพวงกุญแจของระบบ',
  rememberNoteDesktop:
    'ไม่เลือก: เก็บในหน่วยความจำเท่านั้น และจะถูกล้างเมื่อปิด GladOffice หรือโหลดหน้าต่างนี้ใหม่ เลือก: เก็บในพวงกุญแจของระบบ (Keychain บน macOS, Credential Manager บน Windows, Secret Service บน Linux) จนกว่าคุณจะลบคีย์ที่จดจำไว้ ห้ามใช้คีย์ที่ใช้ร่วมกัน',
  storageUnavailableDesktop: 'ใช้พวงกุญแจของระบบไม่ได้ แต่ยังใช้คีย์ในหน่วยความจำได้',
  savedRememberedDesktop:
    'บันทึกในพวงกุญแจของระบบแล้ว จะไม่มีการส่งอะไรจนกว่าคุณจะกด “ส่ง” หรือ “ทดสอบการเชื่อมต่อ”',
  sessionNotStoredDesktop:
    'พร้อมใช้สำหรับเซสชันนี้ ไม่ได้จัดเก็บคีย์ใหม่ แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่ในพวงกุญแจของระบบและกลับมาหลังเริ่มต้นใหม่ ลบรายการของ GladOffice ในแอปพวงกุญแจเพื่อลบออก',
  forgetPartialDesktop:
    'ปิดใช้คีย์ในหน้าต่างนี้แล้ว แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่ในพวงกุญแจของระบบ ลบรายการของ GladOffice ในแอปพวงกุญแจเพื่อลบออก',
  forgetFailedDesktop: 'ล้างพวงกุญแจของระบบไม่ได้ โปรดลบรายการของ GladOffice ในแอปพวงกุญแจ',
  help_customDesktop:
    'สำหรับบริการใดก็ตามที่ทำงานเหมือน API แชตของ OpenAI ป้อน URL หลักของบริการ ซึ่งมักลงท้ายด้วย /v1 http:// แบบธรรมดาใช้ได้เฉพาะ localhost',
  instructionsNoteApp:
    'คำสั่งถาวรที่ AI ปฏิบัติตามในตัวแก้ไขหนึ่ง เช่น รูปแบบตัวเลขหรือกฎของแบรนด์ คำสั่งจะเก็บไว้ใน GladOffice บนอุปกรณ์นี้และส่งไปพร้อมทุกคำขอจากตัวแก้ไขนั้น',
  instructionsSavedApp: 'บันทึกบนอุปกรณ์นี้แล้ว',
  rememberMobile: 'จดจำคีย์ของฉันบนอุปกรณ์นี้',
  rememberNoteMobile:
    'ไม่เลือก: เก็บในหน่วยความจำเท่านั้น และจะถูกล้างเมื่อปิด GladOffice เลือก: เก็บในที่เก็บข้อมูลที่ปลอดภัยของอุปกรณ์นี้ (Android Keystore หรือ iOS Keychain) จนกว่าคุณจะลบคีย์ที่จดจำไว้ ห้ามใช้คีย์ที่ใช้ร่วมกัน',
  storageUnavailableMobile:
    'ใช้ที่เก็บข้อมูลที่ปลอดภัยบนอุปกรณ์นี้ไม่ได้ แต่ยังใช้คีย์ในหน่วยความจำได้',
  savedRememberedMobile:
    'บันทึกในที่เก็บข้อมูลที่ปลอดภัยของอุปกรณ์นี้แล้ว จะไม่มีการส่งอะไรจนกว่าคุณจะกด “ส่ง” หรือ “ทดสอบการเชื่อมต่อ”',
  sessionNotStoredMobile:
    'พร้อมใช้สำหรับเซสชันนี้ ไม่ได้จัดเก็บคีย์ใหม่ แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่บนอุปกรณ์นี้และกลับมาหลังเริ่มต้นใหม่ ล้างที่เก็บข้อมูลของ GladOffice ในการตั้งค่าอุปกรณ์เพื่อลบออก',
  forgetPartialMobile:
    'ปิดใช้คีย์ไว้ก่อนแล้ว แต่คีย์ที่บันทึกไว้ก่อนหน้าอาจยังอยู่บนอุปกรณ์นี้ ล้างที่เก็บข้อมูลของ GladOffice ในการตั้งค่าอุปกรณ์เพื่อลบออก',
  forgetFailedMobile:
    'ล้างที่เก็บข้อมูลที่ปลอดภัยบนอุปกรณ์นี้ไม่ได้ โปรดล้างที่เก็บข้อมูลของ GladOffice ในการตั้งค่าอุปกรณ์',
  help_customMobile:
    'สำหรับบริการใดก็ตามที่ทำงานเหมือน API แชตของ OpenAI ป้อน URL หลักของบริการ ซึ่งมักลงท้ายด้วย /v1 http:// แบบธรรมดาใช้ได้เฉพาะ localhost',
  // Presets, thinking and Test connection (docs/spec/ai.md, Settings).
  help_deepseek:
    'คำขอจะส่งตรงไปที่ api.deepseek.com สร้างคีย์ได้ที่ platform.deepseek.com deepseek-flash อ่านรูปภาพได้ จึงดูหน้าที่เรนเดอร์แล้วได้ ส่วน deepseek-v4-pro อ่านได้เฉพาะข้อความ',
  help_openrouter:
    'คำขอจะส่งตรงไปที่ openrouter.ai ซึ่งจะส่งต่อให้โมเดลที่คุณเลือก สร้างคีย์ได้ที่ openrouter.ai “ทดสอบการเชื่อมต่อ” จะแสดงรายการรหัสโมเดลของบริการนี้',
  thinkingMode: 'การคิด',
  thinkingAuto: 'อัตโนมัติ (ตามตัวแก้ไข)',
  thinkingOn: 'เปิดเสมอ',
  thinkingOff: 'ปิดเสมอ',
  thinkingModeNote:
    'การคิดช้ากว่าแต่ผิดพลาดน้อยลง โหมดอัตโนมัติจะให้โมเดลคิดในเอกสาร สเปรดชีต PDF และโค้ด ซึ่งต้องการความแม่นยำ และตอบเร็วขึ้นในดีไซน์ เว็บไซต์ แอป งานนำเสนอ และดนตรี',
  pictures: 'โมเดลนี้อ่านรูปภาพได้',
  picturesNote:
    'เลือกตัวเลือกนี้หากโมเดลรับรูปภาพได้ (หน้าที่เรนเดอร์แล้ว รูปภาพที่แนบ คำอธิบายประกอบ) “ทดสอบการเชื่อมต่อ” จะเลือกให้เองเมื่อผู้ให้บริการระบุ',
  modelReadsPictures: 'อ่านรูปภาพได้',
  modelTextOnly: 'ข้อความเท่านั้น',
  testConnection: 'ทดสอบการเชื่อมต่อ',
  testing: 'กำลังทดสอบการเชื่อมต่อ…',
  testOk: 'เชื่อมต่อแล้ว คีย์ใช้งานได้ และโมเดล “{model}” พร้อมใช้งาน',
  testPictures: 'โมเดลนี้อ่านรูปภาพได้ จึงดูหน้าที่เรนเดอร์แล้วได้',
  testNoPictures: 'โมเดลนี้อ่านรูปภาพไม่ได้ จึงดูหน้าที่เรนเดอร์แล้วไม่ได้',
  testModelMissing:
    'เชื่อมต่อแล้วและคีย์ใช้งานได้ แต่ผู้ให้บริการนี้ไม่มีโมเดล “{model}” ในรายการ เลือกรหัสโมเดลใดรหัสหนึ่งของผู้ให้บริการ',
  // What went wrong with a provider request (docs/spec/ai.md, Provider problems).
  problem_key: 'ผู้ให้บริการปฏิเสธคีย์ API ตรวจสอบว่าคุณคัดลอกคีย์ครบทั้งหมดและคีย์ยังใช้งานได้',
  problem_rateLimit:
    'ถึงขีดจำกัดอัตราหรือโควตาของผู้ให้บริการแล้ว รอสักครู่ หรือตรวจสอบแพ็กเกจและยอดคงเหลือของคุณกับผู้ให้บริการ',
  problem_notFound:
    'ไม่พบสิ่งใดที่ที่อยู่นี้ ตรวจสอบ URL หลัก: ปกติจะลงท้ายด้วย /v1 โดยไม่มี /chat/completions',
  problem_model: 'ผู้ให้บริการไม่รู้จักรหัสโมเดลนี้ ตรวจสอบรหัสโมเดลในการตั้งค่า AI',
  problem_tooLarge: 'คำขอใหญ่เกินไปสำหรับโมเดล เริ่มการสนทนาใหม่ หรือแนบไฟล์ให้น้อยลงหรือเล็กลง',
  problem_badRequest:
    'ผู้ให้บริการปฏิเสธคำขอ ตรวจสอบรหัสโมเดลในการตั้งค่า AI โมเดลบางตัวไม่รับรูปภาพหรือเครื่องมือ',
  problem_server: 'ผู้ให้บริการมีปัญหาทางฝั่งของตน ลองอีกครั้งในอีกสักครู่',
  problem_unreachable:
    'ติดต่อผู้ให้บริการไม่ได้ ตรวจสอบการเชื่อมต่อและที่อยู่ของคุณ บริการบางอย่างไม่รับคำขอจากหน้าเว็บ',
  problem_unreachableDesktop:
    'ติดต่อผู้ให้บริการไม่ได้ ตรวจสอบการเชื่อมต่อและที่อยู่ในการตั้งค่า AI',
  problem_connectionLost: 'การเชื่อมต่อกับผู้ให้บริการขาดหายก่อนที่คำตอบจะเสร็จ ลองอีกครั้ง',
  problem_invalidResponse:
    'ผู้ให้บริการส่งคำตอบที่ GladOffice อ่านไม่ได้ ลองอีกครั้ง หากยังเกิดซ้ำ ให้ลองใช้โมเดลอื่น',
  localAgent: 'เอเจนต์ในเครื่อง (ACP)',
  help_acp:
    'ใช้เอเจนต์เขียนโค้ดที่คุณติดตั้งและเข้าสู่ระบบไว้บนคอมพิวเตอร์เครื่องนี้ ค่าใช้งานรวมอยู่ในแพ็กเกจของเอเจนต์นั้น GladOffice จะเรียกใช้เอเจนต์เมื่อคุณกด “ส่ง” เท่านั้น',
  acpAgent: 'เอเจนต์',
  acpCustomAgent: 'เอเจนต์แบบกำหนดเอง',
  acpCommand: 'คำสั่ง',
  acpTermsNote: 'การใช้เอเจนต์ที่นี่อยู่ภายใต้ข้อกำหนดของผู้ให้บริการรายนั้น',
  acpChecking: 'กำลังค้นหาเอเจนต์…',
  acpFound: 'พบแล้ว: {path}',
  acpNotFound: 'ไม่พบเอเจนต์บนคอมพิวเตอร์เครื่องนี้ วิธีติดตั้ง:',
  acpLogin: 'จากนั้นเข้าสู่ระบบ:',
  acpNeedsExtension: 'ต้องใช้ส่วนขยายเบราว์เซอร์และตัวเชื่อมต่อของ GladOffice',
  acpConnectorLink: 'รับส่วนขยายและตัวเชื่อมต่อ',
  acpSetup: 'จากนั้นตั้งค่าตัวเชื่อมต่อ:',
  acpNeedsConnector: 'ต้องใช้ตัวเชื่อมต่อของ GladOffice ให้ตั้งค่าดังนี้:',
  copyCommand: 'คัดลอก',
  commandCopied: 'คัดลอกแล้ว',
  error_agent: 'เลือกเอเจนต์ในเครื่อง',
  acpProblem_noHost:
    'หากต้องการใช้เอเจนต์ในเครื่อง ให้ใช้ส่วนขยายเบราว์เซอร์และตัวเชื่อมต่อของ GladOffice หรือใช้แอปเดสก์ท็อป ดูการตั้งค่า AI',
  acpProblem_notFound: 'ไม่พบคำสั่งเรียกใช้เอเจนต์บนคอมพิวเตอร์เครื่องนี้ ดูการตั้งค่า AI',
  acpProblem_noConnector:
    'เอเจนต์เชื่อมต่อกับ GladOffice ไม่ได้ เพราะยังไม่ได้ตั้งค่าตัวเชื่อมต่อ ดูการตั้งค่า AI',
  acpProblem_start: 'เอเจนต์เริ่มทำงานไม่ได้หรือไม่ตอบสนอง',
  acpProblem_login: 'ต้องเข้าสู่ระบบเพื่อใช้เอเจนต์ ให้เข้าสู่ระบบผ่านเทอร์มินัลแล้วลองอีกครั้ง:',
  acpProblem_exited: 'เอเจนต์หยุดทำงานกะทันหัน ลองอีกครั้ง',
  acpProblem_refused: 'เอเจนต์ปฏิเสธคำขอ',
  acpProblem_protocol: 'เอเจนต์ส่งคำตอบที่ GladOffice อ่านไม่ได้',
  acpProblem_off:
    'Local agents are off, or this agent is not ticked. Turn it on in the GladOffice extension settings.',
  acpProblem_offDesktop:
    'Local agents are off, or this agent is not ticked. Turn it on in AI settings, under Local agents on this computer.',
  acpOff: 'Turn this on in the GladOffice extension settings.',
  acpOffDesktop: 'Turn this on below, under Local agents on this computer.',
  acpNoneTicked: 'Tick an agent in the GladOffice extension settings.',
  acpNoneTickedDesktop: 'Tick an agent below.',
  acpOpenSettings: 'Open extension settings',
  acpLocalTitle: 'Local agents on this computer',
  acpSwitch: 'Let GladOffice use local AI agents',
  acpNoticeLead:
    'When this is on, GladOffice pages can start the AI agents you tick below on this computer, and those agents use your account and subscription to edit your documents.',
  acpNoticeTrust:
    'You must trust gladoffice.com: code running on that site can start the agents you tick and answer their permission requests for you.',
  acpNoticeTerms:
    'Before using an agent, check that its provider’s terms allow your subscription to be used this way (by a third-party app). Some forbid it — for example Anthropic’s Claude subscriptions cannot be used here.',
  acpNoticeResponsible:
    'You are responsible for the consequences of breaking a provider’s terms (for example a limited or closed account).',
  acpNoticeTurnOff: 'Turn this off when you don’t need it.',
  acpUnderstand: 'I understand',
  acpAllowed: 'Agents GladOffice may start',
  acpSaveFailed: 'The setting could not be saved.',
  acpSaved: 'Saved.',
  acpSaveCancelled: 'Cancelled; nothing was changed.',
} satisfies AiPanelStrings
