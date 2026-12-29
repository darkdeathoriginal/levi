// Reads what security.sh found on the server, and says what strangers could use to get in.
import { readFileSync } from 'node:fs';

const parts = {};
for (const part of readFileSync(0, 'utf8').split(/^=== /m).slice(1)) {
  const [name, ...lines] = part.split('\n');
  parts[name.trim()] = lines.filter((line) => line.trim());
}

/** The rules of one kind of address, from iptables-save: every chain with its rules, for each table. */
function readRules(lines) {
  const tables = {};
  let table;
  for (const line of lines) {
    if (line.startsWith('*')) table = tables[line.slice(1).trim()] = { chains: {}, policies: {} };
    else if (line.startsWith(':')) {
      const [name, policy] = line.slice(1).split(' ');
      table.chains[name] = [];
      table.policies[name] = policy;
    } else if (line.startsWith('-A ')) {
      const [, chain, ...words] = line.match(/"(?:[^"\\]|\\.)*"|\S+/g);
      (table.chains[chain] ??= []).push(readRule(words));
    }
  }
  return tables;
}

function readRule(words) {
  const rule = { tests: [], target: undefined };
  let isNot = false;
  for (let i = 0; i < words.length; ) {
    const word = words[i++];
    if (word === '!') {
      isNot = true;
      continue;
    }
    const values = [];
    while (i < words.length && words[i] !== '!' && !/^--?[a-z]/.test(words[i])) values.push(words[i++]);
    if (word === '-j' || word === '-g') {
      rule.target = values[0];
      break; // The rest says how the target does it.
    }
    rule.tests.push({ option: word, value: values.join(' '), isNot });
    isNot = false;
  }
  return rule;
}

const inRanges = (list, port) =>
  list.split(',').some((range) => {
    const [from, to = from] = range.split(':');
    return port >= Number(from) && port <= Number(to || 65_535);
  });

/** Whether a new connection of a stranger fits: true, false, or undefined if that cannot be told from here. */
function fits({ option, value }, packet) {
  switch (option) {
    case '-m':
    case '--comment':
    case '--syn':
      return true;
    case '-p':
      return ['tcp', '6', 'all'].includes(value);
    case '-i':
      return value.endsWith('+') ? packet.from.startsWith(value.slice(0, -1)) : value === packet.from;
    // Only a rule for everybody is about strangers.
    case '-s':
      return value.endsWith('/0');
    case '--dport':
    case '--dports':
      return inRanges(value, packet.port);
    case '--ctorigdstport':
      return inRanges(value, packet.askedPort);
    case '--ctdir':
      return value === 'ORIGINAL';
    case '--ctstate':
    case '--state':
      return value.split(',').includes('NEW');
    case '--dst-type':
      return value === 'LOCAL';
    default:
      return undefined;
  }
}

/** Everything that may happen in a chain: "open", "closed", or "back" to where it was called from. */
function walk(chains, name, packet) {
  const found = new Set();
  for (const { tests, target } of chains[name] ?? []) {
    const answers = tests.map((test) => {
      const answer = fits(test, packet);
      return answer === undefined ? undefined : answer !== test.isNot;
    });
    if (answers.includes(false)) continue;
    let results;
    if (target === 'ACCEPT') results = ['open'];
    else if (target === 'DROP' || target === 'REJECT') results = ['closed'];
    else if (target === 'RETURN') results = ['back'];
    else if (chains[target]) results = [...walk(chains, target, packet)].map((r) => (r === 'back' ? 'on' : r));
    else continue; // It only counts or writes a log.
    for (const result of results) if (result !== 'on') found.add(result);
    if (!answers.includes(undefined) && !results.includes('on')) return found;
  }
  return found.add('back');
}

