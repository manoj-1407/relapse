const c = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  cyan: '\x1b[36m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  magenta: '\x1b[35m',
};

export function banner(info: { port: number; memory: string; llm: string; bank: string }): void {
  const on = `${c.green}live${c.reset}`;
  const off = `${c.yellow}offline${c.reset}`;
  const lines = [
    '',
    `${c.cyan}  ██▀▀█  ██████  ██      █████  ██████  ███████${c.reset}`,
    `${c.cyan}  ██▄▄██ ██▀▀▀   ██      ██▀▀█  ██▀▀██  ██▀▀▀${c.reset}`,
    `${c.magenta}  ██  ██ ██▄▄▄   ██▄▄▄   ██▄▄█  ██▄▄██  ██▄▄▄${c.reset}`,
    `${c.dim}  the on-call agent that remembers which fixes failed${c.reset}`,
    '',
    `  ${c.dim}api${c.reset}     http://localhost:${info.port}`,
    `  ${c.dim}memory${c.reset}  ${info.memory === 'hindsight' ? on : off} ${c.dim}(${info.memory})${c.reset}`,
    `  ${c.dim}model${c.reset}   ${info.llm === 'offline-heuristic' ? off : on} ${c.dim}(${info.llm})${c.reset}`,
    `  ${c.dim}bank${c.reset}    ${info.bank}`,
    '',
    `${c.dim}  run the web app with:  npm run dev -w web${c.reset}`,
    '',
  ];
  console.log(lines.join('\n'));
}
