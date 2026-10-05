# Root supervisor for TUN mode (POSIX sh). Args: $1 = sing-box binary, $2 = app data dir, $3 = app pid.
# Runs sing-box on config.json, hot-reloads it (SIGHUP) when the file's content changes, and stops when the
# app creates tun.stop or the app process is gone (quit or crash). While running, tun.pid exists. Launched by start_tun in lib.rs.
bin=$1
dir=$2
app=$3
cd "$dir" || exit 1
rm -f tun.stop
# tun.pid tells the app a supervisor is running (so it can adopt us after a restart instead of starting another).
echo $$ > tun.pid
trap 'rm -f tun.pid tun.stop' EXIT
trap 'kill "$sb" 2>/dev/null; exit 1' INT TERM HUP
# -D: different command line from the unprivileged instance, so the app's stale-process cleanup skips it.
"$bin" run -D "$dir" -c config.json > tun.log 2>&1 &
sb=$!
last=$(cksum < config.json)
while kill -0 "$sb" 2>/dev/null; do
  if [ -e tun.stop ] || ! kill -0 "$app" 2>/dev/null; then
    kill "$sb"
    break
  fi
  now=$(cksum < config.json)
  if [ "$now" != "$last" ]; then
    last=$now
    kill -HUP "$sb"
  fi
  sleep 1
done
wait "$sb"
