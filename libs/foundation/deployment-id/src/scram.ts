import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';

const SCRAM_ITERATIONS = 4096;
const SCRAM_KEY_LENGTH = 32;

export const scramSalt = (password: string): string =>
  createHash('sha256').update(`ecoma-scram:${password}`).digest('base64');

const hmacSha256 = (key: Buffer, value: string): Buffer =>
  createHmac('sha256', key).update(value).digest();

export const scramVerifier = (password: string, salt?: string): string => {
  const saltB64 = salt ?? scramSalt(password);
  const salted = pbkdf2Sync(
    password,
    Buffer.from(saltB64, 'base64'),
    SCRAM_ITERATIONS,
    SCRAM_KEY_LENGTH,
    'sha256',
  );
  const clientKey = hmacSha256(salted, 'Client Key');
  const storedKey = createHash('sha256').update(clientKey).digest();
  const serverKey = hmacSha256(salted, 'Server Key');
  return `SCRAM-SHA-256$${SCRAM_ITERATIONS}:${saltB64}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
};

export const isScramVerifier = (value: string): boolean =>
  /^SCRAM-SHA-256\$\d+:[A-Za-z0-9+/]+=*\$[A-Za-z0-9+/]+=*:[A-Za-z0-9+/]+=*$/.test(
    value,
  );

export const freshScramSalt = (): string => randomBytes(16).toString('base64');
