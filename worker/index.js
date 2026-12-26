import assets, { buildRevision } from 'virtual:hyperfootball-assets';
import { createWorker } from './app.js';

export default createWorker(assets, { revision: buildRevision });
