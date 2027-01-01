// SPDX-License-Identifier: Apache-2.0
/**
 * Words of hymns, carols and love songs with their broad transcription in IPA, written by hand, for
 * the languages whose rules were measured on a large list that is not in the repository
 * (`tools/sing-spelling-error.ts`; docs/spec/music/singer.md, How right the rules are). These only
 * keep the rules from getting worse.
 */
export const COMMON: Record<string, string> = {
  la: `glo-ri-a ɡloria, in in, ex-cel-sis ɛkʃɛlsis, De-o deo, et et, ter-ra tɛra, pax paks,
    ho-mi-ni-bus ominibus, gra-ti-a ɡratsia, ple-na plena, a-gnus aɲus, qui kwi, tol-lis tolis,
    pec-ca-ta pekata, mun-di mundi, mi-se-re-re miserere, san-ctus saŋktus, cœ-li tʃeli,
    cae-lum tʃelum, re-gi-na redʒina, ec-ce ɛttʃe, mi-hi miki, ni-hil nikil, ge-ni-tum dʒenitum,
    lux luks, lin-gua liŋɡwa, pa-cem patʃem, sus-ci-pe suʃipe, je-su jesu, al-le-lu-ia aleluja,
    e-xau-di eɡzawdi, cru-ci-fi-xus krutʃifiksus, vir-gi-ne virdʒine, prop-ter proptɛr`,
  nl: `de də, het hɛt, een en, lief-de lifdə, ster-ren stɛrən, zin-gen zɪŋən, nacht nɑxt, dag dɑx,
    moe-der mudər, va-der vadər, huis hœys, tijd tɛjt, mijn mɛjn, schoon sxon, le-ven levən,
    lo-pen lopən, bloe-men blumən, ge-zicht ɣəzɪxt, be-gin bəɣɪn, ver-ge-ten vərɣetən, goud ɣɑut,
    vro-lijk vrolək, hei-lig hɛjləx, zon zɔn, deur dør, vuur vyr, mooi moj,
    nieuw niw, hemel heməl, en-gel ɛŋəl, wij ʋɛj, hart hɑrt, lach lɑx`,
  pl: `mi-łość miwɔɕtɕ, ser-ce sɛrtsɛ, noc nɔts, dzień dʑɛɲ, słoń-ce swɔɲtsɛ, gwiaz-da ɡvjazda,
    mat-ka matka, chleb xlɛp, krzyż kʂɨʂ, trzy tʂɨ, rze-ka ʐɛka, ży-cie ʐɨtɕɛ, świat ɕfjat,
    cichy tɕixɨ, są sɔ̃, ręka rɛnka, ząb zɔmp, idę idɛ, wą-ski vɔ̃ski, szczę-ście ʂtʂɛ̃ɕtɕɛ, kwiat kfjat,
    Bóg buk, lu-laj-że lulajʐɛ, je-zu-niu jɛzuɲu, dzwon dzvɔn, prze-pra-szam pʂɛpraʂam,
    ła-ska waska, mąż mɔ̃ʂ, dziec-ko dʑɛtskɔ, li-czba lidʐba`,
  cs: `lás-ka laska, srd-ce sr̩tsɛ, noc nots, den dɛn, slun-ce sluntsɛ, dě-ti ɟɛcɪ, hvě-zda ɦvjɛzda,
    ne-be nɛbɛ, mat-ka matka, mě-sto mɲɛsto, řeka r̝ɛka, tři tr̝̊ɪ, kdo ɡdo, chléb xlɛp, vlk vl̩k,
    zpí-vat spivat, jsem sɛm, pí-seň pisɛɲ, růže ruʒɛ, sníh sɲix, kou-zlo kowzlo, čas tʃas,
    že-na ʒɛna, du-še duʃɛ, ma-lý mali, ry-ba rɪba, zub zup, pro-sba prozba, moř-ský mor̝̊ski,
    ně-co ɲɛtso, tě-lo cɛlo, všech-no fʃɛxno, den-ně dɛɲɛ, kůň kuɲ`,
  sv: `kär-lek ɕɛrlɛk, natt nat, dag dɑɡ, sol sul, stjär-na ɧɛrna, bar-nen bɑrnɛn, sjung-a ɧɵŋa,
    jul jʉl, ljus jʉs, tän-da tɛnda, skön ɧøn, him-mel hɪmɛl, jord jurd, gö-ra jøra, mor mur,
    far fɑr, vin-ter vɪntɛr, som-mar sɔmar, blom-ma blɔma, hjär-ta jɛrta, he-lig helɪɡ, frid frid,
    och ɔk, jag jɑ, du dʉ, mig mɛj, å-ker okɛr, tack tak, två tvo, kyr-ka ɕʏrka`,
  tr: `aşk aʃk, gö-nül ɡønyl, gü-zel ɡyzel, gö-zle-rin ɡøzlerin, dün-ya dynja, yıl-dız jɯldɯz,
    gü-neş ɡyneʃ, ge-ce ɡedʒe, ço-cuk tʃodʒuk, an-ne anne, dağ da, yağ-mur jamur, de-ğil dejil,
    so-ğuk souk, bül-bül bylbyl, çi-çek tʃitʃek, i-çin itʃin, şar-kı ʃarkɯ, ka-dın kadɯn, kış kɯʃ,
    jan-dar-ma ʒandarma, ha-yat hajat, renk renk, sev-gi sevɡi`,
  id: `cin-ta tʃinta, ha-ti hati, bu-nga buŋa, bin-tang bintaŋ, ma-lam malam, sa-yang sajaŋ,
    ka-mu kamu, a-ku aku, de-ngan dəŋan, nya-nyi ɲaɲi, in-dah indah, lang-it laŋit, ang-gur aŋɡur,
    ta-nah tanah, ke-ca-pi kətʃapi, ja-lan dʒalan, se-la-mat səlamat, pu-lau pulaw, a-ir air,
    khu-sus xusus, syu-kur ʃukur, sung-ai suŋaj, be-sar bəsar, ke-cil kətʃil`,
  vi: `em ɛm, anh ajŋ, yêu iəw, tình tiŋ, người ŋɨəj, không xoŋ, trời t͡ɕəːj, đêm ɗem, mưa mɨə,
    nắng naŋ, sông soŋ, biển ɓiən, hoa hwa, quê kwe, hương hɨəŋ, thương tʰɨəŋ, nhớ ɲəː, mẹ mɛ,
    con kɔn, chim t͡ɕim, xuân swən, thu tʰu, đông ɗoŋ, mùa muə, gió zɔ, nguyệt ŋwiət, ngày ŋaj,
    sách sajk, ca ka, khuya xwiə`,
}
