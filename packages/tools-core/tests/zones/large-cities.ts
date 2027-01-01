// SPDX-License-Identifier: Apache-2.0
// What the search for cities must find (docs/spec/tools.md, Time zones).

/** the capitals of the countries, as they are called in English */
export const CAPITALS = (
  'Kabul|Tirana|Algiers|Andorra la Vella|Luanda|Saint John’s|Buenos Aires|Yerevan|Canberra|Vienna|Baku|Nassau|Manama|' +
  'Dhaka|Bridgetown|Minsk|Brussels|Belmopan|Porto-Novo|Thimphu|La Paz|Sucre|Sarajevo|Gaborone|Brasília|Bandar Seri Begawan|' +
  'Sofia|Ouagadougou|Gitega|Praia|Phnom Penh|Yaoundé|Ottawa|Bangui|N’Djamena|Santiago|Beijing|Bogotá|Moroni|Brazzaville|' +
  'Kinshasa|San José|Yamoussoukro|Zagreb|Havana|Nicosia|Prague|Copenhagen|Djibouti|Roseau|Santo Domingo|Dili|Quito|Cairo|' +
  'San Salvador|Malabo|Asmara|Tallinn|Mbabane|Addis Ababa|Suva|Helsinki|Paris|Libreville|Banjul|Tbilisi|Berlin|Accra|Athens|' +
  'Saint George’s|Guatemala City|Conakry|Bissau|Georgetown|Port-au-Prince|Tegucigalpa|Budapest|Reykjavík|New Delhi|Jakarta|' +
  'Tehran|Baghdad|Dublin|Jerusalem|Rome|Kingston|Tokyo|Amman|Astana|Nairobi|South Tarawa|Pristina|Kuwait City|Bishkek|' +
  'Vientiane|Riga|Beirut|Maseru|Monrovia|Tripoli|Vaduz|Vilnius|Luxembourg|Antananarivo|Lilongwe|Kuala Lumpur|Malé|Bamako|' +
  'Valletta|Majuro|Nouakchott|Port Louis|Mexico City|Palikir|Chișinău|Monaco|Ulaanbaatar|Podgorica|Rabat|Maputo|Naypyidaw|' +
  'Windhoek|Yaren|Kathmandu|Amsterdam|Wellington|Managua|Niamey|Abuja|Pyongyang|Skopje|Oslo|Muscat|Islamabad|Ngerulmud|' +
  'Ramallah|Panama City|Port Moresby|Asunción|Lima|Manila|Warsaw|Lisbon|Doha|Bucharest|Moscow|Kigali|Basseterre|Castries|' +
  'Kingstown|Apia|San Marino|São Tomé|Riyadh|Dakar|Belgrade|Victoria|Freetown|Singapore|Bratislava|Ljubljana|Honiara|' +
  'Mogadishu|Pretoria|Cape Town|Bloemfontein|Seoul|Juba|Madrid|Colombo|Khartoum|Paramaribo|Stockholm|Bern|Damascus|Taipei|' +
  'Dushanbe|Dodoma|Bangkok|Lomé|Nuku’alofa|Port of Spain|Tunis|Ankara|Ashgabat|Funafuti|Kampala|Kyiv|Abu Dhabi|London|' +
  'Washington|Montevideo|Tashkent|Port Vila|Vatican City|Caracas|Hanoi|Sana’a|Lusaka|Harare'
).split('|')

/** the hundred largest by Natural Earth's population of their surroundings */
export const LARGEST = (
  'Tokyo|New York|Mexico City|Mumbai|São Paulo|Delhi|Shanghai|Kolkata|Dhaka|Buenos Aires|Los Angeles|Karachi|Cairo|' +
  'Rio de Janeiro|Osaka|Beijing|Manila|Moscow|Istanbul|Paris|Seoul|Lagos|Jakarta|Chicago|Guangzhou|London|Lima|Tehran|' +
  'Kinshasa|Bogotá|Shenzhen|Wuhan|Hong Kong|Tianjin|Chennai|Taipei|Bengaluru|Bangkok|Lahore|Chongqing|Hyderabad|Amaravati|' +
  'Santiago|Miami|Belo Horizonte|Madrid|Philadelphia|Ahmedabad|Ho Chi Minh City|Toronto|Singapore|Luanda|Baghdad|Barcelona|' +
  'Howrah|Dallas|Shenyang|Khartoum|Pune|Sydney|Saint Petersburg|Chattogram|Dongguan|Atlanta|Boston|Riyadh|Houston|Hanoi|' +
  'Washington|Guadalajara|Melbourne|Alexandria|Chengdu|Detroit|Yangon|Xi’an|Porto Alegre|New Taipei|Surat|Hechi|Abidjan|' +
  'Brasília|Ankara|Monterrey|Yokohama|Nanjing|Montreal|Guiyang|Recife|Harbin|Fortaleza|Ürümqi|Phoenix|Zhangzhou|Salvador|' +
  'Busan|San Francisco|Johannesburg|Berlin|Algiers'
).split('|')

/** those that neither our table nor CLDR names in all languages: their country finds their time */
export const WITHOUT_NAMES = (
  'Wuhan|Tianjin|Hyderabad|Amaravati|Belo Horizonte|Philadelphia|Ahmedabad|Howrah|Dallas|Shenyang|Pune|Chattogram|' +
  'Dongguan|Atlanta|Houston|Guadalajara|Chengdu|Xi’an|Porto Alegre|New Taipei|Surat|Hechi|Yokohama|Nanjing|Guiyang|' +
  'Harbin|Zhangzhou|Salvador'
).split('|')
