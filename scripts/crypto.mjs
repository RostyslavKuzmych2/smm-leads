// Шифрування списку: PBKDF2-SHA256 -> AES-256-GCM. Той самий формат розшифровує сторінка через WebCrypto.
import { createCipheriv, createDecipheriv, pbkdf2Sync, randomBytes } from 'node:crypto';

export const ITERATIONS = 600000;
const keyOf = (password, salt, iterations) => pbkdf2Sync(password, salt, iterations, 32, 'sha256');

// salt попереднього файлу зберігається, щоб телефон не питав пароль після кожного оновлення.
export function seal(value, password, salt = randomBytes(16).toString('base64')) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyOf(password, Buffer.from(salt, 'base64'), ITERATIONS), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final(), cipher.getAuthTag()]);
  return JSON.stringify({ v: 1, iterations: ITERATIONS, salt, iv: iv.toString('base64'), data: data.toString('base64') });
}

export function open(text, password) {
  const box = JSON.parse(text);
  const data = Buffer.from(box.data, 'base64');
  const key = keyOf(password, Buffer.from(box.salt, 'base64'), box.iterations);
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
  decipher.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([decipher.update(data.subarray(0, -16)), decipher.final()]);
  return { value: JSON.parse(plain.toString('utf8')), salt: box.salt };
}

export function password() {
  const value = (process.env.SITE_PASSWORD || '').trim();
  if (value.length < 12) {
    throw new Error('SITE_PASSWORD не задано або коротший за 12 символів');
  }
  return value;
}
