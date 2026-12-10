// Tách text thành token để tra wordlist.
// Chỉ token chữ cái thuần (3-20 ký tự) được score; số, hash, semver, URL,
// identifier dạng camelCase/snake_case đều là neutral và không bao giờ bị nghi.
// Token 1-2 ký tự không score: quá nhiều va chạm tiếng Anh (do, to, go...) và
// tín hiệu không đáng tin.
const TOKEN_SEPARATOR = /[^a-z0-9]+/;
const SCORABLE_TOKEN = /^[a-z]{3,20}$/;

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(TOKEN_SEPARATOR)
    .filter((token) => SCORABLE_TOKEN.test(token));
}
