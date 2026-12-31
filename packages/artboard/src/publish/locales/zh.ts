// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  'Site name': '站点名称',
  'API token': 'API令牌',
  'It needs these permissions: Workers Scripts, Edit, and Account Settings, Read.':
    '该令牌需要以下权限：Workers Scripts，Edit；以及Account Settings，Read。',
  'Create a token': '创建令牌',
  'Anyone on the internet can open the site.': '互联网上的任何人都可以打开此站点。',
  Publish: '发布',
  'Publishing…': '正在发布…',
  'Preparing the files…': '正在准备文件…',
  '{done} of {total} files sent': '已发送{done}/{total}个文件',
  'Forget token': '忘记令牌',
  'Your website is online.': '你的网站已上线。',
  'A new address can take a minute to answer.': '新地址可能需要一分钟才能访问。',
  Open: '打开',
  'The system keychain is not available: the token is kept until you close GladOffice.':
    '系统钥匙串不可用：令牌只保留到你关闭GladOffice为止。',
  'Use small letters, digits and hyphens for the name, with no hyphen at the ends.':
    '名称请使用小写字母、数字和连字符，开头和结尾不能是连字符。',
  'Cloudflare did not accept the token.': 'Cloudflare未接受此令牌。',
  'The token lacks a permission.': '此令牌缺少某项权限。',
  'The token reaches several accounts. Create one for a single account.':
    '此令牌可访问多个账号。请创建一个仅用于单个账号的令牌。',
  'Your Cloudflare account has no workers.dev address yet. Open Workers & Pages in its dashboard once, then try again.':
    '你的Cloudflare账号还没有workers.dev地址。请在其控制台中打开一次Workers & Pages，然后重试。',
  'Your account already has a Worker with this name, and this document did not publish it. Choose another name.':
    '你的账号中已有同名的Worker，且它不是由本文档发布的。请换一个名称。',
  'Cloudflare takes files of up to 25 MB: {file}': 'Cloudflare只接受不超过25 MB的文件：{file}',
  'The website has more than 20,000 files.': '网站的文件超过20,000个。',
  'Cloudflare is busy. Try again later.': 'Cloudflare正忙。请稍后重试。',
  'Cloudflare could not be reached. Check your connection.':
    '无法连接到Cloudflare。请检查网络连接。',
  'Publishing failed: {error}': '发布失败：{error}',
  'Give it only this repository, with the permissions Contents and Workflows, Read and write.':
    '仅授予它访问此仓库的权限，并授予Contents和Workflows权限（Read and write）。',
  'Give it only this repository, with the permission Contents, Read and write.':
    '仅授予它访问此仓库的权限，并授予Contents权限（Read and write）。',
  'Write the repository as owner/name.': '请按owner/name的格式填写仓库。',
  'The repository has no such branch. Leave the field empty for its default branch.':
    '仓库中没有这个分支。将此字段留空即可使用默认分支。',
  'Use letters, digits, dots, hyphens and slashes for the folder.':
    '文件夹请使用字母、数字、点、连字符和斜杠。',
  'GitHub did not accept the token.': 'GitHub未接受此令牌。',
  'GitHub does not show this repository to the token. Check its name and the token.':
    'GitHub未向此令牌显示该仓库。请检查仓库名称和令牌。',
  'The branch is protected. Choose another branch.': '该分支受保护。请选择其他分支。',
  'The repository has files that are not from this website ({file}), and nothing was changed. Choose another repository or a new folder in it.':
    '仓库中有不属于本网站的文件（{file}），未做任何更改。请选择其他仓库，或在其中使用新文件夹。',
  'The website of another document is here. Choose another repository or a new folder in it.':
    '这里是另一个文档的网站。请选择其他仓库，或在其中使用新文件夹。',
  'GitHub takes files of up to 100 MB: {file}': 'GitHub只接受不超过100 MB的文件：{file}',
  'The repository has too many files.': '仓库中的文件过多。',
  'GitHub is busy or asks for a pause. Try again later.': 'GitHub正忙或要求暂停。请稍后重试。',
  'GitHub could not be reached. Check your connection.': '无法连接到GitHub。请检查网络连接。',
  'The website is in your GitHub repository.': '网站已在你的GitHub仓库中。',
  'The repository already has this version of the website.': '仓库中已经是网站的当前版本。',
  Repository: '仓库',
  'GitHub token': 'GitHub令牌',
  'Remember the token in this browser, unencrypted': '在此浏览器中记住令牌（不加密）',
  Options: '选项',
  Branch: '分支',
  'Default branch': '默认分支',
  'Folder in the repository': '仓库中的文件夹',
  'Publish as': 'Publish as',
  'Website files': 'Website files',
  'Astro project': 'Astro project',
  'Hugo project': 'Hugo project',
  'Publish with GitHub Actions': '使用GitHub Actions发布',
  'Everyone can see the files of a public repository.': '任何人都能看到公开仓库中的文件。',
  'Only once: add the secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID to the repository, then run the workflow again. After that every Publish updates the website.':
    '仅需一次：将密钥CLOUDFLARE_API_TOKEN和CLOUDFLARE_ACCOUNT_ID添加到仓库，然后重新运行工作流。此后每次“发布”都会更新网站。',
  'Add the secrets': '添加密钥',
  'Only once: in Cloudflare, create an application from this repository. After that every Publish updates the website.':
    '仅需一次：在Cloudflare中基于此仓库创建应用。此后每次“发布”都会更新网站。',
  'How to connect the repository': '如何连接仓库',
  'Project name': '项目名称',
  'Build command': '构建命令',
  'Root directory': '根目录',
  'Articles changed in the repository, left as they are: {count}':
    '仓库中已更改、保持原样的文章：{count}',
  'Edit articles…': '编辑文章…',
} satisfies Record<keyof typeof en, string>
