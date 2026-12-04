import fs from 'node:fs';
import { createInterface } from 'node:readline/promises';

/**
 * 创建兼容真 TTY 交互终端与非 TTY 管道输入的统一提问器
 */
export function createPrompter() {
  if (process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    return {
      async ask(question) {
        return rl.question(question);
      },
      close() {
        rl.close();
      }
    };
  }

  // 非 TTY 场景下一次性读取管道行，避免 readline/promises 在 EOF 后悬挂
  const raw = fs.readFileSync(0, 'utf8');
  const lines = raw.split(/\r?\n/);
  let cursor = 0;

  return {
    async ask(question) {
      process.stdout.write(question);
      const answer = cursor < lines.length ? lines[cursor] : '';
      cursor += 1;
      process.stdout.write(`${answer}\n`);
      return answer;
    },
    close() {
      // 管道模式已读取完毕，无需额外释放句柄
    }
  };
}
