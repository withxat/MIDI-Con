// Cloudflare Pages builds this repository from its root, so it finds Functions here. The handler lives
// with the web app, where its type check and lint run.
export { onRequestPost } from '../../apps/web/functions/api/e'
