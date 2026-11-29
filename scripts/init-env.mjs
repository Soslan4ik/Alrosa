import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
if (existsSync('.env')) console.log('.env уже существует; содержимое сохранено.');
else {
  const text = readFileSync('.env.example', 'utf8').replace(
    'replace-with-a-random-string-of-at-least-32-characters',
    randomBytes(48).toString('hex'),
  );
  writeFileSync('.env', text, { mode: 0o600 });
  console.log('Создан локальный .env со случайным SESSION_SECRET.');
}
