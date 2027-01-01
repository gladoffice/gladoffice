// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': 'Nombre del sitio',
  'API token': 'Token de API',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    'Necesita estos permisos: Workers Scripts, Edit, y Account Settings, Read.',
  'Create a token': 'Crear un token',
  'Anyone on the internet can open the site.':
    'Cualquier persona en internet puede abrir el sitio.',
  Publish: 'Publicar',
  'Publishing…': 'Publicando…',
  'Preparing the files…': 'Preparando los archivos…',
  '{done} of {total} files sent': 'Archivos enviados: {done} de {total}',
  'Forget token': 'Olvidar token',
  'The token could not be removed: {error}': 'No se pudo eliminar el token: {error}',
  'Your website is online.': 'Tu sitio web está en línea.',
  'A new address can take a minute to answer.':
    'Una dirección nueva puede tardar un minuto en responder.',
  Open: 'Abrir',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    'El llavero del sistema no está disponible: el token se conserva hasta que cierres GladOffice.',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    'Usa minúsculas, cifras y guiones en el nombre, sin guion al principio ni al final.',
  'Cloudflare did not accept the token.': 'Cloudflare no aceptó el token.',
  'The token lacks a permission.': 'Al token le falta un permiso.',
  'The token reaches several accounts. Create one for a single account.':
    'El token da acceso a varias cuentas. Crea uno para una sola cuenta.',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    'Tu cuenta de Cloudflare aún no tiene una dirección workers.dev. Abre una vez Workers & Pages en su panel de control y vuelve a intentarlo.',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    'Tu cuenta ya tiene un Worker con este nombre y no lo publicó este documento. Elige otro nombre.',
  'Cloudflare takes files of up to 25 MB: {file}':
    'Cloudflare admite archivos de hasta 25 MB: {file}',
  'The website has more than 20,000 files.': 'El sitio web tiene más de 20.000 archivos.',
  'Cloudflare is busy. Try again later.': 'Cloudflare está ocupado. Vuelve a intentarlo más tarde.',
  'Cloudflare could not be reached. Check your connection.':
    'No se pudo conectar con Cloudflare. Comprueba tu conexión.',
  'Publishing failed: {error}': 'Error al publicar: {error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    'Dale acceso solo a este repositorio, con los permisos Contents y Workflows, Read and write.',
  'Give it only this repository, with the permission Contents, Read and write.':
    'Dale acceso solo a este repositorio, con el permiso Contents, Read and write.',
  'Write the repository as owner/name.': 'Escribe el repositorio como owner/name.',
  'The repository has no such branch. Leave the field empty for its default branch.':
    'El repositorio no tiene esa rama. Deja el campo vacío para usar su rama predeterminada.',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    'Usa letras, cifras, puntos, guiones y barras en la carpeta.',
  'GitHub did not accept the token.': 'GitHub no aceptó el token.',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub no muestra este repositorio al token. Comprueba su nombre y el token.',
  'The branch is protected. Choose another branch.': 'La rama está protegida. Elige otra rama.',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    'El repositorio tiene archivos que no son de este sitio web ({file}) y no se ha cambiado nada. Elige otro repositorio o una carpeta nueva dentro de él.',
  'The website of another document is here. Choose another repository or a new folder in it.':
    'Aquí está el sitio web de otro documento. Elige otro repositorio o una carpeta nueva dentro de él.',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub admite archivos de hasta 100 MB: {file}',
  'The repository has too many files.': 'El repositorio tiene demasiados archivos.',
  'GitHub is busy or asks for a pause. Try again later.':
    'GitHub está ocupado o pide una pausa. Vuelve a intentarlo más tarde.',
  'GitHub could not be reached. Check your connection.':
    'No se pudo conectar con GitHub. Comprueba tu conexión.',
  'The website is in your GitHub repository.': 'El sitio web está en tu repositorio de GitHub.',
  'The repository already has this version of the website.':
    'El repositorio ya tiene esta versión del sitio web.',
  Repository: 'Repositorio',
  'GitHub token': 'Token de GitHub',
  'Remember the token in this browser, unencrypted':
    'Recordar el token en este navegador, sin cifrar',
  Options: 'Opciones',
  Branch: 'Rama',
  'Default branch': 'Rama predeterminada',
  'Folder in the repository': 'Carpeta del repositorio',
  'Publish as': 'Publicar como',
  'Website files': 'Archivos del sitio web',
  'Astro project': 'Proyecto Astro',
  'Hugo project': 'Proyecto Hugo',
  'Publish with GitHub Actions': 'Publicar con GitHub Actions',
  'Everyone can see the files of a public repository.':
    'Cualquier persona puede ver los archivos de un repositorio público.',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    'Solo una vez: añade los secretos CLOUDFLARE_API_TOKEN y CLOUDFLARE_ACCOUNT_ID al repositorio y vuelve a ejecutar el flujo de trabajo. A partir de entonces, cada vez que publiques se actualizará el sitio web.',
  'Add the secrets': 'Añadir los secretos',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    'Solo una vez: en Cloudflare, crea una aplicación a partir de este repositorio. A partir de entonces, cada vez que publiques se actualizará el sitio web.',
  'Project name': 'Nombre del proyecto',
  'Build command': 'Comando de compilación',
  'Root directory': 'Directorio raíz',
  'Articles changed in the repository, left as they are: {count}':
    'Artículos modificados en el repositorio que se han dejado como están: {count}',
  'Edit articles…': 'Editar artículos…',
} satisfies Record<keyof typeof en, string>