const families = [
  { rules: readRules(parts.firewall4), hears: (address) => ['0.0.0.0', '*'].includes(address) || isPublic(address) },
];
if (parts.ipv6.length) {
  families.push({ rules: readRules(parts.firewall6), hears: (address) => ['[::]', '::', '*'].includes(address) || /^\[?[23]/.test(address) && address.includes(':') });
}
/** An IPv4 address that others can reach. */
function isPublic(address) {
  const [a, b] = address.split('.').map(Number);
  return /^[\d.]+$/.test(address) && ![0, 10, 127].includes(a) && !(a === 172 && b >= 16 && b < 32) && !(a === 192 && b === 168) && !(a === 169 && b === 254) && !(a === 100 && b >= 64 && b < 128);
}

const outside = [...new Set(parts.outside)];
/** Whether strangers get through to a port that something listens on. If in doubt, yes. */
function isOpen(address, port, containerPort) {
  return families.some(({ rules, hears }) => {
    if (!hears(address)) return false;
    const { filter = { chains: {}, policies: {} }, nat } = rules;
    // Docker leads the ports of containers past the usual firewall rules. Only DOCKER-USER comes first.
    const goesPast = containerPort && (nat?.chains.DOCKER ?? []).some((r) => r.target === 'DNAT' && r.tests.some((t) => t.option === '--dport' && inRanges(t.value, port)));
    const chain = goesPast ? 'DOCKER-USER' : 'INPUT';
    return (outside.length ? outside : ['eth0']).some((from) => {
      const results = walk(filter.chains, chain, { from, port: goesPast ? containerPort : port, askedPort: port });
      return results.has('open') || (results.has('back') && !(chain === 'INPUT' && filter.policies.INPUT === 'DROP'));
    });
  });
}

const ssh = new Map(parts.ssh.map((line) => line.toLowerCase().split(' ')).map(([name, value]) => [name, value]));
const known = new Set(parts.known.join(',').split(/[\s,]+/).filter(Boolean).map(Number));
for (const line of parts.ssh) if (/^port /i.test(line)) known.add(Number(line.split(' ')[1]));

const open = new Map();
const note = (port, name) => {
  // The name of a program is up to whoever wrote it.
  if (!known.has(port)) open.set(port, name.replace(/[^\x20-\x7e]/g, '?'));
};
for (const line of parts.programs) {
  const [, , , local = ''] = line.trim().split(/\s+/);
  const [, address, port] = /^(.*?)(?:%\w+)?:(\d+)$/.exec(local) ?? [];
  const name = /\(\("(.*?)",pid=/.exec(line)?.[1] ?? 'unknown program';
  if (address && name !== 'docker-proxy' && isOpen(address, Number(port))) note(Number(port), name);
}
for (const line of parts.containers) {
  const [name, project, ports] = line.split('|');
  if (project === 'levi') continue;
  for (const [, address, from, to = from, inside] of ports.matchAll(/([^\s,]+):(\d+)(?:-(\d+))?->(\d+)(?:-\d+)?\/tcp/g)) {
    for (let port = Number(from); port <= Number(to); port++) {
      if (isOpen(address, port, Number(inside) + port - Number(from))) note(port, `${name} (container)`);
    }
  }
}

const problems = [];
if (ssh.has('unreadable')) problems.push('The settings of SSH could not be read, so nobody knows whether it accepts passwords');
else if (ssh.get('passwordauthentication') === 'yes' || (ssh.get('kbdinteractiveauthentication') === 'yes' && ssh.get('usepam') === 'yes')) {
  problems.push('SSH accepts passwords, so anyone can try to guess them');
}
if (open.size) {
  const list = [...open].sort(([a], [b]) => a - b).map(([port, name]) => `\n      ${String(port).padEnd(5)} ${name}`);
  problems.push(`Programs that the whole internet can reach, unless your provider has a firewall:${list.join('')}`);
}
if (parts.restart.length) problems.push('Installed updates wait until the server restarts');

if (problems.length) console.log(`Security:\n${problems.map((p) => `  - ${p}`).join('\n')}\n  What to do: "Security of the server" in SERVER.md`);
else console.log('Security: nothing found. SSH accepts no passwords, and no other program can be reached from the internet');
