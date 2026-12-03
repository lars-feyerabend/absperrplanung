import { realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

export const ORIGIN = 'app://absperrplanung';
const publicPath = (path) => path === 'index.html' || path === 'styles.css' || /^(src|fonts|assets)\//.test(path);

export async function appFile(root, address) {
  const url = new URL(address);
  if (url.protocol + '//' + url.host !== ORIGIN || url.username || url.password) throw new Error('Unbekannte Adresse.');
  const path = decodeURIComponent(url.pathname.slice(1)) || 'index.html';
  if (!publicPath(path) || /[\\:\0]/.test(path) || path.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('Datei nicht freigegeben.');
  }
  const base = await realpath(root);
  const target = await realpath(join(base, path));
  if (!publicPath(relative(base, target).split(sep).join('/'))) throw new Error('Datei nicht freigegeben.');
  return target;
}
