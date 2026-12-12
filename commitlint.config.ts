import type { UserConfig } from '@commitlint/types';
import { RuleConfigSeverity } from '@commitlint/types';
import englishEnforcement from './tools/plugins/commitlint/english-enforcement/index.ts';
import mood from './tools/plugins/commitlint/mood/index.ts';
import nxScopes from './tools/plugins/commitlint/nx-scopes/index.ts';

const EXTRA_SCOPES = ['release', 'deps'];

export const config: UserConfig = {
  extends: ['@commitlint/config-conventional'],
  plugins: [englishEnforcement, mood, nxScopes],
  rules: {
    // Subject phải ở imperative mood; rule quét và kiểm động từ đầu tiên
    // nó tìm thấy, không dừng ở từ đầu tiên.
    'mood/subject-imperative': [RuleConfigSeverity.Error, 'always'],
    // Policy 2 tầng: english-validator chỉ quản NGÔN NGỮ (body chặn tiếng
    // Việt/Latin khác; ký hiệu, dấu câu, emoji không thuộc trách nhiệm của
    // nó); charset policy nằm ở plugin: title phải ASCII thuần 100%.
    // Dấu cấu trúc ( ) : ! đều là ASCII nên không bị ascii-only-header chặn.
    'english-only': [RuleConfigSeverity.Error, 'always'],
    'ascii-only-header': [RuleConfigSeverity.Error, 'always'],
    'header-max-length': [RuleConfigSeverity.Disabled],
    'subject-max-length': [RuleConfigSeverity.Error, 'always', 80],
    // Từ nay mọi commit phải có scope; phạm vi hợp lệ do nx-scopes/scope-enum
    // quyết định, rule này chỉ cấm thiếu scope hoàn toàn.
    'scope-empty': [RuleConfigSeverity.Error, 'never'],
    // Scope = đúng một tên project Nx (một commit một project — owner:
    // AGENTS.md Ship); extras `deps`/`release` nằm ngoài project. Rule liệt
    // kê project bằng walk project.json với workspace root là process.cwd()
    // của runner commitlint (thay @commitlint/config-nx-scopes vốn spawn
    // graph Nx).
    'nx-scopes/scope-enum': [
      RuleConfigSeverity.Error,
      'always',
      { extras: EXTRA_SCOPES },
    ],
  },
};

export default config;
