// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Nástroje',
  failed: 'Nástroj se nepodařilo otevřít: {error}',
  copy: 'Kopírovat',
  copied: 'Zkopírováno',
  notCopied: 'Prohlížeč nepovolil kopírování.',
  files: 'Soubory',
  everyday: 'Pro každý den',
  'short_merge-pdf': 'Sloučit PDF',
  'short_compress-pictures': 'Komprimovat obrázky',
  'short_remove-background': 'Odstranit pozadí',
  'short_picture-text': 'Text z obrázku',
  'short_recording-text': 'Text z nahrávky',
  tool_calculator: 'Kalkulačka',
  tool_qr: 'QR kód',
  tool_zones: 'Časová pásma',
  tool_timer: 'Časovač',
  tool_dates: 'Datum a kalendář',
  tool_units: 'Převod jednotek',
  tool_text: 'Text',
  about_calculator: 'Výpočty, procenta a úvěry',
  about_qr: 'Vytváření a čtení kódů',
  about_zones: 'Stejný okamžik v různých městech',
  about_timer: 'Odpočet a stopky',
  about_dates: 'Kalendář, svátky a počet dní mezi daty',
  about_units: 'Délka, hmotnost, teplota a další',
  about_text: 'Počítání, řazení, úpravy a porovnávání',
  words_convert:
    'převodník souborů, změna formátu, převod souboru do jiného formátu, konverze souborů, převést více souborů najednou, dávková konverze',
  words_calculator:
    'výpočet, procento, procenta, sleva, půjčka, úvěr, úrok, hypotéka, měsíční splátka, sčítání',
  words_qr:
    'čárový kód, čtečka kódů, skenování kódu, načíst kód kamerou, kód z obrázku, kód k wi-fi, vizitka, vcard',
  words_zones:
    'světový čas, světové hodiny, časový rozdíl, místní čas, kolik je hodin, čas v jiných městech, čas schůzky, utc, gmt',
  words_timer:
    'stopky, odpočet, odpočítávání, alarm, minutka, kuchyňská minutka, mezičas, měření času',
  words_dates:
    'kalendář, svátek, svátky, státní svátky, věk, kolik mi je let, narozeniny, počet dní mezi daty, kolik dní do, pracovní dny, přičíst dny, číslo týdne',
  words_units:
    'převodník jednotek, přepočet jednotek, délka, hmotnost, teplota, plocha, objem, rychlost, velikost dat, palce na cm, libry na kg, fahrenheit na celsius, hektar na metry čtvereční, mililitry na litry, km/h na m/s, megabajty na gigabajty',
  words_text:
    'počet slov, počítadlo slov, počet znaků, počítadlo znaků, porovnání textů, rozdíly v textu, seřadit řádky, odstranit duplicitní řádky, velká písmena, malá písmena, odstranit mezery',
  'words_merge-pdf':
    'spojit pdf, spojování souborů pdf, sloučení dokumentů, více pdf do jednoho souboru, sjednotit pdf soubory',
  'words_compress-pictures':
    'zmenšit fotku, zmenšit obrázek, zmenšit velikost souboru, komprese fotek, změnit rozměry obrázku, komprese jpg',
  'words_remove-background':
    'vyříznout objekt, průhledné pozadí, vymazat pozadí, vystřihnout postavu, obrázek bez pozadí',
  'words_picture-text':
    'ocr, sken, rozpoznávání textu, přečíst text z fotky, extrahovat text ze skenu, převod fotky na text',
  'words_recording-text':
    'přepis nahrávky, přepsat zvukový soubor, audio na text, převod řeči na text, rozpoznávání řeči ze záznamu, mp3 na text',
} satisfies Record<keyof typeof en, string>
