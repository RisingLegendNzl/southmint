// Vercel's way in. Every page and API call that isn't a plain file comes through here.
import { loadConfig } from '../server/config.js';
import { assemble } from '../server/index.js';

let handler;
try {
  ({ handler } = await assemble({ config: loadConfig() }));
} catch (error) {
  // A setting has a value that can't work. Say which one, so it can be fixed from a phone. Values are never shown.
  console.error(error);
  handler = (request, response) => {
    response.statusCode = 503;
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.setHeader('Cache-Control', 'no-store');
    response.end(`Southmint can't start because of a setting:\n\n${error.message}\n\nFix it in Vercel under Settings, Environment Variables, then redeploy.`);
  };
}

export default (request, response) => handler(request, response);

// Stripe signs the exact bytes it sends, so nothing may read or change the body before we do.
export const config = { api: { bodyParser: false } };
