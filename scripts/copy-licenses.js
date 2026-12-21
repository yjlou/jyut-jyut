import { copyFile } from 'fs/promises';

// BSD-2-Clause §2: binary redistributions must carry the copyright notice.
await copyFile('./LICENSE', './dist/LICENSE');
await copyFile('./THIRD_PARTY_NOTICES.txt', './dist/THIRD_PARTY_NOTICES.txt');
