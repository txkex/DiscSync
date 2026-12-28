const path = require('path');
(async () => {
  const { packager } = await import('@electron/packager');
  const root = path.join(__dirname, '..');
  console.log((await packager({ dir: root, name: 'DiscSync', platform: 'win32', arch: 'x64', out: process.env.OUT || path.join(root, 'dist'), overwrite: true, prune: true, icon: path.join(root, 'ui/icon.ico'), extraResource: [path.join(root, 'ui/icon.ico')], ignore: [/^\/(dist|test|scripts|docs|\.git[^\/]*)($|\/)/] })).join());
})().catch(e => { console.error(e); process.exit(1); });
