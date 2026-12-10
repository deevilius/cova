import { styleText } from 'node:util';

type Style = Parameters<typeof styleText>[0];

const paint = (style: Style) => (text: string) => (process.stdout.isTTY ? styleText(style, text) : text);

export const bold = paint('bold');
export const dim = paint('dim');
export const green = paint('green');
export const red = paint('red');
export const yellow = paint('yellow');
export const cyan = paint('cyan');

export const ok = (text: string, indent = 0) => console.log(`${' '.repeat(indent)}${green('✔')} ${text}`);
export const fail = (text: string, indent = 0) => console.log(`${' '.repeat(indent)}${red('✘')} ${text}`);
export const warn = (text: string, indent = 0) => console.log(`${' '.repeat(indent)}${yellow('!')} ${text}`);
export const info = (text: string) => console.log(`${cyan('›')} ${text}`);

export class CliError extends Error {
  constructor(
    message: string,
    public readonly exitCode = 1,
  ) {
    super(message);
    this.name = 'CliError';
  }
}
