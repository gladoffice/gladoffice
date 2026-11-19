// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Vídeo',
  play: 'Reproduzir',
  pause: 'Pausar',
  frameBack: 'Quadro anterior',
  frameForward: 'Próximo quadro',
  position: 'Posição',
  speed: 'Velocidade',
  volume: 'Volume',
  mute: 'Silenciar',
  unmute: 'Ativar o som',
  fullScreen: 'Tela cheia',
  exitFullScreen: 'Sair da tela cheia',
  markStart: 'Definir início',
  markEnd: 'Definir fim',
  clearPart: 'Limpar trecho',
  part: 'Trecho {start} – {end}',
  saveFrame: 'Salvar quadro como PNG',
  editFrame: 'Editar quadro em Imagem',
  cannotPlay: 'Este vídeo não pode ser reproduzido neste navegador',
  damaged: 'Este arquivo parece danificado ou não é um vídeo',
  noPicture: 'Este navegador não consegue exibir a imagem do vídeo, mas o áudio continua tocando',
  noPictureSilent: 'Este navegador não consegue exibir a imagem do vídeo',
  saveFailed: 'Não foi possível salvar este vídeo neste formato',
  noSound:
    'Este navegador não consegue codificar o áudio para {format}: o vídeo salvo fica sem áudio',
  scaledDown:
    'Este navegador não consegue codificar {format} neste tamanho de vídeo: ele foi salvo em {width} × {height}',
} satisfies Record<keyof typeof en, string>
