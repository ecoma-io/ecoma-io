import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  declaredNames,
  fileDeclaresSymbol,
  scanSemanticIds,
} from '../src/scan.ts';
import { linkSource, proposeFromScan } from '../src/proposals.ts';
import { loadCanonical, writeYaml } from '../src/workspace.ts';

const temporary: string[] = [];

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'knowledge-scan-'));
  temporary.push(root);
  return root;
}

function write(root: string, path: string, content: string): void {
  const file = join(root, path);
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content, 'utf8');
}

afterEach(() => {
  while (temporary.length > 0) {
    const root = temporary.pop();
    if (root !== undefined) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

describe('scanSemanticIds', () => {
  it('finds static class declarations and exported constants', () => {
    const root = workspace();
    write(
      root,
      'libs/contexts/identity/business/src/otp-challenge.ts',
      `
      import { semanticId } from '@workspace/business-primitives';
      export class OtpChallenge {
        static readonly semanticId = semanticId('identity', 'aggregate', 'otp-challenge');
      }
      export const issued = semanticId('identity', 'domain-event', 'otp-challenge-issued');
      const ignored = 'not a semantic id';
      `,
    );
    write(
      root,
      'libs/contexts/identity/business/src/otp-challenge.test.ts',
      `
      const semanticId = (...args: string[]) => args.join(':');
      const fixture = semanticId('identity', 'aggregate', 'fixture');
      `,
    );

    expect(scanSemanticIds(root)).toEqual([
      {
        id: 'identity:aggregate:otp-challenge',
        context: 'identity',
        kind: 'aggregate',
        name: 'otp-challenge',
        path: 'libs/contexts/identity/business/src/otp-challenge.ts',
        symbol: 'OtpChallenge',
      },
      {
        id: 'identity:domain-event:otp-challenge-issued',
        context: 'identity',
        kind: 'domain-event',
        name: 'otp-challenge-issued',
        path: 'libs/contexts/identity/business/src/otp-challenge.ts',
        symbol: 'issued',
      },
    ]);
  });

  it('ignores invalid semantic id arguments', () => {
    const root = workspace();
    write(
      root,
      'foundation/business-primitives/src/bad.ts',
      `
      const dynamic = 'aggregate';
      class Thing {
        static readonly semanticId = semanticId('identity', dynamic, 'thing');
      }
      class Other {
        static readonly semanticId = semanticId('identity', 'aggregate');
      }
      `,
    );

    expect(scanSemanticIds(root)).toEqual([]);
  });
});

describe('fileDeclaresSymbol', () => {
  it('detects class, variable and type declarations', () => {
    const root = workspace();
    write(
      root,
      'contexts/identity/business/src/email.ts',
      `
      export type EmailLike = { value: string };
      export interface EmailShape { value: string }
      export class Email {}
      export const email = 1;
      `,
    );
    const file = join(root, 'contexts/identity/business/src/email.ts');

    expect(fileDeclaresSymbol(file, 'Email')).toBe(true);
    expect(fileDeclaresSymbol(file, 'EmailLike')).toBe(true);
    expect(fileDeclaresSymbol(file, 'EmailShape')).toBe(true);
    expect(fileDeclaresSymbol(file, 'email')).toBe(true);
    expect(fileDeclaresSymbol(file, 'Missing')).toBe(false);
    expect(declaredNames(readFileSync(file, 'utf8'), file).size).toBe(4);
    expect(fileDeclaresSymbol(join(root, 'missing.ts'), 'Email')).toBe(false);
  });
});

describe('proposeFromScan', () => {
  it('writes proposals once and never duplicates canonical knowledge', () => {
    const root = workspace();
    write(
      root,
      'libs/contexts/identity/business/src/otp-challenge.ts',
      `
      import { semanticId } from '@workspace/business-primitives';
      export class OtpChallenge {
        static readonly semanticId = semanticId('identity', 'aggregate', 'otp-challenge');
      }
      export const issued = semanticId('identity', 'domain-event', 'otp-challenge-issued');
      `,
    );
    writeYaml(join(root, 'know/artifacts/contexts/identity.yaml'), {
      id: 'identity:aggregate:otp-challenge',
      kind: 'aggregate',
      title: 'OTP Challenge',
      context: 'identity',
      status: 'approved',
      summary: 'Approved aggregate.',
      relations: [],
      sourceMappings: [],
      provenance: {
        origin: 'authored',
        author: 'john',
        createdAt: '2026-12-10',
        approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
      },
    });

    const first = proposeFromScan(root);
    const second = proposeFromScan(root);

    expect(first.written).toHaveLength(1);
    expect(first.skipped).toEqual(['identity:aggregate:otp-challenge']);
    expect(second.written).toHaveLength(0);
    const proposal = loadCanonical(root).artifacts.find(
      (artifact) => artifact.id === 'identity:aggregate:otp-challenge',
    );
    expect(proposal?.status).toBe('approved');
  });
});

describe('linkSource', () => {
  it('validates the target and stores only a proposal', () => {
    const root = workspace();
    write(
      root,
      'contexts/identity/business/src/email.ts',
      'export class Email {}\n',
    );
    writeYaml(join(root, 'know/artifacts/email.yaml'), {
      id: 'identity:value-object:email',
      kind: 'value-object',
      title: 'Email',
      context: 'identity',
      status: 'approved',
      summary: 'Email value object.',
      relations: [],
      sourceMappings: [],
      provenance: {
        origin: 'authored',
        author: 'john',
        createdAt: '2026-12-10',
        approval: { approvedBy: 'john', approvedAt: '2026-12-10' },
      },
    });

    expect(() =>
      linkSource(root, 'identity:value-object:email', {
        role: 'implementation',
        path: 'contexts/identity/business/src/missing.ts',
        symbol: 'Email',
      }),
    ).toThrow('does not exist');
    expect(() =>
      linkSource(root, 'identity:value-object:email', {
        role: 'implementation',
        path: 'contexts/identity/business/src/email.ts',
        symbol: 'Missing',
      }),
    ).toThrow('does not declare');

    const proposal = linkSource(root, 'identity:value-object:email', {
      role: 'implementation',
      path: 'contexts/identity/business/src/email.ts',
      symbol: 'Email',
    });
    expect(readFileSync(proposal, 'utf8')).toContain('status: proposed');
    expect(loadCanonical(root).artifacts[0]?.sourceMappings).toEqual([]);
  });
});
