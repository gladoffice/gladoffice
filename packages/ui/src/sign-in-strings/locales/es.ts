// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  signInWith: 'Iniciar sesión con {service}',
  useToken: 'Usar un token de acceso en su lugar',
  signedInAs: 'Sesión iniciada como {name}',
  signedIn: 'Sesión iniciada',
  signOut: 'Cerrar sesión',
  enterCode: 'Introduce este código en GitHub:',
  copy: 'Copiar',
  copied: 'Copiado',
  openService: 'Abrir {service}',
  waiting: 'Esperando a {service}…',
  cancel: 'Cancelar',
  goBack: 'Vuelve a GladOffice. Puedes cerrar esta página.',
  session:
    'El llavero del sistema no está disponible: la sesión se mantiene hasta que cierres GladOffice.',
  failedDenied: 'Se rechazó el inicio de sesión.',
  failedExpired: 'Se agotó el tiempo para iniciar sesión. Inténtalo de nuevo.',
  failedPort:
    'Otro programa de este equipo bloquea el inicio de sesión. Ciérralo o usa un token de acceso.',
  failedOffline: 'No se pudo conectar con {service}. Comprueba tu conexión.',
  failedBusy: '{service} está ocupado. Inténtalo más tarde.',
  failed: 'No se pudo iniciar sesión: {error}',
  signedOut: 'Tu sesión ha terminado. Vuelve a iniciar sesión.',
  repository: 'Repositorio',
  chooseRepository: 'Elegir un repositorio',
  loading: 'Cargando…',
  createRepository: 'Crear un repositorio',
  allowRepository: 'Permitir que GladOffice use un repositorio',
  noRepository:
    'GladOffice todavía no puede usar ningún repositorio. Elige uno en GitHub o crea uno primero.',
  repositoryRefused:
    'GladOffice no puede escribir en este repositorio. Elígelo con «Permitir que GladOffice use un repositorio».',
  account: 'Cuenta',
  chooseAccount: 'Elegir una cuenta',
  accountRefused:
    'Cloudflare no lo ha permitido. Cierra sesión y luego inicia sesión con la cuenta correcta.',
  tokenPage: 'Abrir la página de tokens en GitHub',
  tokenRepository: 'Elige allí el repositorio y crea el token.',
  tokenPaste: 'Pega el token aquí.',
  importSteps: 'Elige allí GitHub y {repository}, y pulsa Save and Deploy.',
} satisfies Record<keyof typeof en, string>
