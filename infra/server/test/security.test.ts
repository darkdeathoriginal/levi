import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const script = path.resolve(import.meta.dirname, '../security.mjs');
const good = {
  known: '',
  ssh: 'port 22\nusepam yes\npasswordauthentication no\nkbdinteractiveauthentication no',
  programs: 'LISTEN 0 4096 0.0.0.0:22 0.0.0.0:* users:(("sshd",pid=1,fd=3))',
  containers: '',
  outside: 'eth0',
  ipv6: '',
  firewall4: '',
  firewall6: '',
  restart: '',
};

function check(found: Partial<typeof good> = {}): string {
  const input = Object.entries({ ...good, ...found }).map(([name, text]) => `=== ${name}\n${text}\n`).join('');
  const { status, stdout, stderr } = spawnSync(process.execPath, [script], { input, encoding: 'utf8' });
  expect(stderr).toBe('');
  expect(status).toBe(0);
  return stdout;
}
/** The ports that it warns about. */
const ports = (found: Partial<typeof good>) => [...check(found).matchAll(/^ {6}(\d+)/gm)].map((m) => Number(m[1]));
const listen = (...addresses: string[]) => addresses.map((a) => `LISTEN 0 511 ${a} *:* users:(("node",pid=7,fd=9))`).join('\n');
const rules = (...lines: string[]) => ['*filter', ':INPUT ACCEPT [0:0]', ...lines, 'COMMIT'].join('\n');

/** What "ufw enable" writes, without what is for UDP, ping and logs. SSH and 8000 to 8010 are allowed, 5432 only for some. */
const ufw = `*filter
:INPUT DROP [0:0]
:ufw-after-input - [0:0]
:ufw-before-input - [0:0]
:ufw-logging-deny - [0:0]
:ufw-not-local - [0:0]
:ufw-skip-to-policy-input - [0:0]
:ufw-user-input - [0:0]
-A INPUT -j ufw-before-input
-A INPUT -j ufw-after-input
-A ufw-after-input -p tcp -m tcp --dport 445 -j ufw-skip-to-policy-input
-A ufw-after-input -m addrtype --dst-type BROADCAST -j ufw-skip-to-policy-input
-A ufw-before-input -i lo -j ACCEPT
-A ufw-before-input -m conntrack --ctstate RELATED,ESTABLISHED -j ACCEPT
-A ufw-before-input -m conntrack --ctstate INVALID -j DROP
-A ufw-before-input -p icmp -m icmp --icmp-type 8 -j ACCEPT
-A ufw-before-input -j ufw-not-local
-A ufw-before-input -d 224.0.0.251/32 -p udp -m udp --dport 5353 -j ACCEPT
-A ufw-before-input -j ufw-user-input
-A ufw-logging-deny -m limit --limit 3/min --limit-burst 10 -j LOG --log-prefix "[UFW BLOCK] "
-A ufw-not-local -m addrtype --dst-type LOCAL -j RETURN
-A ufw-not-local -m limit --limit 3/min --limit-burst 10 -j ufw-logging-deny
-A ufw-not-local -j DROP
-A ufw-skip-to-policy-input -j DROP
-A ufw-user-input -p tcp -m tcp --dport 22 -j ACCEPT
-A ufw-user-input -s 10.0.0.0/8 -p tcp -m tcp --dport 5432 -j ACCEPT
-A ufw-user-input -p tcp -m multiport --dports 8000:8010 -j ACCEPT
COMMIT`;

