#!/usr/bin/env bash
# start_opencode_ide_to_develop_team_game.sh
# The one script to run after a reboot:
#   1. boots the model server (:9931), game server (:8000) and geckodriver (:4444)
#   2. opens the OpenCode IDE in this repo
# Full details: BOOTSTRAP.md
set -u
cd "$(dirname "$0")"

scripts/boot.sh

exec opencode
