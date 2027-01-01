// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Herramientas',
  failed: 'No se pudo abrir la herramienta: {error}',
  copy: 'Copiar',
  copied: 'Copiado',
  notCopied: 'El navegador no permitió copiar.',
  files: 'Archivos',
  everyday: 'Para el día a día',
  'short_merge-pdf': 'Combinar PDF',
  'short_compress-pictures': 'Comprimir imágenes',
  'short_remove-background': 'Quitar fondo',
  'short_picture-text': 'Extraer texto de una imagen',
  'short_recording-text': 'Transcribir una grabación',
  tool_calculator: 'Calculadora',
  tool_qr: 'Código QR',
  tool_zones: 'Husos horarios',
  tool_timer: 'Temporizador',
  tool_dates: 'Fechas',
  tool_units: 'Unidades',
  tool_text: 'Texto',
  about_calculator: 'Operaciones, porcentajes y préstamos',
  about_qr: 'Crea o lee un código',
  about_zones: 'Un mismo instante en varias ciudades',
  about_timer: 'Cuenta atrás y cronómetro',
  about_dates: 'Calendario, festivos y días entre fechas',
  about_units: 'Longitud, peso, temperatura y más',
  about_text: 'Cuenta, ordena, limpia y compara',
  words_convert:
    'convertidor de archivos, conversor de archivos, cambiar de formato, convertir varios archivos a la vez, conversión masiva, convertir a otro formato',
  words_calculator:
    'cálculo, sumar, porcentaje, descuento, rebaja, préstamo, interés, cuota mensual, hipoteca, financiamiento',
  words_qr:
    'código de barras, escanear qr, lector qr, generar qr, qr wifi, qr wi-fi, qr de contacto, vcard, escanear con la cámara, leer qr desde una foto',
  words_zones:
    'reloj mundial, diferencia horaria, zona horaria, hora local, hora en el mundo, qué hora es, hora de reunión, utc, gmt',
  words_timer:
    'cronómetro, cuenta atrás, cuenta regresiva, alarma, temporizador de cocina, tiempos por vuelta, medir tiempo',
  words_dates:
    'calendario, festivo, feriado, día no laborable, días no laborables, edad, cumpleaños, días entre fechas, cuántos días faltan, día hábil, días hábiles, días laborables, sumar días, número de semana',
  words_units:
    'conversor de unidades, convertidor de unidades, longitud, peso, temperatura, superficie, área, volumen, velocidad, datos, pulgadas a cm, libras a kg, fahrenheit a celsius, metros cuadrados, litro, megabyte',
  words_text:
    'contar palabras, contador de palabras, contar caracteres, contador de caracteres, comparar textos, diferencias, ordenar líneas, eliminar líneas duplicadas, cambiar mayúsculas y minúsculas, pasar a mayúsculas, pasar a minúsculas, tiempo de lectura',
  'words_merge-pdf':
    'fusionar pdf, unir pdf, juntar pdf, unificar pdf, agrupar varios pdf, crear un solo pdf',
  'words_compress-pictures':
    'reducir el peso de una imagen, hacer una foto más ligera, comprimir una foto, reducir tamaño de jpg, compresor de imágenes, reducir tamaño de archivo, redimensionar imagen',
  'words_remove-background':
    'eliminar fondo, borrar fondo, fondo transparente, imagen sin fondo, recortar la silueta, aislar el sujeto, recortar una persona',
  'words_picture-text':
    'ocr, reconocimiento de texto, reconocimiento óptico de caracteres, escanear texto, pasar foto a texto, copiar texto de una imagen, leer texto de un escaneo, convertir un escaneo en texto',
  'words_recording-text':
    'transcribir audio, transcripción de audio, audio a texto, voz a texto, convertir mp3 a texto, transcribir un archivo de audio, pasar una nota de voz a texto',
} satisfies Record<keyof typeof en, string>