describe('the security check of a server', () => {
  it('is content when there is nothing to do', () => {
    expect(check()).toBe('Security: nothing found. SSH accepts no passwords, and no other program can be reached from the internet\n');
  });

  it('warns about passwords for SSH, also the kind that PAM asks for', () => {
    const warning = 'SSH accepts passwords';
    expect(check({ ssh: 'port 22\npasswordauthentication yes' })).toContain(warning);
    expect(check({ ssh: 'usepam yes\npasswordauthentication no\nkbdinteractiveauthentication yes' })).toContain(warning);
    expect(check({ ssh: 'usepam no\npasswordauthentication no\nkbdinteractiveauthentication yes' })).not.toContain(warning);
    expect(check({ ssh: 'unreadable' })).toContain('could not be read');
    // Without SSH, there is nothing to guess.
    expect(check({ ssh: '' })).not.toContain('- SSH');
  });

  it('names programs that listen to everyone, except those that are meant to', () => {
    const programs = listen('*:3000', '0.0.0.0:80', '127.0.0.1:5432', '127.0.0.53%lo:53', '[::1]:6379', '172.17.0.1:9000', '192.168.1.5:9001', '203.0.113.9:9100', '0.0.0.0:2222');
    expect(ports({ programs })).toEqual([80, 2222, 3000, 9100]);
    expect(ports({ programs, ssh: 'port 2222', known: '80, 9100' })).toEqual([3000]);
    expect(check({ programs })).toContain('3000  node');
  });

  it('only counts IPv6 if the server has such an address', () => {
    const programs = listen('[::]:3000', '[2001:db8::1]:3001');
    expect(ports({ programs })).toEqual([]);
    const ipv6 = '2: eth0 inet6 2001:db8::1/64 scope global';
    expect(ports({ programs, ipv6 })).toEqual([3000, 3001]);
    expect(ports({ programs: listen('*:3000'), ipv6, firewall4: ufw, firewall6: ufw.replaceAll('ufw-', 'ufw6-') })).toEqual([]);
    // A firewall for one kind of address does not close the other.
    expect(ports({ programs: listen('*:3000'), ipv6, firewall4: ufw })).toEqual([3000]);
  });

  it('understands the rules of ufw', () => {
    expect(ports({ programs: listen('*:80', '*:445', '*:5432', '*:7999', '*:8000', '*:8010', '*:8011'), firewall4: ufw })).toEqual([8000, 8010]);
  });

  it('understands rules written by hand', () => {
    const programs = listen('*:3000', '*:3001');
    const closed = (...lines: string[]) => ports({ programs, firewall4: rules(...lines) });
    expect(closed('-A INPUT -i eth0 -p tcp -m tcp --dport 3000 -j DROP')).toEqual([3001]);
    expect(closed('-A INPUT -i docker0 -p tcp -m tcp --dport 3000 -j DROP')).toEqual([3000, 3001]);
    expect(closed('-A INPUT ! -i lo -p tcp -m multiport --dports 3000,3001 -j REJECT --reject-with tcp-reset')).toEqual([]);
    expect(closed('-A INPUT ! -s 10.0.0.0/8 -p tcp -m tcp --dport 3000 -j DROP')).toEqual([3001]);
    expect(closed('-A INPUT -p tcp -m comment --comment "not -j ACCEPT" -m tcp --dport 3000 -j DROP')).toEqual([3001]);
    expect(closed('-A INPUT -p tcp -m tcp --dport 3000 -j ACCEPT', '-A INPUT -j DROP')).toEqual([3000]);
    // What cannot be told from here counts as open.
    expect(closed('-A INPUT -p tcp -m tcp --dport 3000 -m something --new 1 -j DROP')).toEqual([3000, 3001]);
    expect(closed('-A INPUT -m something --new 1 -j ACCEPT', '-A INPUT -j DROP')).toEqual([3000, 3001]);
  });

  it('knows that Docker leads the ports of containers past ufw', () => {
    const containers = ['shop||0.0.0.0:8867->3000/tcp, [::]:8867->3000/tcp, 9000/tcp', 'levi-traefik-1|levi|0.0.0.0:80->80/tcp', 'own||127.0.0.1:5432->5432/tcp', 'many||0.0.0.0:7000-7001->7000-7001/tcp'].join('\n');
    const nat = '*nat\n-A DOCKER ! -i br-1 -p tcp -m tcp --dport 8867 -j DNAT --to-destination 172.18.0.2:3000\nCOMMIT\n';
    expect(ports({ containers })).toEqual([7000, 7001, 8867]);
    expect(check({ containers })).toContain('8867  shop (container)');
    // The others are passed on by a program of Docker, and that one is behind ufw.
    expect(ports({ containers, firewall4: nat + ufw })).toEqual([8867]);
    const own = (rule: string) => ports({ containers, firewall4: nat + ufw.replace('COMMIT', `-A DOCKER-USER -i eth0 -p tcp ${rule} -j DROP\nCOMMIT`) });
    expect(own('-m tcp --dport 3000')).toEqual([]);
    expect(own('-m conntrack --ctdir ORIGINAL --ctorigdstport 8867')).toEqual([]);
    // A common mistake: here, the port is the one inside the container already.
    expect(own('-m tcp --dport 8867')).toEqual([8867]);
  });

  it('says when a restart is due, and shows no control characters of strange names', () => {
    expect(check({ restart: 'needed' })).toContain('Installed updates wait until the server restarts');
    expect(check({ programs: 'LISTEN 0 1 *:99 *:* users:(("a\u001b[2Jb",pid=7,fd=9))' })).toContain('99    a?[2Jb');
  });
});
