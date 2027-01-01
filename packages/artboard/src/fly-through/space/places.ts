// SPDX-License-Identifier: Apache-2.0
/**
 * Places on the globe besides the cities (docs/spec/fly-through.md, Places on the globe):
 * countries and regions, the seven continents and the four oceans, each with the centre of its
 * extent and the altitude, as a share of the Earth's radius, at which the whole territory just
 * fits the frame. Positioning only: no borders. The countries' and regions' values are our own,
 * computed at dev time from Natural Earth admin-0 (public domain, ASSET-MODIFICATIONS.md); the
 * continents' and oceans' extents are set by hand. Loads with the Globe stop panel and the ops.
 */
import { normalize as normalizeText, rank } from '@gladoffice/i18n/search-rank'
import { CITIES, type City, type CityNames } from '@gladoffice/geo/cities'

export type PlaceType = 'city' | 'region' | 'continent' | 'ocean'

export interface Place {
  /** the stable English name the document keeps */
  name: string
  type: Exclude<PlaceType, 'city'>
  aliases?: readonly string[]
  lat: number
  lon: number
  /** the altitude that frames the place, in Earth radii */
  alt: number
}

// prettier-ignore
export const PLACES: readonly Place[] = [
  { name: 'Africa', type: 'continent', lat: 2.00, lon: 17.00, alt: 1.602 },
  { name: 'Antarctica', type: 'continent', lat: -84.00, lon: 0.00, alt: 1.504 },
  { name: 'Asia', type: 'continent', lat: 40.00, lon: 95.00, alt: 2.500 },
  { name: 'Europe', type: 'continent', lat: 53.00, lon: 15.00, alt: 1.040 },
  { name: 'North America', type: 'continent', lat: 45.00, lon: -100.00, alt: 1.632 },
  { name: 'Oceania', type: 'continent', lat: -25.00, lon: 140.00, alt: 1.132 },
  { name: 'South America', type: 'continent', lat: -21.00, lon: -60.00, alt: 1.512 },
  { name: 'Arctic Ocean', type: 'ocean', aliases: ['Arctic'], lat: 84.00, lon: 0.00, alt: 1.289 },
  { name: 'Atlantic Ocean', type: 'ocean', aliases: ['Atlantic'], lat: 5.00, lon: -30.00, alt: 2.094 },
  { name: 'Indian Ocean', type: 'ocean', aliases: ['Indian'], lat: -20.00, lon: 78.00, alt: 1.720 },
  { name: 'Pacific Ocean', type: 'ocean', aliases: ['Pacific'], lat: 0.00, lon: -160.00, alt: 2.028 },
  { name: 'Afghanistan', type: 'region', lat: 33.92, lon: 67.69, alt: 0.235 },
  { name: 'Albania', type: 'region', lat: 41.15, lon: 20.16, alt: 0.078 },
  { name: 'Algeria', type: 'region', lat: 28.04, lon: 1.64, alt: 0.461 },
  { name: 'American Samoa', type: 'region', lat: -14.31, lon: -170.69, alt: 0.010 },
  { name: 'Andorra', type: 'region', lat: 42.54, lon: 1.58, alt: 0.010 },
  { name: 'Angola', type: 'region', lat: -11.22, lon: 17.89, alt: 0.347 },
  { name: 'Anguilla', type: 'region', lat: 18.22, lon: -63.07, alt: 0.010 },
  { name: 'Antigua and Barbuda', type: 'region', lat: 17.36, lon: -61.79, alt: 0.019 },
  { name: 'Argentina', type: 'region', lat: -38.42, lon: -63.62, alt: 0.816 },
  { name: 'Armenia', type: 'region', lat: 40.08, lon: 45.01, alt: 0.063 },
  { name: 'Aruba', type: 'region', lat: 12.52, lon: -69.98, alt: 0.010 },
  { name: 'Australia', type: 'region', lat: -26.84, lon: 133.26, alt: 0.832 },
  { name: 'Austria', type: 'region', lat: 47.70, lon: 13.34, alt: 0.075 },
  { name: 'Azerbaijan', type: 'region', lat: 40.14, lon: 47.57, alt: 0.091 },
  { name: 'Bahamas', type: 'region', aliases: ['The Bahamas'], lat: 23.94, lon: -75.87, alt: 0.156 },
  { name: 'Bahrain', type: 'region', lat: 26.03, lon: 50.53, alt: 0.011 },
  { name: 'Bangladesh', type: 'region', lat: 23.68, lon: 90.33, alt: 0.150 },
  { name: 'Barbados', type: 'region', lat: 13.19, lon: -59.54, alt: 0.010 },
  { name: 'Belarus', type: 'region', lat: 53.71, lon: 27.94, alt: 0.127 },
  { name: 'Belgium', type: 'region', lat: 50.50, lon: 4.44, alt: 0.052 },
  { name: 'Belize', type: 'region', lat: 17.19, lon: -88.51, alt: 0.068 },
  { name: 'Benin', type: 'region', lat: 9.30, lon: 2.30, alt: 0.160 },
  { name: 'Bermuda', type: 'region', lat: 32.32, lon: -64.77, alt: 0.010 },
  { name: 'Bhutan', type: 'region', lat: 27.51, lon: 90.41, alt: 0.043 },
  { name: 'Bolivia', type: 'region', lat: -16.30, lon: -63.57, alt: 0.337 },
  { name: 'Bosnia and Herzegovina', type: 'region', lat: 43.92, lon: 17.66, alt: 0.071 },
  { name: 'Botswana', type: 'region', lat: -22.32, lon: 24.67, alt: 0.234 },
  { name: 'Brazil', type: 'region', lat: -14.24, lon: -54.40, alt: 0.943 },
  { name: 'British Virgin Islands', type: 'region', lat: 18.58, lon: -64.48, alt: 0.010 },
  { name: 'Brunei', type: 'region', lat: 4.52, lon: 114.70, alt: 0.026 },
  { name: 'Bulgaria', type: 'region', lat: 42.74, lon: 25.46, alt: 0.079 },
  { name: 'Burkina Faso', type: 'region', lat: 12.25, lon: -1.57, alt: 0.146 },
  { name: 'Burundi', type: 'region', lat: -3.38, lon: 29.91, alt: 0.056 },
  { name: 'Cabo Verde', type: 'region', aliases: ['Cape Verde'], lat: 16.01, lon: -24.01, alt: 0.062 },
  { name: 'Cambodia', type: 'region', lat: 12.56, lon: 104.96, alt: 0.111 },
  { name: 'Cameroon', type: 'region', lat: 7.38, lon: 12.36, alt: 0.292 },
  { name: 'Canada', type: 'region', lat: 62.40, lon: -98.34, alt: 1.031 },
  { name: 'Cayman Islands', type: 'region', lat: 19.52, lon: -80.58, alt: 0.023 },
  { name: 'Central African Republic', type: 'region', lat: 6.63, lon: 20.92, alt: 0.225 },
  { name: 'Chad', type: 'region', lat: 15.46, lon: 18.72, alt: 0.406 },
  { name: 'Chile', type: 'region', lat: -36.70, lon: -72.71, alt: 0.931 },
  { name: 'Colombia', type: 'region', lat: 4.10, lon: -72.95, alt: 0.424 },
  { name: 'Comoros', type: 'region', lat: -11.87, lon: 43.88, alt: 0.026 },
  { name: 'Congo', type: 'region', aliases: ['Republic of the Congo', 'Congo-Brazzaville'], lat: -0.66, lon: 14.88, alt: 0.223 },
  { name: 'Cook Islands', type: 'region', lat: -21.22, lon: -159.79, alt: 0.010 },
  { name: 'Costa Rica', type: 'region', lat: 9.63, lon: -84.24, alt: 0.081 },
  { name: 'Croatia', type: 'region', lat: 44.48, lon: 16.46, alt: 0.107 },
  { name: 'Cuba', type: 'region', lat: 21.52, lon: -79.51, alt: 0.144 },
  { name: 'Curaçao', type: 'region', lat: 12.21, lon: -68.95, alt: 0.010 },
  { name: 'Cyprus', type: 'region', lat: 34.88, lon: 33.18, alt: 0.021 },
  { name: 'Czechia', type: 'region', aliases: ['Czech Republic'], lat: 49.81, lon: 15.46, alt: 0.064 },
  { name: "Côte d'Ivoire", type: 'region', aliases: ['Ivory Coast'], lat: 7.54, lon: -5.55, alt: 0.165 },
  { name: 'DR Congo', type: 'region', aliases: ['Democratic Republic of the Congo', 'Congo-Kinshasa'], lat: -4.07, lon: 21.74, alt: 0.472 },
  { name: 'Denmark', type: 'region', lat: 56.18, lon: 11.63, alt: 0.081 },
  { name: 'Djibouti', type: 'region', lat: 11.82, lon: 42.59, alt: 0.046 },
  { name: 'Dominica', type: 'region', lat: 15.43, lon: -61.37, alt: 0.011 },
  { name: 'Dominican Republic', type: 'region', lat: 18.77, lon: -70.17, alt: 0.059 },
  { name: 'Ecuador', type: 'region', lat: -1.77, lon: -83.45, alt: 0.230 },
  { name: 'Egypt', type: 'region', lat: 26.82, lon: 30.79, alt: 0.251 },
  { name: 'El Salvador', type: 'region', lat: 13.80, lon: -88.91, alt: 0.034 },
  { name: 'Equatorial Guinea', type: 'region', lat: 2.36, lon: 9.88, alt: 0.073 },
  { name: 'Eritrea', type: 'region', lat: 15.19, lon: 39.77, alt: 0.146 },
  { name: 'Estonia', type: 'region', lat: 58.58, lon: 25.00, alt: 0.055 },
  { name: 'Eswatini', type: 'region', aliases: ['Swaziland', 'eSwatini'], lat: -26.53, lon: 31.45, alt: 0.041 },
  { name: 'Ethiopia', type: 'region', lat: 9.15, lon: 40.49, alt: 0.292 },
  { name: 'Falkland Islands', type: 'region', lat: -51.79, lon: -59.47, alt: 0.030 },
  { name: 'Faroe Islands', type: 'region', aliases: ['Faeroe Islands'], lat: 61.88, lon: -6.91, alt: 0.025 },
  { name: 'Fiji', type: 'region', lat: -17.09, lon: 178.17, alt: 0.238 },
  { name: 'Finland', type: 'region', lat: 64.94, lon: 26.08, alt: 0.264 },
  { name: 'France', type: 'region', lat: 46.24, lon: 2.40, alt: 0.250 },
  { name: 'French Polynesia', type: 'region', lat: -14.83, lon: -143.90, alt: 0.309 },
  { name: 'Gabon', type: 'region', lat: -0.81, lon: 11.59, alt: 0.161 },
  { name: 'Gambia', type: 'region', aliases: ['The Gambia'], lat: 13.44, lon: -15.33, alt: 0.043 },
  { name: 'Georgia', type: 'region', lat: 42.32, lon: 43.33, alt: 0.073 },
  { name: 'Germany', type: 'region', lat: 51.17, lon: 10.44, alt: 0.202 },
  { name: 'Ghana', type: 'region', lat: 7.96, lon: -1.03, alt: 0.166 },
  { name: 'Greece', type: 'region', lat: 38.34, lon: 23.94, alt: 0.177 },
  { name: 'Greenland', type: 'region', lat: 71.71, lon: -42.12, alt: 0.601 },
  { name: 'Grenada', type: 'region', lat: 12.12, lon: -61.69, alt: 0.010 },
  { name: 'Guam', type: 'region', lat: 13.44, lon: 144.80, alt: 0.010 },
  { name: 'Guatemala', type: 'region', lat: 15.78, lon: -90.23, alt: 0.106 },
  { name: 'Guernsey', type: 'region', lat: 49.47, lon: -2.58, alt: 0.010 },
  { name: 'Guinea', type: 'region', lat: 9.94, lon: -11.37, alt: 0.141 },
  { name: 'Guinea-Bissau', type: 'region', lat: 11.81, lon: -15.19, alt: 0.045 },
  { name: 'Guyana', type: 'region', lat: 4.88, lon: -58.94, alt: 0.190 },
  { name: 'Haiti', type: 'region', lat: 19.07, lon: -73.06, alt: 0.054 },
  { name: 'Honduras', type: 'region', lat: 14.75, lon: -86.26, alt: 0.092 },
  { name: 'Hong Kong', type: 'region', lat: 22.38, lon: 114.09, alt: 0.010 },
  { name: 'Hungary', type: 'region', lat: 47.15, lon: 19.48, alt: 0.073 },
  { name: 'Iceland', type: 'region', lat: 64.97, lon: -19.02, alt: 0.082 },
  { name: 'India', type: 'region', lat: 21.12, lon: 82.75, alt: 0.713 },
  { name: 'Indonesia', type: 'region', lat: -2.50, lon: 118.09, alt: 0.576 },
  { name: 'Iran', type: 'region', lat: 32.44, lon: 53.66, alt: 0.382 },
  { name: 'Iraq', type: 'region', lat: 33.22, lon: 43.66, alt: 0.214 },
  { name: 'Ireland', type: 'region', lat: 53.42, lon: -8.21, alt: 0.101 },
  { name: 'Isle of Man', type: 'region', lat: 54.23, lon: -4.56, alt: 0.010 },
  { name: 'Israel', type: 'region', lat: 31.45, lon: 35.07, alt: 0.102 },
  { name: 'Italy', type: 'region', lat: 41.88, lon: 12.56, alt: 0.267 },
  { name: 'Jamaica', type: 'region', lat: 18.12, lon: -77.28, alt: 0.030 },
  { name: 'Japan', type: 'region', lat: 34.89, lon: 134.76, alt: 0.540 },
  { name: 'Jersey', type: 'region', lat: 49.22, lon: -2.12, alt: 0.010 },
  { name: 'Jordan', type: 'region', lat: 31.28, lon: 37.12, alt: 0.109 },
  { name: 'Kazakhstan', type: 'region', lat: 48.00, lon: 66.97, alt: 0.378 },
  { name: 'Kenya', type: 'region', lat: 0.40, lon: 37.89, alt: 0.262 },
  { name: 'Kiribati', type: 'region', lat: -3.77, lon: -163.16, alt: 0.389 },
  { name: 'Kosovo', type: 'region', lat: 42.56, lon: 20.89, alt: 0.037 },
  { name: 'Kuwait', type: 'region', lat: 29.32, lon: 47.49, alt: 0.041 },
  { name: 'Kyrgyzstan', type: 'region', lat: 41.22, lon: 74.74, alt: 0.121 },
  { name: 'Laos', type: 'region', lat: 18.21, lon: 103.88, alt: 0.221 },
  { name: 'Latvia', type: 'region', lat: 56.87, lon: 24.61, alt: 0.062 },
  { name: 'Lebanon', type: 'region', lat: 33.88, lon: 35.85, alt: 0.042 },
  { name: 'Lesotho', type: 'region', lat: -29.61, lon: 28.22, alt: 0.054 },
  { name: 'Liberia', type: 'region', lat: 6.44, lon: -9.45, alt: 0.109 },
  { name: 'Libya', type: 'region', lat: 26.34, lon: 17.23, alt: 0.352 },
  { name: 'Liechtenstein', type: 'region', lat: 47.16, lon: 9.55, alt: 0.010 },
  { name: 'Lithuania', type: 'region', lat: 55.15, lon: 23.84, alt: 0.066 },
  { name: 'Luxembourg', type: 'region', lat: 49.81, lon: 6.11, alt: 0.019 },
  { name: 'Macau', type: 'region', aliases: ['Macao'], lat: 22.22, lon: 113.51, alt: 0.010 },
  { name: 'Madagascar', type: 'region', lat: -18.83, lon: 46.87, alt: 0.345 },
  { name: 'Mainland China', type: 'region', aliases: ['China'], lat: 35.89, lon: 104.18, alt: 0.894 },
  { name: 'Malawi', type: 'region', lat: -13.26, lon: 34.28, alt: 0.200 },
  { name: 'Malaysia', type: 'region', lat: 4.11, lon: 109.46, alt: 0.271 },
  { name: 'Maldives', type: 'region', lat: 3.74, lon: 73.46, alt: 0.027 },
  { name: 'Mali', type: 'region', lat: 17.57, lon: -4.02, alt: 0.379 },
  { name: 'Malta', type: 'region', lat: 35.95, lon: 14.37, alt: 0.010 },
  { name: 'Marshall Islands', type: 'region', lat: 8.48, lon: 169.30, alt: 0.139 },
  { name: 'Mauritania', type: 'region', lat: 21.02, lon: -10.94, alt: 0.321 },
  { name: 'Mauritius', type: 'region', lat: -20.25, lon: 57.55, alt: 0.014 },
  { name: 'Mexico', type: 'region', lat: 23.63, lon: -102.55, alt: 0.466 },
  { name: 'Micronesia', type: 'region', aliases: ['Federated States of Micronesia'], lat: 7.44, lon: 150.53, alt: 0.338 },
  { name: 'Moldova', type: 'region', lat: 46.96, lon: 28.38, alt: 0.079 },
  { name: 'Monaco', type: 'region', lat: 43.75, lon: 7.41, alt: 0.010 },
  { name: 'Mongolia', type: 'region', lat: 46.86, lon: 103.82, alt: 0.301 },
  { name: 'Montenegro', type: 'region', lat: 42.71, lon: 19.39, alt: 0.044 },
  { name: 'Montserrat', type: 'region', lat: 16.75, lon: -62.19, alt: 0.010 },
  { name: 'Morocco', type: 'region', lat: 28.68, lon: -9.03, alt: 0.371 },
  { name: 'Mozambique', type: 'region', lat: -18.66, lon: 35.53, alt: 0.417 },
  { name: 'Myanmar', type: 'region', aliases: ['Burma'], lat: 19.20, lon: 96.66, alt: 0.472 },
  { name: 'Namibia', type: 'region', lat: -22.95, lon: 18.49, alt: 0.307 },
  { name: 'Nauru', type: 'region', lat: -0.52, lon: 166.93, alt: 0.010 },
  { name: 'Nepal', type: 'region', lat: 28.37, lon: 84.11, alt: 0.105 },
  { name: 'Netherlands', type: 'region', aliases: ['Holland'], lat: 52.19, lon: 5.27, alt: 0.075 },
  { name: 'New Caledonia', type: 'region', lat: -20.89, lon: 164.03, alt: 0.111 },
  { name: 'New Zealand', type: 'region', lat: -43.50, lon: 174.88, alt: 0.464 },
  { name: 'Nicaragua', type: 'region', lat: 12.87, lon: -85.41, alt: 0.111 },
  { name: 'Niger', type: 'region', lat: 17.61, lon: 8.06, alt: 0.303 },
  { name: 'Nigeria', type: 'region', lat: 9.08, lon: 8.66, alt: 0.246 },
  { name: 'Niue', type: 'region', lat: -19.05, lon: -169.87, alt: 0.010 },
  { name: 'Norfolk Island', type: 'region', lat: -29.06, lon: 167.95, alt: 0.010 },
  { name: 'North Korea', type: 'region', lat: 40.36, lon: 127.52, alt: 0.138 },
  { name: 'North Macedonia', type: 'region', aliases: ['Macedonia'], lat: 41.60, lon: 21.73, alt: 0.039 },
  { name: 'Northern Mariana Islands', type: 'region', lat: 16.46, lon: 145.49, alt: 0.122 },
  { name: 'Norway', type: 'region', lat: 69.25, lon: 12.27, alt: 0.581 },
  { name: 'Oman', type: 'region', lat: 21.50, lon: 55.91, alt: 0.250 },
  { name: 'Pakistan', type: 'region', lat: 30.40, lon: 68.95, alt: 0.342 },
  { name: 'Palau', type: 'region', lat: 5.37, lon: 132.90, alt: 0.121 },
  { name: 'Palestine', type: 'region', lat: 31.87, lon: 34.89, alt: 0.035 },
  { name: 'Panama', type: 'region', lat: 8.41, lon: -80.11, alt: 0.084 },
  { name: 'Papua New Guinea', type: 'region', lat: -6.49, lon: 148.41, alt: 0.264 },
  { name: 'Paraguay', type: 'region', lat: -23.42, lon: -58.45, alt: 0.214 },
  { name: 'Peru', type: 'region', lat: -9.19, lon: -75.01, alt: 0.464 },
  { name: 'Philippines', type: 'region', lat: 12.95, lon: 121.78, alt: 0.402 },
  { name: 'Poland', type: 'region', lat: 51.93, lon: 19.12, alt: 0.151 },
  { name: 'Portugal', type: 'region', lat: 37.39, lon: -18.75, alt: 0.267 },
  { name: 'Puerto Rico', type: 'region', lat: 18.23, lon: -66.62, alt: 0.037 },
  { name: 'Qatar', type: 'region', lat: 25.36, lon: 51.18, alt: 0.041 },
  { name: 'Romania', type: 'region', lat: 45.97, lon: 24.97, alt: 0.120 },
  { name: 'Russia', type: 'region', lat: 61.24, lon: 103.68, alt: 0.982 },
  { name: 'Rwanda', type: 'region', lat: -1.94, lon: 29.87, alt: 0.045 },
  { name: 'Saint Barthélemy', type: 'region', aliases: ['St. Barts', 'St-Barthélemy'], lat: 17.90, lon: -62.84, alt: 0.010 },
  { name: 'Saint Helena', type: 'region', lat: -11.94, lon: -10.04, alt: 0.209 },
  { name: 'Saint Kitts and Nevis', type: 'region', lat: 17.25, lon: -62.69, alt: 0.010 },
  { name: 'Saint Lucia', type: 'region', lat: 13.91, lon: -60.98, alt: 0.010 },
  { name: 'Saint Martin', type: 'region', aliases: ['St-Martin'], lat: 18.09, lon: -63.07, alt: 0.010 },
  { name: 'Saint Pierre and Miquelon', type: 'region', lat: 46.93, lon: -56.26, alt: 0.010 },
  { name: 'Saint Vincent and the Grenadines', type: 'region', lat: 13.03, lon: -61.24, alt: 0.017 },
  { name: 'Samoa', type: 'region', lat: -13.76, lon: -172.11, alt: 0.019 },
  { name: 'San Marino', type: 'region', lat: 43.94, lon: 12.46, alt: 0.010 },
  { name: 'Saudi Arabia', type: 'region', lat: 24.25, lon: 45.13, alt: 0.403 },
  { name: 'Senegal', type: 'region', lat: 14.50, lon: -14.46, alt: 0.113 },
  { name: 'Serbia', type: 'region', lat: 44.21, lon: 20.91, alt: 0.102 },
  { name: 'Seychelles', type: 'region', lat: -4.67, lon: 55.46, alt: 0.010 },
  { name: 'Sierra Leone', type: 'region', lat: 8.45, lon: -11.79, alt: 0.080 },
  { name: 'Singapore', type: 'region', lat: 1.36, lon: 103.82, alt: 0.010 },
  { name: 'Sint Maarten', type: 'region', lat: 18.04, lon: -63.07, alt: 0.010 },
  { name: 'Slovakia', type: 'region', lat: 48.68, lon: 19.70, alt: 0.055 },
  { name: 'Slovenia', type: 'region', lat: 46.15, lon: 14.95, alt: 0.038 },
  { name: 'Solomon Islands', type: 'region', lat: -9.22, lon: 161.30, alt: 0.159 },
  { name: 'Somalia', type: 'region', lat: 5.14, lon: 46.18, alt: 0.347 },
  { name: 'South Africa', type: 'region', lat: -34.55, lon: 27.17, alt: 0.631 },
  { name: 'South Korea', type: 'region', aliases: ['Korea'], lat: 35.91, lon: 128.47, alt: 0.141 },
  { name: 'South Sudan', type: 'region', lat: 7.86, lon: 29.71, alt: 0.225 },
  { name: 'Spain', type: 'region', lat: 35.71, lon: -6.92, alt: 0.410 },
  { name: 'Sri Lanka', type: 'region', lat: 7.88, lon: 80.79, alt: 0.100 },
  { name: 'Sudan', type: 'region', lat: 15.43, lon: 30.22, alt: 0.346 },
  { name: 'Suriname', type: 'region', lat: 3.92, lon: -56.02, alt: 0.108 },
  { name: 'Sweden', type: 'region', lat: 62.19, lon: 17.65, alt: 0.351 },
  { name: 'Switzerland', type: 'region', lat: 46.80, lon: 8.21, alt: 0.051 },
  { name: 'Syria', type: 'region', lat: 34.81, lon: 39.06, alt: 0.130 },
  { name: 'São Tomé and Príncipe', type: 'region', aliases: ['São Tomé and Principe'], lat: 0.87, lon: 6.96, alt: 0.043 },
  { name: 'Taiwan', type: 'region', lat: 23.60, lon: 120.11, alt: 0.087 },
  { name: 'Tajikistan', type: 'region', lat: 38.86, lon: 71.23, alt: 0.113 },
  { name: 'Tanzania', type: 'region', lat: -6.36, lon: 34.89, alt: 0.275 },
  { name: 'Thailand', type: 'region', lat: 13.03, lon: 101.51, alt: 0.377 },
  { name: 'Timor-Leste', type: 'region', aliases: ['East Timor'], lat: -8.83, lon: 125.67, alt: 0.047 },
  { name: 'Togo', type: 'region', lat: 8.60, lon: 0.84, alt: 0.130 },
  { name: 'Tonga', type: 'region', lat: -20.01, lon: -174.64, alt: 0.075 },
  { name: 'Trinidad and Tobago', type: 'region', lat: 10.70, lon: -61.22, alt: 0.033 },
  { name: 'Tunisia', type: 'region', lat: 33.78, lon: 9.52, alt: 0.184 },
  { name: 'Turkey', type: 'region', aliases: ['Türkiye'], lat: 38.96, lon: 35.24, alt: 0.214 },
  { name: 'Turkmenistan', type: 'region', lat: 38.97, lon: 59.56, alt: 0.197 },
  { name: 'Turks and Caicos Islands', type: 'region', lat: 21.85, lon: -71.99, alt: 0.010 },
  { name: 'Tuvalu', type: 'region', lat: -8.50, lon: 179.21, alt: 0.010 },
  { name: 'Uganda', type: 'region', lat: 1.38, lon: 32.27, alt: 0.147 },
  { name: 'Ukraine', type: 'region', lat: 48.79, lon: 31.13, alt: 0.185 },
  { name: 'United Arab Emirates', type: 'region', aliases: ['UAE'], lat: 24.34, lon: 53.98, alt: 0.090 },
  { name: 'United Kingdom', type: 'region', aliases: ['UK', 'Britain', 'Great Britain'], lat: 55.43, lon: -3.20, alt: 0.279 },
  { name: 'United States', type: 'region', aliases: ['USA', 'United States of America', 'America'], lat: 36.96, lon: -95.85, alt: 0.674 },
  { name: 'United States Virgin Islands', type: 'region', lat: 18.04, lon: -64.80, alt: 0.018 },
  { name: 'Uruguay', type: 'region', lat: -32.52, lon: -55.78, alt: 0.125 },
  { name: 'Uzbekistan', type: 'region', lat: 41.36, lon: 64.56, alt: 0.221 },
  { name: 'Vanuatu', type: 'region', lat: -16.98, lon: 168.21, alt: 0.169 },
  { name: 'Vatican City', type: 'region', aliases: ['Vatican', 'Holy See'], lat: 41.90, lon: 12.43, alt: 0.010 },
  { name: 'Venezuela', type: 'region', lat: 6.43, lon: -66.60, alt: 0.295 },
  { name: 'Vietnam', type: 'region', lat: 15.96, lon: 105.79, alt: 0.377 },
  { name: 'Wallis and Futuna', type: 'region', lat: -13.77, lon: -177.16, alt: 0.029 },
  { name: 'Western Sahara', type: 'region', lat: 24.23, lon: -12.89, alt: 0.178 },
  { name: 'Yemen', type: 'region', lat: 15.66, lon: 48.53, alt: 0.173 },
  { name: 'Zambia', type: 'region', lat: -13.12, lon: 27.82, alt: 0.253 },
  { name: 'Zimbabwe', type: 'region', lat: -19.02, lon: 29.12, alt: 0.175 },
  { name: 'Åland', type: 'region', lat: 60.21, lon: 20.07, alt: 0.010 },
]

