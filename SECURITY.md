# Security

## Report a problem

Please do not open a public issue. Use
[Report a vulnerability](https://github.com/darkdeathoriginal/levi/security/advisories/new) instead, which only the
maintainer can read. Say what an attacker can do, and how to repeat it.

This is a project of one person, so there is no promised response time. Only the newest version on `main` gets fixes.

## What Levi protects, and what not

Levi is for code that you trust: your own, or that of your team.

- **The worker controls Docker**, which is close to root on the server. An app that breaks out of its container, or a
  flaw in the worker, puts the whole server at risk.
- **Apps are limited, but not sealed off.** They run without root, without extra rights and with limits for memory,
  processor and processes. They cannot reach Levi's database or each other: every app has a
  network of its own. They can reach the internet, and programs on the server that listen on all addresses, also behind a
  firewall that only filters what comes from outside. Let such programs listen on `127.0.0.1` where possible.
- **A build runs the code of its project**, including the install scripts of its packages, with that project's variables.
- **Code from a fork** is only built after someone approves that commit. Read it first.
- **Everyone who may sign in can manage every project.** There are no roles.
- **Previews are public** to anyone with the address, unless the project has a preview password. Search engines are asked to
  leave them out. The password covers everything at a preview's address, but Cloudflare may still have files that it kept
  before you set it: purge its cache if they matter.
- **Anyone who can open an app can start it when it is paused**, search engines included. A locked preview only starts after
  the password.
- **`infra/secrets/master.key` opens everything:** variables, the GitHub connection and the backups in Google Drive. Keep a
  copy in a safe place, and show it to nobody.

To run code of strangers, containers are not enough. That needs something like gVisor or Firecracker, which Levi does not
have.
