// SPDX-License-Identifier: Apache-2.0
import type { OptimizeKey } from './en'

export default {
  'export.optimize.notice':
    'SVG ธรรมดาขนาดเล็กสำหรับเว็บ เมื่อเปิดไฟล์นี้อีกครั้ง ไทม์ไลน์ กระดูก และชื่อเลเยอร์จะหายไป',
  'export.optimize.precision': 'ความละเอียด',
  'export.optimize.precisionHint':
    'จำนวนตำแหน่งทศนิยมที่เก็บไว้ในพิกัดและขนาด ยิ่งน้อยไฟล์ยิ่งเล็ก แต่ถ้าน้อยเกินไปจะเห็นว่าจุดขยับ',
  'export.optimize.transformPrecision': 'ความละเอียดของการแปลง',
  'export.optimize.transformPrecisionHint':
    'จำนวนตำแหน่งทศนิยมที่เก็บไว้ในการแปลงและเมทริกซ์ของพาธ',
  'export.optimize.multipass': 'ลดขนาดหลายรอบ',
  'export.optimize.multipassHint': 'ลดขนาดซ้ำจนไฟล์ไม่เล็กลงอีก',
  'export.optimize.pretty': 'จัดโค้ดให้อ่านง่าย',
  'export.optimize.prettyHint': 'เยื้องมาร์กอัปให้อ่านง่ายขึ้น แต่ไฟล์จะใหญ่ขึ้น',
  'export.optimize.indent': 'การเยื้อง',
  'export.optimize.advanced': 'ขั้นสูง',
  'export.optimize.reset': 'คืนค่าเริ่มต้น',
  'export.optimize.info': 'เกี่ยวกับ {option}',
  'export.optimize.group.document': 'เอกสาร',
  'export.optimize.group.ids': 'id',
  'export.optimize.group.numbers': 'ตัวเลขและพาธ',
  'export.optimize.group.colours': 'สี',
  'export.optimize.group.styles': 'สไตล์',
  'export.optimize.group.structure': 'โครงสร้าง',
  'export.optimize.group.attributes': 'แอตทริบิวต์',
  'export.optimize.plugin.removeDoctype': 'ลบ doctype',
  'export.optimize.plugin.removeDoctypeHint': 'ลบบรรทัด <!DOCTYPE> ที่ SVG ไม่จำเป็นต้องใช้',
  'export.optimize.plugin.removeXMLProcInst': 'ลบบรรทัดประกาศ XML',
  'export.optimize.plugin.removeXMLProcInstHint': 'ลบบรรทัด <?xml …?> ที่ต้นไฟล์',
  'export.optimize.plugin.removeComments': 'ลบคอมเมนต์',
  'export.optimize.plugin.removeCommentsHint': 'ลบ <!-- comments -->',
  'export.optimize.plugin.removeMetadata': 'ลบข้อมูลเมตา',
  'export.optimize.plugin.removeMetadataHint':
    'ลบองค์ประกอบ <metadata> ที่เก็บข้อมูลการสร้างและสิทธิ์การใช้งาน',
  'export.optimize.plugin.removeEditorsNSData': 'ลบข้อมูลของตัวแก้ไข',
  'export.optimize.plugin.removeEditorsNSDataHint':
    'ลบแอตทริบิวต์และองค์ประกอบที่ Inkscape, Illustrator และตัวแก้ไขอื่นเพิ่มไว้ใช้เอง',
  'export.optimize.plugin.removeTitle': 'ลบชื่อเรื่อง',
  'export.optimize.plugin.removeTitleHint':
    'ลบ <title> ที่ใช้ในโปรแกรมอ่านหน้าจอและคำแนะนำเครื่องมือ ควรเก็บไว้เพื่อให้เข้าถึงภาพได้',
  'export.optimize.plugin.removeDesc': 'ลบคำอธิบายที่ว่าง',
  'export.optimize.plugin.removeDescHint':
    'ลบองค์ประกอบ <desc> ที่ว่างหรือระบุเพียงชื่อแอปที่สร้างไฟล์',
  'export.optimize.plugin.removeDimensions': 'ลบความกว้างและความสูง',
  'export.optimize.plugin.removeDimensionsHint':
    'ลบความกว้างและความสูงเพื่อให้รูปภาพปรับขนาดตามคอนเทนเนอร์ โดยเก็บ viewBox ไว้',
  'export.optimize.plugin.removeViewBox': 'ลบ viewBox',
  'export.optimize.plugin.removeViewBoxHint':
    'ลบ viewBox เมื่อมีขนาดเท่ากับความกว้างและความสูง รูปภาพจะปรับขนาดไม่ได้อีก',
  'export.optimize.plugin.cleanupIds': 'ย่อ id',
  'export.optimize.plugin.cleanupIdsHint':
    'ย่อ id และลบตัวที่ไม่ได้ใช้ โดยเก็บ id ที่สไตล์ชีตหรือสคริปต์อาจใช้งานไว้',
  'export.optimize.plugin.cleanupNumericValues': 'ปัดเศษตัวเลข',
  'export.optimize.plugin.cleanupNumericValuesHint':
    'ปัดเศษตัวเลขตามความละเอียดที่กำหนด และลบหน่วยเริ่มต้น เช่น px',
  'export.optimize.plugin.cleanupListOfValues': 'ปัดเศษรายการตัวเลข',
  'export.optimize.plugin.cleanupListOfValuesHint':
    'ปัดเศษตัวเลขในรายการด้วย เช่น พิกัดจุด viewBox และชุดค่าเส้นประ',
  'export.optimize.plugin.convertPathData': 'ย่อข้อมูลพาธ',
  'export.optimize.plugin.convertPathDataHint':
    'เขียนข้อมูลพาธด้วยคำสั่งแบบสัมพัทธ์และคำสั่งที่สั้นลง โดยปัดเศษตามความละเอียดที่กำหนด',
  'export.optimize.plugin.convertTransform': 'ย่อการแปลง',
  'export.optimize.plugin.convertTransformHint': 'รวมและย่อรายการการแปลง',
  'export.optimize.plugin.convertShapeToPath': 'แปลงรูปทรงเป็นพาธ',
  'export.optimize.plugin.convertShapeToPathHint':
    'แปลงสี่เหลี่ยมผืนผ้า เส้น และรูปหลายเหลี่ยมเป็นพาธ ตัวเลือกนี้ปิดไว้เป็นค่าเริ่มต้น เพราะรูปทรงที่มีแอนิเมชันจะหยุดเคลื่อนไหว',
  'export.optimize.plugin.convertEllipseToCircle': 'แปลงวงรีเป็นวงกลม',
  'export.optimize.plugin.convertEllipseToCircleHint': 'เขียนวงรีที่มีรัศมีเท่ากันเป็นวงกลม',
  'export.optimize.plugin.mergePaths': 'รวมพาธ',
  'export.optimize.plugin.mergePathsHint': 'รวมพาธที่อยู่ติดกันและมีรูปลักษณ์เหมือนกันเป็นพาธเดียว',
  'export.optimize.plugin.convertColors': 'ย่อรหัสสี',
  'export.optimize.plugin.convertColorsHint': 'เขียนสีในรูปแบบที่สั้นที่สุด เช่น #f00',
  'export.optimize.plugin.convertOneStopGradients': 'ใช้สีแทนการไล่สีจุดเดียว',
  'export.optimize.plugin.convertOneStopGradientsHint':
    'แทนการไล่สีที่มีจุดหยุดไล่สีเพียงจุดเดียวด้วยสีของจุดนั้น',
  'export.optimize.plugin.mergeStyles': 'รวมองค์ประกอบสไตล์',
  'export.optimize.plugin.mergeStylesHint': 'รวมองค์ประกอบ <style> หลายรายการเป็นรายการเดียว',
  'export.optimize.plugin.inlineStyles': 'ย้ายสไตล์เข้าองค์ประกอบ',
  'export.optimize.plugin.inlineStylesHint':
    'ย้ายกฎ CSS ที่ตรงกับองค์ประกอบเพียงรายการเดียวไปไว้ในแอตทริบิวต์ style ขององค์ประกอบนั้น ตัวเลือกนี้ปิดไว้เป็นค่าเริ่มต้น เพราะอาจเปลี่ยนรูปลักษณ์ของภาพวาด',
  'export.optimize.plugin.minifyStyles': 'ย่อโค้ดสไตล์',
  'export.optimize.plugin.minifyStylesHint':
    'ย่อ CSS ในองค์ประกอบ <style> และแอตทริบิวต์ style โดยเก็บแอนิเมชันไว้',
  'export.optimize.plugin.convertStyleToAttrs': 'แปลงสไตล์เป็นแอตทริบิวต์',
  'export.optimize.plugin.convertStyleToAttrsHint':
    'เขียนคุณสมบัติสไตล์เป็นแอตทริบิวต์เมื่อเขียนได้สั้นกว่า',
  'export.optimize.plugin.collapseGroups': 'ยุบกลุ่ม',
  'export.optimize.plugin.collapseGroupsHint':
    'ลบกลุ่มที่ไม่มีผล ตัวเลือกนี้ปิดไว้เป็นค่าเริ่มต้น เพราะจะทำให้แอนิเมชันตัวละครที่ใช้กระดูกทำงานผิดพลาด',
  'export.optimize.plugin.moveElemsAttrsToGroup': 'ย้ายแอตทริบิวต์ที่ใช้ร่วมกันไปไว้ที่กลุ่ม',
  'export.optimize.plugin.moveElemsAttrsToGroupHint':
    'ย้ายแอตทริบิวต์ที่องค์ประกอบลูกทุกตัวใช้ร่วมกันขึ้นไปไว้ที่กลุ่ม',
  'export.optimize.plugin.moveGroupAttrsToElems': 'ย้ายการแปลงของกลุ่มไปยังองค์ประกอบลูก',
  'export.optimize.plugin.moveGroupAttrsToElemsHint': 'ย้ายการแปลงจากกลุ่มลงไปยังพาธในกลุ่ม',
  'export.optimize.plugin.removeHiddenElems': 'ลบองค์ประกอบที่ซ่อน',
  'export.optimize.plugin.removeHiddenElemsHint':
    'ลบองค์ประกอบที่มองไม่เห็น ตัวเลือกนี้ปิดไว้เป็นค่าเริ่มต้น เพราะจะลบรูปทรงที่ถูกซ่อนไว้แล้วค่อย ๆ ปรากฏขึ้นด้วย',
  'export.optimize.plugin.removeEmptyContainers': 'ลบกลุ่มที่ว่าง',
  'export.optimize.plugin.removeEmptyContainersHint':
    'ลบกลุ่มและคอนเทนเนอร์อื่นที่ไม่มีอะไรอยู่ข้างใน',
  'export.optimize.plugin.removeUselessDefs': 'ลบนิยามที่ไม่ได้ใช้',
  'export.optimize.plugin.removeUselessDefsHint': 'ลบการไล่สี ลวดลาย และนิยามอื่นที่ไม่ได้ใช้',
  'export.optimize.plugin.removeEmptyText': 'ลบข้อความที่ว่าง',
  'export.optimize.plugin.removeEmptyTextHint': 'ลบองค์ประกอบข้อความที่ไม่มีข้อความอยู่ภายใน',
  'export.optimize.plugin.sortDefsChildren': 'เรียงนิยาม',
  'export.optimize.plugin.sortDefsChildrenHint': 'เรียงนิยามเพื่อให้บีบอัดไฟล์ได้เล็กลง',
  'export.optimize.plugin.cleanupAttrs': 'จัดช่องว่างในแอตทริบิวต์',
  'export.optimize.plugin.cleanupAttrsHint':
    'ลบการขึ้นบรรทัดใหม่และช่องว่างส่วนเกินในค่าแอตทริบิวต์',
  'export.optimize.plugin.removeDeprecatedAttrs': 'ลบแอตทริบิวต์ที่เลิกใช้',
  'export.optimize.plugin.removeDeprecatedAttrsHint':
    'ลบแอตทริบิวต์ที่เลิกใช้ในมาตรฐาน SVG เมื่อแอตทริบิวต์นั้นไม่มีผล',
  'export.optimize.plugin.removeUnknownsAndDefaults':
    'ลบแอตทริบิวต์ที่ไม่รู้จักและที่ใช้ค่าเริ่มต้น',
  'export.optimize.plugin.removeUnknownsAndDefaultsHint':
    'ลบแอตทริบิวต์ที่ SVG ไม่รู้จักและแอตทริบิวต์ที่ตั้งไว้เป็นค่าเริ่มต้น',
  'export.optimize.plugin.removeNonInheritableGroupAttrs': 'ลบแอตทริบิวต์ของกลุ่มที่ไม่มีผล',
  'export.optimize.plugin.removeNonInheritableGroupAttrsHint':
    'ลบแอตทริบิวต์ของกลุ่มที่องค์ประกอบลูกสืบทอดไม่ได้',
  'export.optimize.plugin.removeUselessStrokeAndFill': 'ลบเส้นขอบและสีเติมที่ไม่มีผล',
  'export.optimize.plugin.removeUselessStrokeAndFillHint':
    'ลบการตั้งค่าเส้นขอบและสีเติมที่ไม่ได้วาดอะไร',
  'export.optimize.plugin.cleanupEnableBackground': 'ลบ enable-background',
  'export.optimize.plugin.cleanupEnableBackgroundHint':
    'ลบแอตทริบิวต์ enable-background แบบเก่าเมื่อไม่มีตัวกรองที่ต้องใช้',
  'export.optimize.plugin.removeEmptyAttrs': 'ลบแอตทริบิวต์ที่ว่าง',
  'export.optimize.plugin.removeEmptyAttrsHint': 'ลบแอตทริบิวต์ที่มีค่าว่าง',
  'export.optimize.plugin.removeUnusedNS': 'ลบเนมสเปซที่ไม่ได้ใช้',
  'export.optimize.plugin.removeUnusedNSHint': 'ลบการประกาศเนมสเปซที่ไม่มีส่วนใดใช้งาน',
  'export.optimize.plugin.sortAttrs': 'เรียงแอตทริบิวต์',
  'export.optimize.plugin.sortAttrsHint':
    'เขียนแอตทริบิวต์ตามลำดับตายตัวเพื่อให้บีบอัดไฟล์ได้เล็กลง',
  'export.optimize.plugin.removeXlink': 'ใช้ href แทน xlink:href',
  'export.optimize.plugin.removeXlinkHint':
    'เขียนลิงก์ด้วย href ที่เบราว์เซอร์ปัจจุบันรองรับ โปรแกรมดูรุ่นเก่ามากยังต้องใช้ xlink:href',
} satisfies Record<OptimizeKey, string>