/** a search result: a city (the default altitude) or a place (its own) */
export type GlobePlace = (City & { type: 'city'; alt?: undefined }) | Place

/** each type's label in the results, "Paris · City" (the interface's strings) */
export const PLACE_TYPE_LABEL = {
  city: 'City|globe place type',
  region: 'Country or region|globe place type',
  continent: 'Continent|globe place type',
  ocean: 'Ocean|globe place type',
} as const satisfies Record<PlaceType, string>

const ALL: readonly GlobePlace[] = [
  ...CITIES.map((city) => ({ ...city, type: 'city' as const })),
  ...PLACES,
]

const key = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[\s.-]/g, '')

const keys = ALL.map((place) => [place.name, ...(place.aliases ?? [])].map(key))

/**
 * The city or place with this name or alias, ignoring case, accents, spaces, hyphens and dots;
 * a city first when a city and a place share a name
 */
export function findPlace(query: string): GlobePlace | null {
  const wanted = key(query)
  const i = keys.findIndex((names) => names.includes(wanted))
  return i < 0 ? null : ALL[i]!
}

const searchable = ALL.map((place) => ({
  place,
  english: normalizeText(place.name),
  aliases: (place.aliases ?? []).map(normalizeText),
}))

/**
 * The cities and places that match a query, best first (as `searchCities`): found by the name
 * in `names` (the interface language), the English name and the aliases
 */
export function searchPlaces(query: string, limit = 8, names?: CityNames): GlobePlace[] {
  if (limit <= 0) return []
  const text = /^\s*(?:\p{L}\.){2,}\s*$/u.test(query) ? query.replaceAll('.', '') : query
  return rank(searchable, text, ({ place, english, aliases }) => {
    const local = names?.[place.name] ? normalizeText(names[place.name]!) : english
    return { name: local, others: local === english ? aliases : [english, ...aliases] }
  })
    .slice(0, limit)
    .map(({ place }) => place)
}
