// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'ลงชื่อเข้าใช้ด้วย {service}',
  useToken: 'ใช้โทเค็นการเข้าถึงแทน',
  signedInAs: 'ลงชื่อเข้าใช้ในชื่อ {name}',
  signedIn: 'ลงชื่อเข้าใช้แล้ว',
  signOut: 'ลงชื่อออก',
  enterCode: 'ป้อนรหัสนี้ที่ GitHub:',
  copy: 'คัดลอก',
  copied: 'คัดลอกแล้ว',
  openService: 'เปิด {service}',
  waiting: 'กำลังรอ {service}…',
  cancel: 'ยกเลิก',
  goBack: 'กลับไปที่ GladOffice คุณปิดหน้านี้ได้',
  session: 'ใช้พวงกุญแจของระบบไม่ได้: การลงชื่อเข้าใช้จะคงอยู่จนกว่าคุณจะปิด GladOffice',
  failedDenied: 'การลงชื่อเข้าใช้ถูกปฏิเสธ',
  failedExpired: 'หมดเวลาสำหรับการลงชื่อเข้าใช้ ลองอีกครั้ง',
  failedPort:
    'โปรแกรมอื่นในคอมพิวเตอร์เครื่องนี้ขัดขวางการลงชื่อเข้าใช้ ปิดโปรแกรมนั้นหรือใช้โทเค็นการเข้าถึง',
  failedOffline: 'ติดต่อ {service} ไม่ได้ ตรวจสอบการเชื่อมต่อของคุณ',
  failedBusy: '{service} กำลังไม่ว่าง ลองอีกครั้งภายหลัง',
  failed: 'ลงชื่อเข้าใช้ไม่สำเร็จ: {error}',
  signedOut: 'การลงชื่อเข้าใช้ของคุณสิ้นสุดแล้ว โปรดลงชื่อเข้าใช้อีกครั้ง',
  repository: 'รีโพซิทอรี',
  chooseRepository: 'เลือกรีโพซิทอรี',
  loading: 'กำลังโหลด…',
  createRepository: 'สร้างรีโพซิทอรี',
  allowRepository: 'อนุญาตให้ GladOffice ใช้รีโพซิทอรี',
  noRepository:
    'GladOffice ยังไม่ได้รับอนุญาตให้ใช้รีโพซิทอรีใดเลย เลือกรีโพซิทอรีที่ GitHub หรือสร้างขึ้นก่อน',
  repositoryRefused:
    'GladOffice ไม่ได้รับอนุญาตให้เขียนลงรีโพซิทอรีนี้ เลือกผ่าน “อนุญาตให้ GladOffice ใช้รีโพซิทอรี”',
  account: 'บัญชี',
  chooseAccount: 'เลือกบัญชี',
  accountRefused: 'Cloudflare ไม่อนุญาต ลงชื่อออก แล้วลงชื่อเข้าใช้บัญชีที่ถูกต้อง',
  tokenPage: 'เปิดหน้าโทเค็นที่ GitHub',
  tokenRepository: 'เลือกรีโพซิทอรีในหน้านั้นแล้วสร้างโทเค็น',
  tokenPaste: 'วางโทเค็นที่นี่',
  importSteps: 'เลือก GitHub และ {repository} ในหน้านั้น แล้วกด Save and Deploy',
} satisfies Record<keyof typeof en, string>
