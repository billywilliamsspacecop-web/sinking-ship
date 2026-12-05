#!/bin/sh
cd "$(dirname "$0")"
{ cat parts/head.html parts/body.html; printf '<script>\n'; cat parts/sim.js parts/client.js; printf '</script>\n</body>\n</html>\n'; } > index.html
