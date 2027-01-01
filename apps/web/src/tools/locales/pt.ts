// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Ferramentas',
  failed: 'Não foi possível abrir a ferramenta: {error}',
  copy: 'Copiar',
  copied: 'Copiado',
  notCopied: 'O navegador não permitiu copiar.',
  files: 'Arquivos',
  everyday: 'Dia a dia',
  'short_merge-pdf': 'Mesclar PDFs',
  'short_compress-pictures': 'Compactar imagens',
  'short_remove-background': 'Remover fundo',
  'short_picture-text': 'Texto de uma imagem',
  'short_recording-text': 'Texto de uma gravação',
  tool_calculator: 'Calculadora',
  tool_qr: 'Código QR',
  tool_zones: 'Fusos horários',
  tool_timer: 'Temporizador',
  tool_dates: 'Datas',
  tool_units: 'Unidades',
  tool_text: 'Texto',
  about_calculator: 'Cálculos, porcentagens e empréstimos',
  about_qr: 'Criar ou ler códigos QR',
  about_zones: 'O mesmo momento em várias cidades',
  about_timer: 'Contagem regressiva e cronômetro',
  about_dates: 'Calendário, feriados e intervalo entre datas',
  about_units: 'Comprimento, peso, temperatura e mais',
  about_text: 'Contar, ordenar, organizar e comparar',
  words_convert:
    'conversor de arquivos, mudar o formato, converter vários arquivos, converter para outro formato, converter arquivos de uma vez, conversão em massa',
  words_calculator:
    'cálculo, somar, porcentagem, desconto, empréstimo, juros, prestação mensal, parcela, financiamento',
  words_qr:
    'código de barras, escanear qr, ler qr, leitor qr, gerar qr, qr wifi, qr wi-fi, qr de contato, vcard, ler com a câmera, escanear qr pela foto',
  words_zones:
    'relógio mundial, diferença de horário, diferença de fuso, hora local, hora em outras cidades, que horas são, horário de reunião, utc, gmt',
  words_timer:
    'cronômetro, contagem regressiva, alarme, timer, timer de cozinha, tempo de volta, cronometrar',
  words_dates:
    'calendário, feriado, dia de folga, dias de folga, idade, calcular idade, aniversário, dias entre datas, quantos dias faltam, dia útil, dias úteis, somar dias, número da semana',
  words_units:
    'conversor de unidades, converter medidas, comprimento, peso, temperatura, área, volume, velocidade, dados, polegadas em cm, libras em kg, fahrenheit para celsius, metro quadrado, litro, km/h, megabyte',
  words_text:
    'contar palavras, contador de palavras, contar caracteres, contador de caracteres, comparar textos, diferenças, ordenar linhas, remover linhas duplicadas, mudar maiúsculas e minúsculas, passar para maiúsculas, passar para minúsculas, tempo de leitura',
  'words_merge-pdf':
    'juntar pdf, unir pdf, combinar pdf, agrupar arquivos pdf, juntar vários pdfs, criar um único pdf',
  'words_compress-pictures':
    'reduzir o tamanho de uma imagem, compactar uma foto, comprimir foto, diminuir o tamanho do arquivo, foto mais leve, compressor de imagens, reduzir jpg, redimensionar imagem',
  'words_remove-background':
    'tirar fundo, apagar fundo, fundo transparente, imagem sem fundo, recortar pessoa, isolar o objeto, recortar o assunto da foto',
  'words_picture-text':
    'ocr, reconhecimento de texto, reconhecimento óptico de caracteres, escanear texto, passar foto para texto, copiar texto de uma imagem, extrair texto de um documento digitalizado, ler texto de uma foto',
  'words_recording-text':
    'transcrever áudio, transcrição de áudio, áudio para texto, voz para texto, converter mp3 em texto, transcrever arquivo de áudio, passar mensagem de voz para texto',
} satisfies Record<keyof typeof en, string>
