// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'Fecha',
  chooseDate: 'Elegir una fecha',
  previousMonth: 'Mes anterior',
  nextMonth: 'Mes siguiente',
  time: 'Hora en {city}',
  now: 'Ahora',
  copy: 'Copiar la hora mostrada para cada ciudad',
  add: 'Añadir una ciudad, un país o una región',
  nothingFound:
    'No se encontró ninguna ciudad. Prueba con una ciudad cercana más grande, el país o la región.',
  yourTime: 'Tu hora local',
  remove: 'Quitar {city}',
  workingHours: 'Horario laboral, de {from} a {to}',
  everyone: 'Coincidencia de horarios laborales',
  nobody: 'No hay ninguna hora que coincida con el horario laboral de todas las ciudades.',
  forward: 'El reloj se adelanta {time} el {date}',
  back: 'El reloj se atrasa {time} el {date}',
} satisfies Record<keyof typeof en, string>
