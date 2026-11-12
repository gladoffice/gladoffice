// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  model: '3D मॉडल',
  editIn3d: 'Edit in 3D editor',
  resetView: 'दृश्य रीसेट करें',
  wireframe: 'वायरफ़्रेम',
  grid: 'ग्रिड',
  axes: 'अक्ष',
  size: 'आकार {x} × {y} × {z}',
  triangles: 'त्रिभुज: {count}',
  vertices: 'शीर्ष: {count}',
  missing: 'लोड नहीं हुए, इस फ़ाइल से बाहर हैं: {names}',
  errorOutside: 'इस मॉडल को ऐसी फ़ाइलें चाहिए जो इसके अंदर नहीं हैं: {names}',
  errorDecoder: 'इस मॉडल को ऐसा डिकोडर चाहिए जो शामिल नहीं है: {names}',
  errorUnreadable: 'यह मॉडल पढ़ा नहीं जा सकता',
  errorWebgl: 'यह ब्राउज़र 3D मॉडल नहीं दिखा सकता (WebGL उपलब्ध नहीं है)',
  saveFailed: 'यह मॉडल इस फ़ॉर्मैट में सहेजा नहीं जा सका',
} satisfies Record<keyof typeof en, string>
