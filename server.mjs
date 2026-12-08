// Local server: node server.mjs → http://localhost:7860
import http from 'node:http';
import { handle, models } from './lib/app.mjs';

const PORT = Number(process.env.PORT || 7860);
http.createServer(handle).listen(PORT, () => console.log(`Daleel demo on http://localhost:${PORT}  (models: ${models.join(', ')})`));
