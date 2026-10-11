// SPDX-License-Identifier: Apache-2.0
// The 74 published catalog records from MS-OE376 section 2.1.1343.
// Copyright Microsoft Corporation. Used under the Open Specifications permission;
// see MICROSOFT-LICENSE.txt. This is format data, not an invented family approximation.
/**
 * @typedef {{ kind: 'all', from: string, to: string } |
 *   { kind: 'dark2', header: string, body: string }} ColorReplacement
 * @typedef {{ id: string, name: string, baseId: string, replace?: ColorReplacement }} StyleSource
 */
/** @type {StyleSource[]} */
export const BUILTIN_TABLE_STYLE_SOURCES = [
  {
    id: '{2D5ABB26-0587-4C30-8999-92F81FD0307C}',
    name: 'No Style, No Grid',
    baseId: '{2D5ABB26-0587-4C30-8999-92F81FD0307C}',
  },
  {
    id: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    name: 'Themed Style 1 - Accent 1',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
  },
  {
    id: '{284E427A-3D55-4303-BF80-6455036E1DE7}',
    name: 'Themed Style 1 - Accent 2',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent2',
    },
  },
  {
    id: '{69C7853C-536D-4A76-A0AE-DD22124D55A5}',
    name: 'Themed Style 1 - Accent 3',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent3',
    },
  },
  {
    id: '{775DCB02-9BB8-47FD-8907-85C794F793BA}',
    name: 'Themed Style 1 - Accent 4',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent4',
    },
  },
  {
    id: '{35758FB7-9AC5-4552-8A53-C91805E547FA}',
    name: 'Themed Style 1 - Accent 5',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent5',
    },
  },
  {
    id: '{08FB837D-C827-4EFA-A057-4D05807E0F7C}',
    name: 'Themed Style 1 - Accent 6',
    baseId: '{3C2FFA5D-87B4-456A-9821-1D502468CF0F}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent6',
    },
  },
  {
    id: '{5940675A-B579-460E-94D1-54222C63F5DA}',
    name: 'No Style, Table Grid',
    baseId: '{5940675A-B579-460E-94D1-54222C63F5DA}',
  },
  {
    id: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    name: 'Themed Style 2 - Accent 1',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
  },
  {
    id: '{18603FDC-E32A-4AB5-989C-0864C3EAD2B8}',
    name: 'Themed Style 2 - Accent 2',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent2',
    },
  },
  {
    id: '{306799F8-075E-4A3A-A7F6-7FBC6576F1A4}',
    name: 'Themed Style 2 - Accent 3',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent3',
    },
  },
  {
    id: '{E269D01E-BC32-4049-B463-5C60D7B0CCD2}',
    name: 'Themed Style 2 - Accent 4',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent4',
    },
  },
  {
    id: '{327F97BB-C833-4FB7-BDE5-3F7075034690}',
    name: 'Themed Style 2 - Accent 5',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent5',
    },
  },
  {
    id: '{638B1855-1B75-4FBE-930C-398BA8C253C6}',
    name: 'Themed Style 2 - Accent 6',
    baseId: '{D113A9D2-9D6B-4929-AA2D-F23B5EE8CBE7}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent6',
    },
  },
  {
    id: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    name: 'Light Style 1',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
  },
  {
    id: '{3B4B98B0-60AC-42C2-AFA5-B58CD77FA1E5}',
    name: 'Light Style 1 - Accent 1',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent1',
    },
  },
  {
    id: '{0E3FDE45-AF77-4B5C-9715-49D594BDF05E}',
    name: 'Light Style 1 - Accent 2',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent2',
    },
  },
  {
    id: '{C083E6E3-FA7D-4D7B-A595-EF9225AFEA82}',
    name: 'Light Style 1 - Accent 3',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent3',
    },
  },
  {
    id: '{D27102A9-8310-4765-A935-A1911B00CA55}',
    name: 'Light Style 1 - Accent 4',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent4',
    },
  },
  {
    id: '{5FD0F851-EC5A-4D38-B0AD-8093EC10F338}',
    name: 'Light Style 1 - Accent 5',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent5',
    },
  },
  {
    id: '{68D230F3-CF80-4859-8CE7-A43EE81993B5}',
    name: 'Light Style 1 - Accent 6',
    baseId: '{9D7B26C5-4107-4FEC-AEDC-1716B250A1EF}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent6',
    },
  },
  {
    id: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    name: 'Light Style 2',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
  },
  {
    id: '{69012ECD-51FC-41F1-AA8D-1B2483CD663E}',
    name: 'Light Style 2 - Accent 1',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent1',
    },
  },
  {
    id: '{72833802-FEF1-4C79-8D5D-14CF1EAF98D9}',
    name: 'Light Style 2 - Accent 2',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent2',
    },
  },
  {
    id: '{F2DE63D5-997A-4646-A377-4702673A728D}',
    name: 'Light Style 2 - Accent 3',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent3',
    },
  },
  {
    id: '{17292A2E-F333-43FB-9621-5CBBE7FDCDCB}',
    name: 'Light Style 2 - Accent 4',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent4',
    },
  },
  {
    id: '{5A111915-BE36-4E01-A7E5-04B1672EAD32}',
    name: 'Light Style 2 - Accent 5',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent5',
    },
  },
  {
    id: '{912C8C85-51F0-491E-9774-3900AFEF0FD7}',
    name: 'Light Style 2 - Accent 6',
    baseId: '{7E9639D4-E3E2-4D34-9284-5A2195B3D0D7}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent6',
    },
  },
  {
    id: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    name: 'Light Style 3',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
  },
  {
    id: '{BC89EF96-8CEA-46FF-86C4-4CE0E7609802}',
    name: 'Light Style 3 - Accent 1',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent1',
    },
  },
  {
    id: '{5DA37D80-6434-44D0-A028-1B22A696006F}',
    name: 'Light Style 3 - Accent 2',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent2',
    },
  },
  {
    id: '{8799B23B-EC83-4686-B30A-512413B5E67A}',
    name: 'Light Style 3 - Accent 3',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent3',
    },
  },
  {
    id: '{ED083AE6-46FA-4A59-8FB0-9F97EB10719F}',
    name: 'Light Style 3 - Accent 4',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent4',
    },
  },
  {
    id: '{BDBED569-4797-4DF1-A0F4-6AAB3CD982D8}',
    name: 'Light Style 3 - Accent 5',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent5',
    },
  },
  {
    id: '{E8B1032C-EA38-4F05-BA0D-38AFFFC7BED3}',
    name: 'Light Style 3 - Accent 6',
    baseId: '{616DA210-FB5B-4158-B5E0-FEB733F419BA}',
    replace: {
      kind: 'all',
      from: 'tx1',
      to: 'accent6',
    },
  },
  {
    id: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    name: 'Medium Style 1',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
  },
  {
    id: '{B301B821-A1FF-4177-AEE7-76D212191A09}',
    name: 'Medium Style 1 - Accent 1',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent1',
    },
  },
  {
    id: '{9DCAF9ED-07DC-4A11-8D7F-57B35C25682E}',
    name: 'Medium Style 1 - Accent 2',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent2',
    },
  },
  {
    id: '{1FECB4D8-DB02-4DC6-A0A2-4F2EBAE1DC90}',
    name: 'Medium Style 1 - Accent 3',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent3',
    },
  },
  {
    id: '{1E171933-4619-4E11-9A3F-F7608DF75F80}',
    name: 'Medium Style 1 - Accent 4',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent4',
    },
  },
  {
    id: '{FABFCF23-3B69-468F-B69F-88F6DE6A72F2}',
    name: 'Medium Style 1 - Accent 5',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent5',
    },
  },
  {
    id: '{10A1B5D5-9B99-4C35-A422-299274C87663}',
    name: 'Medium Style 1 - Accent 6',
    baseId: '{793D81CF-94F2-401A-BA57-92F5A7B2D0C5}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent6',
    },
  },
  {
    id: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    name: 'Medium Style 2',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
  },
  {
    id: '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}',
    name: 'Medium Style 2 - Accent 1',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent1',
    },
  },
  {
    id: '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}',
    name: 'Medium Style 2 - Accent 2',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent2',
    },
  },
  {
    id: '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}',
    name: 'Medium Style 2 - Accent 3',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent3',
    },
  },
  {
    id: '{00A15C55-8517-42AA-B614-E9B94910E393}',
    name: 'Medium Style 2 - Accent 4',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent4',
    },
  },
  {
    id: '{7DF18680-E054-41AD-8BC1-D1AEF772440D}',
    name: 'Medium Style 2 - Accent 5',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent5',
    },
  },
  {
    id: '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}',
    name: 'Medium Style 2 - Accent 6',
    baseId: '{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent6',
    },
  },
  {
    id: '{8EC20E35-A176-4012-BC5E-935CFFF8708E}',
    name: 'Medium Style 3',
    baseId: '{8EC20E35-A176-4012-BC5E-935CFFF8708E}',
  },
  {
    id: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    name: 'Medium Style 3 - Accent 1',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
  },
  {
    id: '{85BE263C-DBD7-4A20-BB59-AAB30ACAA65A}',
    name: 'Medium Style 3 - Accent 2',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent2',
    },
  },
  {
    id: '{EB344D84-9AFB-497E-A393-DC336BA19D2E}',
    name: 'Medium Style 3 - Accent 3',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent3',
    },
  },
  {
    id: '{EB9631B5-78F2-41C9-869B-9F39066F8104}',
    name: 'Medium Style 3 - Accent 4',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent4',
    },
  },
  {
    id: '{74C1A8A3-306A-4EB7-A6B1-4F7E0EB9C5D6}',
    name: 'Medium Style 3 - Accent 5',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent5',
    },
  },
  {
    id: '{2A488322-F2BA-4B5B-9748-0D474271808F}',
    name: 'Medium Style 3 - Accent 6',
    baseId: '{6E25E649-3F16-4E02-A733-19D2CDBF48F0}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent6',
    },
  },
  {
    id: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    name: 'Medium Style 4',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
  },
  {
    id: '{69CF1AB2-1976-4502-BF36-3FF5EA218861}',
    name: 'Medium Style 4 - Accent 1',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent1',
    },
  },
  {
    id: '{8A107856-5554-42FB-B03E-39F5DBC370BA}',
    name: 'Medium Style 4 - Accent 2',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent2',
    },
  },
  {
    id: '{0505E3EF-67EA-436B-97B2-0124C06EBD24}',
    name: 'Medium Style 4 - Accent 3',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent3',
    },
  },
  {
    id: '{C4B1156A-380E-4F78-BDF5-A606A8083BF9}',
    name: 'Medium Style 4 - Accent 4',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent4',
    },
  },
  {
    id: '{22838BEF-8BB2-4498-84A7-C5851F593DF1}',
    name: 'Medium Style 4 - Accent 5',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent5',
    },
  },
  {
    id: '{16D9F66E-5EB9-4882-86FB-DCBF35E3C3E4}',
    name: 'Medium Style 4 - Accent 6',
    baseId: '{D7AC3CCA-C797-4891-BE02-D94E43425B78}',
    replace: {
      kind: 'all',
      from: 'dk1',
      to: 'accent6',
    },
  },
  {
    id: '{E8034E78-7F5D-4C2E-B375-FC64B27BC917}',
    name: 'Dark Style 1',
    baseId: '{E8034E78-7F5D-4C2E-B375-FC64B27BC917}',
  },
  {
    id: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    name: 'Dark Style 1 - Accent 1',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
  },
  {
    id: '{37CE84F3-28C3-443E-9E96-99CF82512B78}',
    name: 'Dark Style 1 - Accent 2',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent2',
    },
  },
  {
    id: '{D03447BB-5D67-496B-8E87-E561075AD55C}',
    name: 'Dark Style 1 - Accent 3',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent3',
    },
  },
  {
    id: '{E929F9F4-4A8F-4326-A1B4-22849713DDAB}',
    name: 'Dark Style 1 - Accent 4',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent4',
    },
  },
  {
    id: '{8FD4443E-F989-4FC4-A0C8-D5A2AF1F390B}',
    name: 'Dark Style 1 - Accent 5',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent5',
    },
  },
  {
    id: '{AF606853-7671-496A-8E4F-DF71F8EC918B}',
    name: 'Dark Style 1 - Accent 6',
    baseId: '{125E5076-3810-47DD-B79F-674D7AD40C01}',
    replace: {
      kind: 'all',
      from: 'accent1',
      to: 'accent6',
    },
  },
  {
    id: '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}',
    name: 'Dark Style 2',
    baseId: '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}',
  },
  {
    id: '{0660B408-B3CF-4A94-85FC-2B1E0A45F4A2}',
    name: 'Dark Style 2 - Accent 1/Accent 2',
    baseId: '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}',
    replace: {
      kind: 'dark2',
      header: 'accent2',
      body: 'accent1',
    },
  },
  {
    id: '{91EBBBCC-DAD2-459C-BE2E-F6DE35CF9A28}',
    name: 'Dark Style 2 - Accent 3/Accent 4',
    baseId: '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}',
    replace: {
      kind: 'dark2',
      header: 'accent4',
      body: 'accent3',
    },
  },
  {
    id: '{46F890A9-2807-4EBB-B81D-B2AA78EC7F39}',
    name: 'Dark Style 2 - Accent 5/Accent 6',
    baseId: '{5202B0CA-FC54-4496-8BCA-5EF66A818D29}',
    replace: {
      kind: 'dark2',
      header: 'accent6',
      body: 'accent5',
    },
  },
]
