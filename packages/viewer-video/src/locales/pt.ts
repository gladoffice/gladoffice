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
  saveFailed: 'Não foi possível salvar este vídeo neste formato',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
