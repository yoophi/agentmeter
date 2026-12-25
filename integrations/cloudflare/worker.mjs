import page from '../../src/adapters/presentation/web.html';
import { handle } from './handler.mjs';

export default { fetch: (request, env) => handle(request, env, page) };
